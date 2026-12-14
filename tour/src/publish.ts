import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { parseTour, type Tour } from "./format"
import { matchesScreenshot } from "./images"

// Publishing a tour to a tour-web instance (ADR 0034, ADR 0039). The tool sends a tour or a token only to an instance
// its author signed in to, by entering the code GitHub gives for it, which the tool shows beside the instance's address:
// that's how they agree to send tours there. Publishing signs in first where it needs to. In a terminal, it waits for
// the code; where no one can answer, as when an agent runs it, it gives the code and ends, and finishes signing in when
// run again. Tours go to the author's default instance unless told another: one they chose, by answering yes when asked
// in a terminal, or with --make-default, or else Laneway's own, which, like any instance, gets nothing until they sign in to it.
// Signing in is GitHub's device flow through the instance's own GitHub App, which needs no secret of the App's. The
// token, the token that renews it, and the App and GitHub that granted them are kept for the instance in the user's own
// settings, and renewing asks that GitHub, never the instance.

export interface Publishing {
    /** Says something to whoever runs the tool, such as where to sign in. */
    say(line: string): void
    /**
     * Asks whoever runs the tool a yes-or-no question, where someone can answer, as in a terminal; absent where no one
     * can, as when an agent runs it. Where it's absent, publishing doesn't wait for GitHub's code to be entered, and no
     * instance becomes the default unless told to. `suggested` is the answer an empty reply gives.
     */
    ask?(question: string, suggested: boolean): Promise<boolean>
}

/** How to sign in to an instance, by hand or as publishing does. */
export interface SignInOptions {
    /** The GitHub the instance signs in at, if not https://github.com. */
    githubUrl?: string
    /** Makes the instance the default, without asking. */
    makeDefault?: boolean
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

/** A sign-in waiting for its user to enter GitHub's code, which can outlast the run that began it. */
interface Begun extends App {
    /** GitHub's code for the tool, to ask for the token with. */
    device: string
    /** The code to enter, and the page to enter it on. */
    code: string
    page: string
    expires: number
    /** The seconds to wait between asking GitHub for the token, and when it can next be asked. */
    interval: number
    next: number
}

interface SignIns {
    /** Where tours are published unless told another. */
    default?: string
    /** Each instance signed in to, by its origin. */
    instances: Record<string, SignIn>
    /** Each instance whose sign-in is waiting for GitHub's code. */
    begun: Record<string, Begun>
}

let github = "https://github.com"

/** Laneway's own instance, where tours go until their author chooses another. */
export let tourHost = "https://tour.laneway.dev"

export class PublishError extends Error {
    constructor(message: string, readonly problems: string[] = []) {
        super(message)
    }
}

export class PublishSignInRequired extends PublishError {
    constructor(message: string, readonly page: string, readonly code: string) {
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
 * Signs in to GitHub for an instance, which is what lets the tool publish there, waiting for its user to enter GitHub's
 * code: that's them agreeing to send tours there. Returns what it did, for whoever ran it.
 */
export async function signIn(address: string, options: SignInOptions, publishing: Publishing) {
    let instance = origin(address)
    return signedIn(instance, (await signInTo(instance, options, publishing, { choosing: true, waiting: true })).publishesTo)
}

function signedIn(instance: string, publishesTo: string) {
    if (publishesTo == instance)
        return `Signed in: tours publish to ${instance} from now on`
    return `Signed in to ${instance}. Tours still publish to ${publishesTo}: name ${instance} with --to, adding --make-default to publish there from now on`
}

/**
 * Publishes the tour in a folder to the instance `to` names, or else the default, returning its address on the instance
 * and how it stands against its commits. It signs in first to an instance not signed in to, or whose sign-in has lapsed,
 * waiting for GitHub's code only in a terminal. `makeDefault` makes the instance the default.
 */
export async function publishTour(folder: string, to: string | undefined, publishing: Publishing, options: SignInOptions = {}) {
    let tour = parseTour(JSON.parse(readFileSync(join(folder, "tour.json"), "utf8")))
    if (!tour.ok)
        throw new PublishError("This isn't a tour to publish.", tour.problems)

    let instance = to == undefined ? defaultInstance(readSignIns()) : origin(to)
    let answer = await publishSnapshot(tour.value, folder, instance, publishing, options)
    record(folder, answer.url, publishing)
    return answer
}

/** Publish the snapshot the reader sees, including the exact images supplied for a generated tour. */
export async function publishSnapshot(
    tour: Tour,
    images: string | ReadonlyMap<string, Uint8Array> | undefined,
    instance: string,
    publishing: Publishing,
    options: SignInOptions = {},
) {
    if (!images && tour.screens.length)
        throw new PublishError("This tour is missing its screenshots.")
    let screens = Object.fromEntries(tour.screens.map(screen => [screen.image, readScreenshot(images!, screen)]))
    let body = JSON.stringify({ tour, screens })
    let response = await authorized(instance, publishing, options, token =>
        fetch(`${instance}/api/tours`, {
            method: "POST",
            redirect: "error",
            headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
            body,
        }))
    let answer = await response.json() as { url?: string; standing?: { state: string }; error?: string; problems?: string[] }
    if (!response.ok || !answer.url)
        throw new PublishError(answer.error ?? `The instance answered ${response.status}.`, answer.problems)
    if (options.makeDefault) {
        let signIns = readSignIns()
        signIns.default = instance
        writeSignIns(signIns)
    }

    return { url: answer.url, standing: answer.standing?.state ?? "checked" }
}

function readScreenshot(images: string | ReadonlyMap<string, Uint8Array>, screen: Tour["screens"][number]) {
    let bytes: Uint8Array | undefined
    try {
        bytes = typeof images == "string" ? readFileSync(join(images, screen.image)) : images.get(screen.image)
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code != "ENOENT")
            throw error
    }
    if (!bytes)
        throw new PublishError(`${screen.image} is missing. Restore it or update the tour and rebuild before publishing.`)
    if (!matchesScreenshot(bytes, screen))
        throw new PublishError(`${screen.image} has changed since the tour was built. Rebuild the tour before publishing.`)
    return Buffer.from(bytes).toString("base64")
}

/** Deletes a tour its publisher published, by its address, signing in first as publishing does. */
export async function unpublishTour(address: string, publishing: Publishing, options: SignInOptions = {}) {
    let id = URL.canParse(address) ? new URL(address).pathname.match(/^\/t\/([\w-]{22})$/)?.[1] : undefined
    if (!id)
        throw new PublishError(`${address} isn't a published tour's address.`)

    let instance = origin(address)
    let response = await authorized(
        instance,
        publishing,
        options,
        token => fetch(`${instance}/api/tours/${id}`, { method: "DELETE", headers: { authorization: `Bearer ${token}` } }),
    )
    if (!response.ok) {
        let answer = await response.json().catch(() => ({})) as { error?: string }
        throw new PublishError(answer.error ?? `The instance answered ${response.status}.`)
    }
}

/** Where tours go unless told another: the instance their author chose, or else Laneway's own. */
function defaultInstance(signIns: SignIns) {
    return signIns.default ?? tourHost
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

/**
 * Signs in at the GitHub the instance names, which must be `options.githubUrl`, or else GitHub itself, `waiting` for
 * GitHub's code to be entered, or else ending to finish when run again. The instance becomes the default when
 * `options.makeDefault` says so, or when `choosing` and whoever runs the tool says yes when asked: suggested until they've
 * chosen one, not for one in place of their choice. With no one to ask, it doesn't. Returns the new token and the default.
 */
async function signInTo(instance: string, options: SignInOptions, publishing: Publishing, { choosing, waiting }: { choosing: boolean; waiting: boolean }) {
    let config = await getJson<App>(`${instance}/api/config`)
    let expected = origin(options.githubUrl ?? github)
    if (origin(config.githubUrl) != expected)
        throw new PublishError(`${instance} signs in at ${config.githubUrl}, not ${expected}. If that's your GitHub, add --github ${config.githubUrl}.`)

    let app = { clientId: config.clientId, githubUrl: expected }
    let tokens = await deviceFlow(instance, app, publishing, waiting)
    // The sign-in is kept before asking, so leaving the question unanswered doesn't lose it.
    let signIns = readSignIns()
    signIns.instances[instance] = { ...app, ...tokens }
    delete signIns.begun[instance]
    writeSignIns(signIns)
    let current = defaultInstance(signIns)
    let question = `Publish tours to ${instance} from now on, instead of ${current}?`
    let chosen = options.makeDefault || (choosing && current != instance && !!publishing.ask && await publishing.ask(question, !signIns.default))
    if (chosen) {
        signIns = readSignIns()
        signIns.default = instance
        writeSignIns(signIns)
    }
    return { access: tokens.access, publishesTo: chosen ? instance : current }
}

// A request made with the instance's kept token, renewed once if it has lapsed or the instance turns it away, and
// signed in again after that.
async function authorized(instance: string, publishing: Publishing, options: SignInOptions, send: (token: string) => Promise<Response>) {
    let response = await send(await token(instance, publishing, options, false))
    if (response.status == 401)
        response = await send(await token(instance, publishing, options, true))
    if (response.status == 401)
        response = await send(await signInAgain(instance, publishing, options))
    if (response.status == 401)
        throw new PublishError(`${instance} turned away your sign-in to GitHub.`)
    return response
}

async function token(instance: string, publishing: Publishing, options: SignInOptions, renew: boolean) {
    let signIns = readSignIns()
    let kept = signIns.instances[instance]
    if (!kept?.clientId || !kept.githubUrl) {
        let { access, publishesTo } = await signInTo(instance, options, publishing, { choosing: true, waiting: !!publishing.ask })
        publishing.say(signedIn(instance, publishesTo))
        return access
    }

    let now = Date.now()
    if (!renew && kept.expires > now + 60 * 1000)
        return kept.access
    let renewed = kept.refresh && (kept.refreshExpires ?? 0) > now
        ? await exchange(kept, { grant_type: "refresh_token", refresh_token: kept.refresh }).catch(() => undefined)
        : undefined
    if (!renewed || "error" in renewed)
        return await signInAgain(instance, publishing, options)
    signIns.instances[instance] = { ...kept, ...renewed }
    writeSignIns(signIns)
    return renewed.access
}

/** Signs in to an instance again, at the GitHub it signed in at before, leaving the default be. */
async function signInAgain(instance: string, publishing: Publishing, options: SignInOptions) {
    let kept = readSignIns().instances[instance]
    let again = { ...options, githubUrl: options.githubUrl ?? kept?.githubUrl }
    return (await signInTo(instance, again, publishing, { choosing: false, waiting: !!publishing.ask })).access
}

/**
 * GitHub's device flow through the instance's App, which gives a code for its user to enter at GitHub. The code is kept
 * until it's entered, turned down, or expires, so a sign-in can outlast a run: `waiting`, this waits for the code, and
 * otherwise asks GitHub once whether it's been entered, and if not, says how to enter it and ends.
 */
async function deviceFlow(instance: string, app: App, publishing: Publishing, waiting: boolean): Promise<Tokens> {
    let kept = readSignIns().begun[instance]
    let begun = kept?.clientId == app.clientId && kept.githubUrl == app.githubUrl && kept.expires > Date.now() ? kept : await begin(app)
    let enter = `To publish tours to ${instance}, sign in to GitHub: open ${begun.page} and enter ${begun.code}`
    if (begun != kept)
        keepBegun(instance, begun)
    if (waiting)
        publishing.say(enter)
    else if (begun != kept)
        throw new PublishSignInRequired(`${enter}, then run this again.`, begun.page, begun.code)

    while (begun.expires > Date.now()) {
        await new Promise(resolve => setTimeout(resolve, Math.max(0, begun.next - Date.now())))
        // A request that fails keeps the code, which its user may be entering; GitHub turning it down ends it.
        let granted = await exchange(begun, { device_code: begun.device, grant_type: "urn:ietf:params:oauth:grant-type:device_code" })
        if (!("error" in granted))
            return granted
        if (granted.error != "authorization_pending" && granted.error != "slow_down") {
            keepBegun(instance, undefined)
            throw new PublishError(granted.error == "expired_token" ? expired(begun) : `GitHub didn't sign you in: ${granted.error}`)
        }
        if (granted.error == "slow_down")
            begun.interval = granted.interval ?? begun.interval + 5
        begun.next = Date.now() + begun.interval * 1000
        keepBegun(instance, begun)
        if (!waiting)
            throw new PublishSignInRequired(`GitHub is still waiting for the code. ${enter}, then run this again.`, begun.page, begun.code)
    }
    keepBegun(instance, undefined)
    throw new PublishError(expired(begun))
}

async function begin(app: App): Promise<Begun> {
    let code = await postForm<{ device_code: string; user_code: string; verification_uri: string; interval?: number; expires_in: number }>(
        `${app.githubUrl}/login/device/code`,
        { client_id: app.clientId },
    )
    let now = Date.now()
    let interval = code.interval ?? 5
    return {
        ...app,
        device: code.device_code,
        code: code.user_code,
        page: code.verification_uri,
        expires: now + code.expires_in * 1000,
        interval,
        next: now + interval * 1000,
    }
}

function expired(begun: Begun) {
    return `GitHub's code ${begun.code} expired before it was entered. Run this again for another.`
}

function keepBegun(instance: string, begun: Begun | undefined) {
    let signIns = readSignIns()
    if (begun)
        signIns.begun[instance] = begun
    else
        delete signIns.begun[instance]
    writeSignIns(signIns)
}

// What GitHub's token endpoint answers for the App: a token, with a refresh token where it expires, or why not, with
// how long to wait before asking again where it says to.
async function exchange(app: App, grant: Record<string, string>): Promise<Tokens | { error: string; interval?: number }> {
    let granted = await postForm<
        { access_token?: string; expires_in?: number; refresh_token?: string; refresh_token_expires_in?: number; error?: string; interval?: number }
    >(
        `${app.githubUrl}/login/oauth/access_token`,
        { client_id: app.clientId, ...grant },
    )
    if (!granted.access_token)
        return { error: granted.error ?? "no token", ...granted.interval ? { interval: granted.interval } : {} }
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

/** The instances signed in to. A file kept before sign-ins named their App and GitHub holds none. */
function readSignIns(): SignIns {
    let kept = readJson<Partial<SignIns>>(tokensPath())
    return { default: kept?.default, instances: kept?.instances ?? {}, begun: kept?.begun ?? {} }
}

// Only its owner can read the file, where the system allows it.
function writeSignIns(signIns: SignIns) {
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
