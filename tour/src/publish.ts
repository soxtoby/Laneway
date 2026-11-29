import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { parseTour, type Tour } from "./format"
import { type Git, openGit } from "./git"
import { webRepository } from "./remote"

// Publishing a tour to a tour-web instance (ADR 0034). The tool sends a tour or a token only to an instance its author
// signed in to by hand with `sign-in`, and publishing never signs in, so neither a repository's file nor an agent can
// send a tour somewhere new. Signing in is GitHub's device flow through the instance's own GitHub App, which needs no
// secret of the App's. The token, the token that renews it, and the App and GitHub that granted them are kept for the
// instance in the user's own settings, and renewing asks that GitHub, never the instance.

export interface Publishing {
    /** Says something to whoever runs the tool, such as where to sign in. */
    say(line: string): void
    /** How to run this tool, for naming a command for someone to run. */
    command: string
}

interface App {
    clientId: string
    /** The GitHub the App signs in at, such as https://github.com. */
    githubUrl: string
}

interface Tokens {
    access: string
    expires: number
    refresh?: string
    refreshExpires?: number
}

type SignIn = App & Tokens

/** Where a repository names, on its default branch, the instance its tours are published to. */
export let instanceFile = ".laneway/tours.json"
let github = "https://github.com"

export class PublishError extends Error {
    constructor(message: string, readonly problems: string[] = []) {
        super(message)
    }
}

export function tokensPath() {
    if (process.env.LANEWAY_TOUR_TOKENS)
        return process.env.LANEWAY_TOUR_TOKENS
    let base = process.platform == "win32"
        ? process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local")
        : process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config")
    return join(base, "laneway-tour", "tokens.json")
}

/**
 * Signs in to GitHub for an instance, which is what lets the tool publish there: run by hand, it's its author agreeing
 * to send tours there. The instance must sign in at GitHub itself unless `githubUrl` names another GitHub.
 */
export async function signIn(address: string, githubUrl: string | undefined, publishing: Publishing) {
    let instance = origin(address)
    let config = await getJson<App>(`${instance}/api/config`)
    let expected = origin(githubUrl ?? github)
    if (origin(config.githubUrl) != expected) {
        throw new PublishError(
            `${instance} signs in at ${config.githubUrl}, not ${expected}. If that's your GitHub, sign in with --github ${config.githubUrl}.`,
        )
    }

    let app = { clientId: config.clientId, githubUrl: expected }
    let tokens = await deviceFlow(instance, app, publishing)
    let signIns = readSignIns()
    signIns[instance] = { ...app, ...tokens }
    writeSignIns(signIns)
    return instance
}

/**
 * Publishes the tour in a folder to the instance `to` names, or else the one its repository names, returning its
 * address on the instance and how it stands against its commits.
 */
export async function publishTour(folder: string, destination: { to?: string; repository: string }, publishing: Publishing) {
    let tour = parseTour(JSON.parse(readFileSync(join(folder, "tour.json"), "utf8")))
    if (!tour.ok)
        throw new PublishError("This isn't a tour to publish.", tour.problems)

    let instance = destination.to == undefined ? namedInstance(openGit(destination.repository), tour.value) : origin(destination.to)
    let screens = Object.fromEntries(tour.value.screens.map(screen => [screen.image, readFileSync(join(folder, screen.image)).toString("base64")]))
    let body = JSON.stringify({ tour: tour.value, screens })
    let response = await authorized(instance, publishing, token =>
        fetch(`${instance}/api/tours`, {
            method: "POST",
            headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
            body,
        }))
    let answer = await response.json() as { url?: string; standing?: { state: string }; error?: string; problems?: string[] }
    if (!response.ok || !answer.url)
        throw new PublishError(answer.error ?? `The instance answered ${response.status}.`, answer.problems)

    record(folder, answer.url, publishing)
    return { url: answer.url, standing: answer.standing?.state ?? "checked" }
}

/** Deletes a tour its publisher published, by its address. */
export async function unpublishTour(address: string, publishing: Publishing) {
    let id = URL.canParse(address) ? new URL(address).pathname.match(/^\/t\/([\w-]{22})$/)?.[1] : undefined
    if (!id)
        throw new PublishError(`${address} isn't a published tour's address.`)

    let instance = origin(address)
    let response = await authorized(
        instance,
        publishing,
        token => fetch(`${instance}/api/tours/${id}`, { method: "DELETE", headers: { authorization: `Bearer ${token}` } }),
    )
    if (!response.ok) {
        let answer = await response.json().catch(() => ({})) as { error?: string }
        throw new PublishError(answer.error ?? `The instance answered ${response.status}.`)
    }
}

/**
 * The instance the repository's default branch names for its tours, as last fetched from the remote the tour links to,
 * so that a branch can't choose where its tour goes.
 */
function namedInstance(git: Git, tour: Tour) {
    let repositoryUrl = tour.repository.url?.toLowerCase()
    if (!repositoryUrl)
        throw new PublishError("The tour doesn't link to its repository on GitHub: build it again with --web https://github.com/<owner>/<name>.")
    let remote = git.remotes().find(name => webRepository(git.remoteUrl(name))?.toLowerCase() == repositoryUrl)
    if (!remote)
        throw new PublishError(`The repository has no remote for ${tour.repository.url}: publish from a clone of it, or pass --to <instance>.`)

    let named = readNamed(git, remote) as { publishTo?: unknown } | null | undefined
    if (typeof named?.publishTo != "string")
        throw new PublishError(`${instanceFile} on ${remote}/HEAD isn't { "publishTo": "<instance address>" }.`)
    return origin(named.publishTo)
}

// Named in full, since a short name such as origin/HEAD finds a tag or a branch of that name first.
function readNamed(git: Git, remote: string): unknown {
    let defaultBranch = `refs/remotes/${remote}/HEAD`
    try {
        git.commit(defaultBranch)
    } catch {
        throw new PublishError(`The repository doesn't know ${remote}'s default branch: \`git remote set-head ${remote} --auto\` asks ${remote} for it.`)
    }
    let text: string
    try {
        text = new TextDecoder().decode(git.blob(defaultBranch, instanceFile))
    } catch {
        throw new PublishError(`${remote}/HEAD, as last fetched, has no ${instanceFile} naming where to publish: commit one there, or pass --to <instance>.`)
    }
    try {
        return JSON.parse(text)
    } catch {
        return undefined
    }
}

/** An address's origin, such as https://tours.example.com, however it was written. */
function origin(address: string) {
    let url = URL.canParse(address) ? new URL(address) : undefined
    if (!url || (url.protocol != "https:" && url.protocol != "http:"))
        throw new PublishError(`${address} isn't a web address.`)
    return url.origin
}

/** Adds a tour's address to the list in its folder: each publish is a tour of its own, until it's deleted. */
function record(folder: string, url: string, publishing: Publishing) {
    let path = join(folder, "published.json")
    try {
        let kept = readJson<unknown>(path)
        let addresses = Array.isArray(kept) ? kept : []
        writeFileSync(path, `${JSON.stringify([...addresses, { url, publishedAt: new Date().toISOString() }], undefined, 2)}\n`)
    } catch (error) {
        publishing.say(`Couldn't add its address to ${path}: ${error instanceof Error ? error.message : String(error)}`)
    }
}

// A request made with the instance's kept token, renewed once if it has lapsed or the instance turns it away.
async function authorized(instance: string, publishing: Publishing, send: (token: string) => Promise<Response>) {
    let response = await send(await token(instance, publishing, false))
    if (response.status == 401)
        response = await send(await token(instance, publishing, true))
    if (response.status == 401)
        throw signInAgain(instance, publishing)
    return response
}

async function token(instance: string, publishing: Publishing, renew: boolean) {
    let signIns = readSignIns()
    let kept = signIns[instance]
    if (!kept?.clientId || !kept.githubUrl) {
        throw new PublishError(
            `You haven't signed in to ${instance}. To publish tours there, run this yourself, in a terminal: ${publishing.command} sign-in ${instance}`,
        )
    }

    let now = Date.now()
    if (!renew && kept.expires > now + 60 * 1000)
        return kept.access
    let renewed = kept.refresh && (kept.refreshExpires ?? 0) > now
        ? await exchange(kept, { grant_type: "refresh_token", refresh_token: kept.refresh }).catch(() => undefined)
        : undefined
    if (!renewed)
        throw signInAgain(instance, publishing)
    signIns[instance] = { ...kept, ...renewed }
    writeSignIns(signIns)
    return renewed.access
}

function signInAgain(instance: string, publishing: Publishing) {
    return new PublishError(
        `Your sign-in to ${instance} has lapsed. To sign in again, run this yourself, in a terminal: ${publishing.command} sign-in ${instance}`,
    )
}

async function deviceFlow(instance: string, app: App, publishing: Publishing): Promise<Tokens> {
    let code = await postForm<{ device_code: string; user_code: string; verification_uri: string; interval?: number; expires_in: number }>(
        `${app.githubUrl}/login/device/code`,
        { client_id: app.clientId },
    )
    publishing.say(`To publish tours to ${instance}, sign in to GitHub: open ${code.verification_uri} and enter ${code.user_code}`)
    let interval = code.interval ?? 5
    let until = Date.now() + code.expires_in * 1000
    while (Date.now() < until) {
        await new Promise(resolve => setTimeout(resolve, interval * 1000))
        let tokens = await exchange(app, { device_code: code.device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" }).catch(error => {
            let reason = (error as Error).message
            if (reason == "authorization_pending")
                return undefined
            if (reason == "slow_down") {
                interval += 5
                return undefined
            }
            throw new PublishError(`GitHub didn't sign you in: ${reason}`)
        })
        if (tokens)
            return tokens
    }
    throw new PublishError("Signing in to GitHub took too long.")
}

// A token for the App, as GitHub's token endpoint grants it; a refresh token comes with one that expires.
async function exchange(app: App, grant: Record<string, string>): Promise<Tokens> {
    let granted = await postForm<{ access_token?: string; expires_in?: number; refresh_token?: string; refresh_token_expires_in?: number; error?: string }>(
        `${app.githubUrl}/login/oauth/access_token`,
        { client_id: app.clientId, ...grant },
    )
    if (!granted.access_token)
        throw new Error(granted.error ?? "no token")
    let now = Date.now()
    return {
        access: granted.access_token,
        expires: granted.expires_in ? now + granted.expires_in * 1000 : Number.MAX_SAFE_INTEGER,
        ...granted.refresh_token ? { refresh: granted.refresh_token, refreshExpires: now + (granted.refresh_token_expires_in ?? 0) * 1000 } : {},
    }
}

async function getJson<T>(url: string) {
    let response = await fetch(url, { headers: { accept: "application/json" } })
    if (!response.ok)
        throw new PublishError(`${url} answered ${response.status}: is it a tour-web instance?`)
    return await response.json() as T
}

async function postForm<T>(url: string, fields: Record<string, string>) {
    let response = await fetch(url, { method: "POST", headers: { accept: "application/json" }, body: new URLSearchParams(fields) })
    if (!response.ok)
        throw new PublishError(`GitHub answered ${response.status} at ${url}.`)
    return await response.json() as T
}

/** Each instance signed in to, by its origin. One kept before sign-ins named their App and GitHub has neither. */
function readSignIns() {
    return readJson<Record<string, SignIn>>(tokensPath()) ?? {}
}

// Only its owner can read the file, where the system allows it.
function writeSignIns(signIns: Record<string, SignIn>) {
    let path = tokensPath()
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, JSON.stringify(signIns), { mode: 0o600 })
    try {
        chmodSync(path, 0o600)
    } catch {
        // Windows keeps the file in the user's own profile.
    }
}

function readJson<T>(path: string) {
    try {
        return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as T : undefined
    } catch {
        return undefined
    }
}
