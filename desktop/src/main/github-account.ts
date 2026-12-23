import type { GitHubSignInResult, GitHubSignInStart, GitHubState, ProviderAccount } from "@laneway/shared"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
import { GitHubError, type GitHubFetch, graphql, readViewer } from "./github-api"

// Laneway's sign-in to GitHub (ADR 0045): OAuth's device flow through Laneway's own OAuth App, which needs no secret
// of the App's. Its user enters the code GitHub gives on GitHub's own page, so Laneway never sees a password. The
// token stays in the main process, which alone asks GitHub with it, and is kept between runs only as the system
// encrypted it for this user.

/** Laneway's OAuth App on GitHub. Its client ID is public; a build without one can't sign in. */
export let githubClientId = "Ov23liyFtEs5Ge2CukcS"

/**
 * Reading and writing every repository its user can is what GitHub asks of an OAuth App to read a private one's pull
 * requests. Offline access gives a token that expires, and another to renew it with.
 */
let scope = "repo offline_access"

export interface GitHubEndpoints {
    /** Where its user signs in, such as https://github.com. */
    web: string
    /** Its API, such as https://api.github.com. */
    api: string
    clientId: string
}

/** How a sign-in is kept between runs: encrypted by the system for this user, or not at all where it can't. */
export interface TokenVault {
    available(): boolean
    encrypt(token: string): Uint8Array
    decrypt(kept: Uint8Array): string
}

interface KeptAccount {
    account: ProviderAccount
    /** The token as the vault encrypted it, in base64. */
    token: string
    /** The token that renews it, encrypted likewise. */
    refreshToken?: string
}

interface TokenAnswer {
    access_token?: string
    refresh_token?: string
    error?: string
    error_description?: string
    interval?: number
}

interface SignedIn {
    account: ProviderAccount
    token: string
    refreshToken?: string
    kept: boolean
}

interface Begun {
    device: string
    code: string
    page: string
    expires: number
    /** The seconds GitHub asks to wait between asking whether the code was entered. */
    interval: number
    cancellation: AbortController
}

interface GitHubAccountOptions {
    /** The file the sign-in is kept in. */
    path: string
    endpoints: GitHubEndpoints
    fetch: GitHubFetch
    vault: TokenVault
    /** Waits between asking GitHub whether the code was entered; rejects once `signal` aborts. */
    wait?(milliseconds: number, signal: AbortSignal): Promise<void>
}

export class GitHubAccount {
    private signedIn: SignedIn | undefined
    private renewing: Promise<void> | undefined
    private loaded: Promise<void> | undefined
    private begun: Begun | undefined

    constructor(private readonly options: GitHubAccountOptions) {}

    get api() {
        return this.options.endpoints.api
    }

    get web() {
        return this.options.endpoints.web
    }

    async state(): Promise<GitHubState> {
        await this.load()
        if (this.signedIn)
            return { status: "signed-in", account: this.signedIn.account, kept: this.signedIn.kept }
        return this.options.endpoints.clientId ? { status: "signed-out" } : { status: "unavailable" }
    }

    /** The token to ask GitHub with, while signed in. */
    async token() {
        await this.load()
        return this.signedIn?.token
    }

    /** Asks GitHub something as the signed-in user, renewing the sign-in and asking again if its token has expired. */
    async withToken<T>(ask: (token: string, account: ProviderAccount) => Promise<T>): Promise<T> {
        await this.load()
        let signedIn = this.signedIn
        if (!signedIn)
            throw new GitHubError("signed-out", "Sign in to GitHub in Settings.")
        try {
            return await ask(signedIn.token, signedIn.account)
        } catch (error) {
            if (!(error instanceof GitHubError) || error.code != "signed-out")
                throw error
            // Renewing voids the old tokens, so requests turned down together share one renewal.
            if (this.signedIn == signedIn)
                await (this.renewing ??= this.renew(signedIn).finally(() => this.renewing = undefined))
            if (!this.signedIn)
                throw error
            return await ask(this.signedIn.token, this.signedIn.account)
        }
    }

    /** Asks GitHub for a code, which signs Laneway in once its user enters it on GitHub's page. */
    async beginSignIn(): Promise<GitHubSignInStart> {
        let { web, clientId } = this.options.endpoints
        if (!clientId)
            return { ok: false, message: "This build of Laneway can't sign in to GitHub." }
        this.cancelSignIn()
        try {
            let answer = await this.post<{ device_code?: string; user_code?: string; verification_uri?: string; expires_in?: number; interval?: number }>(
                `${web}/login/device/code`,
                { client_id: clientId, scope },
            )
            let page = answer.verification_uri && URL.parse(answer.verification_uri)
            // The page opens in the browser, so only GitHub's own is taken from the answer.
            if (!answer.device_code || !answer.user_code || !page || page.origin != new URL(web).origin)
                throw new Error("GitHub gave no code to sign in with.")
            let expiresAt = Date.now() + (answer.expires_in ?? 900) * 1000
            this.begun = {
                device: answer.device_code,
                code: answer.user_code,
                page: page.href,
                expires: expiresAt,
                interval: answer.interval ?? 5,
                cancellation: new AbortController(),
            }
            return { ok: true, code: answer.user_code, page: page.href, expiresAt }
        } catch (error) {
            return { ok: false, message: `Couldn't reach GitHub to sign in: ${message(error)}` }
        }
    }

    /** Waits for the code to be entered on GitHub, then keeps the sign-in it grants. */
    async finishSignIn(): Promise<GitHubSignInResult> {
        let begun = this.begun
        if (!begun)
            return { ok: false, message: "No sign-in is under way." }
        let { signal } = begun.cancellation
        let wait = this.options.wait ?? sleep
        try {
            while (begun.expires > Date.now()) {
                await wait(begun.interval * 1000, signal)
                let granted = await this.post<TokenAnswer>(
                    `${this.options.endpoints.web}/login/oauth/access_token`,
                    { client_id: this.options.endpoints.clientId, device_code: begun.device, grant_type: "urn:ietf:params:oauth:grant-type:device_code" },
                    signal,
                )
                if (granted.access_token) {
                    let token = granted.access_token
                    let account = await readViewer(<T>(query: string, variables: Record<string, unknown>) =>
                        graphql<T>(this.options.fetch, this.api, token, query, variables, signal)
                    )
                    if (signal.aborted)
                        break
                    await this.keep(account, token, granted.refresh_token)
                    return { ok: true, state: await this.state() }
                }
                if (granted.error == "slow_down")
                    begun.interval = granted.interval ?? begun.interval + 5
                else if (granted.error == "access_denied")
                    return { ok: false, cancelled: true, message: "The sign-in was cancelled on GitHub." }
                else if (granted.error != "authorization_pending") {
                    return {
                        ok: false,
                        message: granted.error == "expired_token" ? expired : `GitHub didn't sign you in: ${granted.error_description ?? granted.error}`,
                    }
                }
            }
            return signal.aborted ? cancelled : { ok: false, message: expired }
        } catch (error) {
            return signal.aborted ? cancelled : { ok: false, message: `Couldn't finish signing in to GitHub: ${message(error)}` }
        } finally {
            if (this.begun == begun)
                this.begun = undefined
        }
    }

    cancelSignIn() {
        this.begun?.cancellation.abort()
        this.begun = undefined
    }

    /** Forgets the sign-in here. Its access on GitHub lasts until its user revokes Laneway there. */
    async signOut(): Promise<GitHubState> {
        await this.load()
        this.signedIn = undefined
        await rm(this.options.path, { force: true })
        return this.state()
    }

    /** Replaces a sign-in's tokens, or forgets it if GitHub won't. Failing to reach GitHub leaves it as it was. */
    private async renew(signedIn: SignedIn) {
        let { web, clientId } = this.options.endpoints
        let granted = signedIn.refreshToken
            ? await this.post<TokenAnswer>(
                `${web}/login/oauth/access_token`,
                { client_id: clientId, grant_type: "refresh_token", refresh_token: signedIn.refreshToken },
                AbortSignal.timeout(30_000),
            )
            : undefined
        // Its user may have signed out, or in again, meanwhile.
        if (this.signedIn != signedIn)
            return
        if (granted?.access_token)
            await this.keep(signedIn.account, granted.access_token, granted.refresh_token)
        else
            await this.signOut()
    }

    private load() {
        return this.loaded ??= this.read()
    }

    private async read() {
        let { vault, path } = this.options
        try {
            let kept = JSON.parse(await readFile(path, "utf8")) as Partial<KeptAccount>
            let decrypt = (encrypted: string) => vault.decrypt(Buffer.from(encrypted, "base64"))
            if (kept.account?.login && kept.token && vault.available()) {
                let refreshToken = kept.refreshToken && decrypt(kept.refreshToken)
                this.signedIn = { account: kept.account, token: decrypt(kept.token), refreshToken, kept: true }
            }
        } catch {
            // No sign-in was kept, or the system can no longer read the one that was.
        }
    }

    private async keep(account: ProviderAccount, token: string, refreshToken?: string) {
        let { vault, path } = this.options
        await this.load()
        let kept = vault.available()
        if (kept) {
            await mkdir(dirname(path), { recursive: true })
            let encrypt = (secret: string) => Buffer.from(vault.encrypt(secret)).toString("base64")
            let file: KeptAccount = { account, token: encrypt(token), refreshToken: refreshToken && encrypt(refreshToken) }
            await writeFile(path, JSON.stringify(file), { mode: 0o600 })
        }
        this.signedIn = { account, token, refreshToken, kept }
    }

    private async post<T>(url: string, fields: Record<string, string>, signal?: AbortSignal) {
        let response = await this.options.fetch(url, {
            method: "POST",
            headers: { accept: "application/json", "content-type": "application/x-www-form-urlencoded" },
            body: new URLSearchParams(fields).toString(),
            signal,
        })
        if (!response.ok)
            throw new GitHubError("failed", `GitHub answered ${response.status}.`)
        return await response.json() as T
    }
}

let expired = "The code expired before it was entered. Sign in again for another."

let cancelled: GitHubSignInResult = { ok: false, cancelled: true, message: "The sign-in was cancelled." }

function sleep(milliseconds: number, signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        let timer = setTimeout(resolve, milliseconds)
        signal.addEventListener("abort", () => {
            clearTimeout(timer)
            reject(new Error("Cancelled."))
        }, { once: true })
    })
}

function message(error: unknown) {
    return error instanceof Error ? error.message : String(error)
}
