import { execFileSync } from "node:child_process"

// A stand-in for GitHub, for tests and for running tour-web locally: the sign-in flows of a GitHub App and the API calls
// tour-web makes, over real repositories on disk. It behaves as GitHub's documentation says:
// - A user access token reaches only what both its user and the App can: a private repository the App isn't installed
//   on, or the user can't read, is missing (404).
//   https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app
// - The user's installations, and each repository's permissions for the user in them:
//   https://docs.github.com/en/rest/apps/installations
// - A repository's default branch, and the commit a branch is at: https://docs.github.com/en/rest/repos/repos#get-a-repository,
//   https://docs.github.com/en/rest/git/refs#get-a-reference
// - Comparisons, Git commits, trees, and raw blobs: https://docs.github.com/en/rest/commits/commits#compare-two-commits,
//   https://docs.github.com/en/rest/git/trees, https://docs.github.com/en/rest/git/blobs
// - The web flow exchanges a code with the client secret and, given a challenge, the PKCE verifier; the device flow
//   needs only the client ID:
//   https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app
// - Checking a token with the App's client ID and secret, which answers 404 for an invalid one:
//   https://docs.github.com/en/rest/apps/oauth-applications#check-a-token. The documentation doesn't say what it
//   answers for another App's token; here, 404. Such a token reaches repositories here as if that App were installed
//   where this one is, as it would be wherever it is.

export interface FakeUser {
    id: number
    login: string
    token: string
    /** False for a token that reaches repositories' metadata but not their contents, as one with only Metadata does. */
    contents?: boolean
    /** The client ID of the App that issued the token, if not this one's. */
    app?: string
}

export interface FakePullRequest {
    state: "open" | "closed"
    merged?: boolean
    closedAt?: string
    head: string
    /** Its base branch's commit. */
    base?: string
}

export interface FakeRepository {
    id: number
    owner: string
    name: string
    /** The repository on disk whose objects GitHub has. */
    root: string
    private: boolean
    installed: boolean
    access: Record<string, "read" | "write" | "admin">
    /** Its default branch, main unless given. */
    defaultBranch?: string
    /** Names it had before a rename, at which GitHub still finds it. */
    formerNames?: string[]
    pulls: Record<number, FakePullRequest>
    /** Commits GitHub doesn't have yet, such as ones not pushed. */
    unpushed?: Set<string>
    /** Lists trees as cut off, as GitHub does for very large ones. */
    truncatedTrees?: boolean
}

export interface FakeGitHubOptions {
    clientId: string
    clientSecret: string
    users: FakeUser[]
    repositories: FakeRepository[]
    /** Who signs in when a reader is sent to sign in. */
    signInAs: string
    /** Who signs in with the device flow, as the tour tool does, if not `signInAs`. */
    deviceSignInAs?: string
    /** Its port, if not one free at random. */
    port?: number
}

/** A device flow's sign-in: who enters its code, and whether they have. */
interface DeviceSignIn {
    login: string
    entered: boolean
}

/** The code every device flow gives, the one GitHub's own documentation shows. */
let userCode = "WDJB-MJHT"

export function fakeGitHub(options: FakeGitHubOptions) {
    let codes = new Map<string, { login: string; challenge?: string }>()
    let devices = new Map<string, DeviceSignIn>()
    let holding = false
    let renewals = new Map<string, string>()
    let requests: string[] = []
    /** Paths that fail with 500, such as to stand for GitHub being down. */
    let failing = new Set<string>()
    let serial = 0

    let userOf = (request: Request) => {
        let token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1]
        return options.users.find(user => user.token == token)
    }
    let canRead = (repository: FakeRepository, user: FakeUser) => !repository.private || (repository.installed && !!repository.access[user.login])
    let git = (repository: FakeRepository, ...args: string[]) => {
        try {
            return execFileSync("git", ["-C", repository.root, ...args], { stdio: ["ignore", "pipe", "pipe"] })
        } catch {
            return undefined
        }
    }
    let commitHere = (repository: FakeRepository, sha: string) =>
        !repository.unpushed?.has(sha) && git(repository, "cat-file", "-t", sha)?.toString().trim() == "commit"
    let json = (value: unknown, status = 200) => Response.json(value, { status })
    let missing = () => json({ message: "Not Found" }, 404)

    let server = Bun.serve({
        port: options.port ?? 0,
        async fetch(request): Promise<Response> {
            let url = new URL(request.url)
            let path = url.pathname
            requests.push(`${request.method} ${path}`)
            // A device flow's token renews without the client secret; one renewal token renews once.
            let tokenFor = (login: string | undefined, renewable: boolean) => {
                let user = options.users.find(candidate => candidate.login == login)
                if (!user)
                    return json({ error: "bad_verification_code" })
                let renewal = `renew-${++serial}`
                if (renewable)
                    renewals.set(renewal, user.login)
                return json({
                    access_token: user.token,
                    token_type: "bearer",
                    expires_in: 28800,
                    scope: "",
                    ...renewable ? { refresh_token: renewal, refresh_token_expires_in: 15897600 } : {},
                })
            }
            if ([...failing].some(prefix => path.startsWith(prefix)))
                return json({ message: "Server Error" }, 500)

            if (path == "/login/oauth/authorize") {
                let code = `code-${++serial}`
                codes.set(code, {
                    login: options.signInAs,
                    ...url.searchParams.get("code_challenge") ? { challenge: url.searchParams.get("code_challenge")! } : {},
                })
                let back = new URL(url.searchParams.get("redirect_uri")!)
                back.searchParams.set("code", code)
                back.searchParams.set("state", url.searchParams.get("state") ?? "")
                return Response.redirect(back.toString(), 302)
            }
            if (path == "/login/device/code" && request.method == "POST") {
                let device = `device-${++serial}`
                devices.set(device, { login: options.deviceSignInAs ?? options.signInAs, entered: !holding })
                // A code waiting to be entered is asked after each second, as GitHub asks every five, rather than without pause.
                return json({
                    device_code: device,
                    user_code: userCode,
                    verification_uri: `${server.url}login/device`,
                    expires_in: 900,
                    interval: holding ? 1 : 0,
                })
            }
            if (path == "/login/device")
                return devicePage(request, devices, options.deviceSignInAs ?? options.signInAs)
            if (path == "/login/oauth/access_token" && request.method == "POST") {
                let text = await request.text()
                let body = (request.headers.get("content-type") ?? "").includes("json")
                    ? JSON.parse(text) as Record<string, string>
                    : Object.fromEntries(new URLSearchParams(text))
                if (body.client_id != options.clientId)
                    return json({ error: "incorrect_client_credentials" })
                requests.push(`grant ${body.grant_type ?? "code"}`)
                if (body.grant_type == "urn:ietf:params:oauth:grant-type:device_code") {
                    let device = devices.get(body.device_code ?? "")
                    // A code it doesn't know, such as one it gave before it restarted, is as good as expired.
                    if (!device)
                        return json({ error: "expired_token" })
                    return device.entered ? tokenFor(device.login, true) : json({ error: "authorization_pending" })
                }
                if (body.grant_type == "refresh_token") {
                    let login = renewals.get(body.refresh_token ?? "")
                    renewals.delete(body.refresh_token ?? "")
                    return tokenFor(login, true)
                }
                let granted = codes.get(body.code ?? "")
                codes.delete(body.code ?? "")
                let verified = !granted?.challenge || await challengeOf(body.code_verifier ?? "") == granted.challenge
                return tokenFor(granted && verified && body.client_secret == options.clientSecret ? granted.login : undefined, false)
            }
            let checked = path.match(/^\/applications\/([^/]+)\/token$/)
            if (checked && request.method == "POST") {
                if (
                    decodeURIComponent(checked[1]!) != options.clientId
                    || request.headers.get("authorization") != `Basic ${btoa(`${options.clientId}:${options.clientSecret}`)}`
                ) {
                    return json({ message: "Bad credentials" }, 401)
                }
                let token = (await request.json() as { access_token?: string }).access_token
                let user = options.users.find(candidate => candidate.token == token && (candidate.app ?? options.clientId) == options.clientId)
                return user
                    ? json({ token, app: { client_id: options.clientId }, user: { id: user.id, login: user.login }, expires_at: null, scopes: [] })
                    : missing()
            }

            let user = userOf(request)
            if (!user)
                return json({ message: "Bad credentials" }, 401)
            if (path == "/user")
                return json({ id: user.id, login: user.login })
            if (path == "/user/installations") {
                let owners = [
                    ...new Set(
                        options.repositories.filter(repository => repository.installed && repository.access[user.login]).map(repository => repository.owner),
                    ),
                ]
                let page = Number(url.searchParams.get("page") ?? 1)
                return json({
                    total_count: owners.length,
                    installations: page == 1
                        ? owners.map(owner => ({
                            id: installationId(owner),
                            account: { login: owner, type: "Organization" },
                            app_slug: "laneway-tours",
                            html_url: `${server.url.origin}/organizations/${owner}/settings/installations/${installationId(owner)}`,
                        }))
                        : [],
                })
            }
            let installation = path.match(/^\/user\/installations\/(\d+)\/repositories$/)
            if (installation) {
                let listed = options.repositories.filter(repository =>
                    installationId(repository.owner) == Number(installation[1]) && repository.installed && repository.access[user.login]
                )
                let page = Number(url.searchParams.get("page") ?? 1)
                return json({
                    total_count: listed.length,
                    repositories: page == 1
                        ? listed.map(repository => ({
                            id: repository.id,
                            name: repository.name,
                            full_name: `${repository.owner}/${repository.name}`,
                            owner: { login: repository.owner },
                            private: repository.private,
                            permissions: permissionsOf(repository, user.login),
                        }))
                        : [],
                })
            }

            let match = path.match(/^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/)
            let repository = match
                && options.repositories.find(candidate =>
                    candidate.owner == match[1] && (candidate.name == match[2] || candidate.formerNames?.includes(match[2]!))
                )
            if (!match || !repository || !canRead(repository, user))
                return missing()
            let rest = match[3] ?? ""
            if (user.contents == false && /^\/(git|compare)\//.test(rest))
                return missing()
            if (rest == "") {
                return json({
                    id: repository.id,
                    full_name: `${repository.owner}/${repository.name}`,
                    private: repository.private,
                    default_branch: repository.defaultBranch ?? "main",
                    permissions: permissionsOf(repository, user.login),
                })
            }
            let branch = rest.match(/^\/git\/ref\/heads\/(.+)$/)
            if (branch) {
                let sha = git(repository, "rev-parse", "--verify", `refs/heads/${decodeURIComponent(branch[1]!)}^{commit}`)?.toString().trim()
                return sha && commitHere(repository, sha) ? json({ ref: `refs/heads/${branch[1]}`, object: { sha, type: "commit" } }) : missing()
            }
            let pull = rest.match(/^\/pulls\/(\d+)$/)
            if (pull) {
                let found = repository.pulls[Number(pull[1])]
                return found
                    ? json({
                        state: found.state,
                        merged_at: found.merged ? found.closedAt : null,
                        closed_at: found.closedAt ?? null,
                        head: { sha: found.head },
                        ...found.base ? { base: { sha: found.base } } : {},
                    })
                    : missing()
            }
            let compare = rest.match(/^\/compare\/([0-9a-f]+)\.\.\.([0-9a-f]+)$/)
            if (compare) {
                let [, base, head] = compare as unknown as [string, string, string]
                if (!commitHere(repository, base) || !commitHere(repository, head))
                    return missing()
                let mergeBase = git(repository, "merge-base", base, head)?.toString().trim()
                let ahead = Number(git(repository, "rev-list", "--count", `${base}..${head}`)?.toString().trim())
                let behind = Number(git(repository, "rev-list", "--count", `${head}..${base}`)?.toString().trim())
                let status = ahead && behind ? "diverged" : ahead ? "ahead" : behind ? "behind" : "identical"
                return json({ status, ahead_by: ahead, behind_by: behind, merge_base_commit: { sha: mergeBase }, files: [] })
            }
            let commit = rest.match(/^\/git\/commits\/([0-9a-f]+)$/)
            if (commit) {
                return commitHere(repository, commit[1]!)
                    ? json({ sha: commit[1], tree: { sha: git(repository, "rev-parse", `${commit[1]}^{tree}`)!.toString().trim() } })
                    : missing()
            }
            let tree = rest.match(/^\/git\/trees\/([0-9a-f]+)$/)
            if (tree) {
                let listing = git(repository, "ls-tree", "-z", tree[1]!)
                if (!listing)
                    return missing()
                let entries = listing.toString("utf8").split("\0").filter(Boolean).map(entry => {
                    let [meta, name] = entry.split("\t") as [string, string]
                    let [mode, type, sha] = meta.split(" ")
                    return { path: name, mode, type, sha }
                })
                return json({ sha: tree[1], tree: entries, truncated: !!repository.truncatedTrees })
            }
            let blob = rest.match(/^\/git\/blobs\/([0-9a-f]+)$/)
            if (blob) {
                let bytes = git(repository, "cat-file", "blob", blob[1]!)
                return bytes ? new Response(new Uint8Array(bytes), { headers: { "content-type": "application/vnd.github.raw" } }) : missing()
            }
            return missing()
        },
    })
    return {
        url: server.url.origin,
        requests,
        failing,
        /** Leaves each device flow's code from now on waiting to be entered at its page, as GitHub waits for its user. */
        holdCodes() {
            holding = true
        },
        stop: () => server.stop(true),
    }
}

/**
 * GitHub's page for entering a device flow's code, saying it isn't GitHub. Every device flow has the same code, so
 * entering it signs each one waiting in.
 */
async function devicePage(request: Request, devices: Map<string, DeviceSignIn>, loginName: string) {
    let entered = request.method == "POST" ? String((await request.formData()).get("code") ?? "") : undefined
    let waiting = [...devices.values()].filter(device => !device.entered)
    let signedIn = entered?.toUpperCase().replace(/[^A-Z0-9]/g, "") == userCode.replace("-", "") && waiting.length > 0
    if (signedIn) {
        waiting.forEach(device => {
            device.entered = true
        })
    }

    let user = escaped(loginName)
    let problem = entered == undefined
        ? ""
        : `<p class="problem">No sign-in is waiting for ${escaped(entered)}. A code lasts 15 minutes, and restarting the stand-in forgets it: `
            + `run the tour tool again for another.</p>`
    let form = `<form method="post">
<label>Code from the tour tool <input name="code" autocomplete="off" autofocus placeholder="XXXX-XXXX"></label>
<button>Sign in as ${user}</button>
</form>`
    return standInPage(signedIn ? `<p>Signed in as <b>${user}</b>. If the tour tool is waiting, it carries on; if it ended, run it again.</p>` : problem + form)
}

function standInPage(body: string) {
    return new Response(
        `<!DOCTYPE html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Stand-in for GitHub</title>
<style>
:root { color-scheme: light dark; font: 16px/1.5 system-ui, sans-serif; }
body { max-width: 34rem; margin: 3rem auto; padding: 0 1rem; }
.problem { color: #c62828; }
input, button { font: inherit; margin: 0.25rem 0.5rem 0.25rem 0; }
</style>
<h1>Stand-in for GitHub</h1>
<p>This isn't GitHub. It's a stand-in running on this machine, so tour-web can be tried without a GitHub App, and nothing entered here leaves it.</p>
${body}`,
        { headers: { "content-type": "text/html; charset=utf-8" } },
    )
}

function escaped(text: string) {
    return text.replace(/[&<>"]/g, char => `&#${char.charCodeAt(0)};`)
}

function permissionsOf(repository: FakeRepository, login: string) {
    let access = repository.access[login]
    return { pull: true, push: access == "write" || access == "admin", admin: access == "admin" }
}

function installationId(owner: string) {
    return [...owner].reduce((sum, char) => sum * 31 + char.charCodeAt(0), 7) % 1000000
}

async function challengeOf(verifier: string) {
    let digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)))
    return btoa(String.fromCharCode(...digest)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}
