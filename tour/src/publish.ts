import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { parseTour } from "./format"

// Publishing a tour to a tour-web instance (ADR 0034), signed in to GitHub through the instance's own GitHub App with
// GitHub's device flow, which needs no secret of the App's. The token, and the token that renews it, are kept for the
// instance in the user's own settings, so publishing again needs no sign-in until they lapse.

export interface Publishing {
    /** Says something to whoever runs the tool, such as where to sign in. */
    say(line: string): void
}

interface Tokens {
    access: string
    expires: number
    refresh?: string
    refreshExpires?: number
}

interface InstanceConfig {
    clientId: string
    githubUrl: string
}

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

/** Publishes the tour in a folder, returning its address on the instance and how it stands against its commits. */
export async function publishTour(folder: string, instance: string, publishing: Publishing) {
    let tour = parseTour(JSON.parse(readFileSync(join(folder, "tour.json"), "utf8")))
    if (!tour.ok)
        throw new PublishError("This isn't a tour to publish.", tour.problems)
    let screens: Record<string, string> = {}
    for (let screen of tour.value.screens)
        screens[screen.image] = readFileSync(join(folder, screen.image)).toString("base64")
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
    return { url: answer.url, standing: answer.standing?.state ?? "checked" }
}

/** Deletes a tour its publisher published, by its address. */
export async function unpublishTour(address: string, publishing: Publishing) {
    let match = address.match(/^(https?:\/\/[^/]+)\/t\/([\w-]{22})$/)
    if (!match)
        throw new PublishError(`${address} isn't a published tour's address.`)
    let [, instance, id] = match as unknown as [string, string, string]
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

// A request made with the kept token, or with a new one if the instance says it's no longer signed in.
async function authorized(instance: string, publishing: Publishing, send: (token: string) => Promise<Response>) {
    let response = await send(await signedIn(instance, publishing, false))
    if (response.status == 401)
        response = await send(await signedIn(instance, publishing, true))
    return response
}

async function signedIn(instance: string, publishing: Publishing, fresh: boolean) {
    let config = await getJson<InstanceConfig>(`${instance}/api/config`)
    let all = readTokens()
    let kept = all[instance]
    let now = Date.now()
    let tokens: Tokens | undefined
    if (!fresh && kept && kept.expires > now + 60 * 1000)
        return kept.access
    if (!fresh && kept?.refresh && (kept.refreshExpires ?? 0) > now)
        tokens = await exchange(config, { grant_type: "refresh_token", refresh_token: kept.refresh }).catch(() => undefined)
    tokens ??= await deviceFlow(config, publishing)
    all[instance] = tokens
    writeTokens(all)
    return tokens.access
}

async function deviceFlow(config: InstanceConfig, publishing: Publishing): Promise<Tokens> {
    let code = await postForm<{ device_code: string; user_code: string; verification_uri: string; interval?: number; expires_in: number }>(
        `${config.githubUrl}/login/device/code`,
        { client_id: config.clientId },
    )
    publishing.say(`To publish, sign in to GitHub: open ${code.verification_uri} and enter ${code.user_code}`)
    let interval = code.interval ?? 5
    let until = Date.now() + code.expires_in * 1000
    while (Date.now() < until) {
        await new Promise(resolve => setTimeout(resolve, interval * 1000))
        let tokens = await exchange(config, { device_code: code.device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" }).catch(error => {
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
async function exchange(config: InstanceConfig, grant: Record<string, string>): Promise<Tokens> {
    let granted = await postForm<{ access_token?: string; expires_in?: number; refresh_token?: string; refresh_token_expires_in?: number; error?: string }>(
        `${config.githubUrl}/login/oauth/access_token`,
        { client_id: config.clientId, ...grant },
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

function readTokens(): Record<string, Tokens> {
    let path = tokensPath()
    try {
        return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as Record<string, Tokens> : {}
    } catch {
        return {}
    }
}

// Only its owner can read the file, where the system allows it.
function writeTokens(tokens: Record<string, Tokens>) {
    let path = tokensPath()
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, JSON.stringify(tokens), { mode: 0o600 })
    try {
        chmodSync(path, 0o600)
    } catch {
        // Windows keeps the file in the user's own profile.
    }
}
