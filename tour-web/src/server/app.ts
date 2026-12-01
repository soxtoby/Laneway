import { checkTour, type TourCheck } from "@laneway/tour/check"
import { parseTour, type StackKey, stackKey, stackLabel, type Tour } from "@laneway/tour/format"
import { imageSize } from "@laneway/tour/images"
import { decodeText } from "@laneway/tour/patch"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { extname, join } from "node:path"
import { appUser, type GitHub, gitHub, GitHubSignedOut, GitHubUnavailable, type GitHubUser } from "./github"
import { expired, type Kept, keptUntil } from "./retention"
import { createTourSealer, decryptObject, encryptObject, newTourKey, type Seal } from "./seal"
import { base64url, cookie, type Sealer, setCookie } from "./sessions"
import { getJson, getText, putJson, putText, type Store } from "./store"

// tour-web (ADR 0034): tours published to an instance, each readable only by whoever GitHub says can read its
// repository. Readers sign in with the instance's GitHub App and keep their token in a sealed cookie; authors publish
// from the tour command line tool with their own. Each tour is stored encrypted, opened with a commit of its repository
// that the reader reads from GitHub (ADR 0040). A request is a Request and an answer a Response, so the same code
// serves Azure Functions, a local server, and tests.

export interface TourWebOptions {
    /** Where the instance is, such as https://tours.example.com, which GitHub sends readers back to. */
    publicUrl: string
    /** GitHub, such as https://github.com, whose repositories' tours this instance holds. */
    githubUrl: string
    githubApiUrl: string
    /** Where readers sign in to GitHub, if not `githubUrl`: a stand-in for GitHub when running locally. */
    githubSignInUrl?: string
    clientId: string
    clientSecret: string
    /** The secret GitHub signs its notices with. */
    webhookSecret: string
    sealer: Sealer
    /**
     * 32 random bytes as base64, from which every tour's key is sealed besides its commits (ADR 0040), so a copy of the
     * store opens no tour without it. Every tour stored can no longer be opened once it changes.
     */
    toursKey: string
    store: Store
    /** The folder of the built pages: the tour viewer and the front page. */
    www: string
    fetch?: typeof fetch
    /** The GitHub App's public page, such as https://github.com/apps/laneway-tours, where an organization installs it. */
    appUrl?: string
    /** The GitHub user IDs of the instance's administrators, who can delete any tour they can read. */
    administrators?: number[]
    /** Records what happened, by tour and person, never with a tour's content. */
    log?: (event: string, fields: Record<string, unknown>) => void
    now?: () => number
    limits?: Partial<Limits>
}

export interface Limits {
    /** A tour's JSON and screenshots together. */
    tourBytes: number
    /** The tours one person may have published at once. */
    toursPerPublisher: number
}

/** How a tour stands against its commits on GitHub, as stored with it. */
export type Standing = TourCheck

/** How a tour stands, as kept in the clear beside it: a mismatch's problems name its files, so they're kept encrypted. */
type KeptStanding = { state: "checked" } | { state: "unchecked"; missing: string[] } | { state: "mismatch" }

interface Meta extends Kept {
    id: string
    title: string
    /** Its pull requests and branches, as the tour's stack names them. */
    stack: StackKey[]
    repository: { id: number; owner: string; name: string }
    publisher: GitHubUser
    standing: KeptStanding
    checkedAt: string
    /** The tour's key, sealed under each commit it opens with; none for a tour published before tours were encrypted. */
    seals?: Seal[]
}

/** A tour this person may read that can't be opened. */
class Unopenable extends Error {}

interface Identity {
    user: GitHubUser
    token: string
    /** A browser's session, whose requests that change something must come from the instance's own pages. */
    session: boolean
}

let sessionCookie = "__Host-tour-session"
let signInCookie = "__Host-tour-sign-in"
let sessionLifetime = 8 * 60 * 60 * 1000
let hour = 60 * 60 * 1000

export function createTourWeb(options: TourWebOptions) {
    let { store, sealer } = options
    let tourSealer = createTourSealer(options.toursKey)
    let fetcher = options.fetch ?? fetch
    let now = options.now ?? Date.now
    let log = options.log ?? (() => {})
    let limits: Limits = { tourBytes: 50 * 1024 * 1024, toursPerPublisher: 100, ...options.limits }
    let origin = new URL(options.publicUrl).origin
    let signInUrl = options.githubSignInUrl ?? options.githubUrl
    let github = (token: string) => gitHub(options.githubApiUrl, token, fetcher)
    let assets = assetFiles(options.www)
    if (!assets.has("/index.html"))
        log("no-page", { folder: options.www })

    // Who a token belongs to, and which repositories it can read, are asked of GitHub at most every few minutes. A token
    // sent by the tour tool must be one this instance's App issued: another App's would reach repositories that never
    // installed this one. A session's token came from the App's own sign-in.
    let users = new Expiring<GitHubUser>()
    let readers = new Expiring<true>()
    // Opened tours, and their keys, are kept for a few minutes, and only in memory: a key for each token that opened
    // its tour, so no one reads a tour without their own token reaching one of its commits.
    let keys = new Expiring<Uint8Array<ArrayBuffer>>()
    let tours = new Expiring<Tour>()
    let opening = 5 * 60 * 1000
    // Expired values leave memory within a minute, even where no one asks for anything more.
    setInterval(() => {
        for (let values of [users, readers, keys, tours])
            values.prune(now())
    }, 60 * 1000).unref()

    async function identity(request: Request): Promise<Identity | undefined> {
        let bearer = request.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1]
        if (bearer) {
            let key = await digest(bearer)
            let user = users.get(key, now())
                ?? users.set(key, await appUser(options.githubApiUrl, options.clientId, options.clientSecret, bearer, fetcher), now() + 5 * 60 * 1000)
            return { user, token: bearer, session: false }
        }
        let session = await sealer.open<{ token: string; user: GitHubUser }>("session", cookie(request.headers.get("cookie"), sessionCookie), now())
        return session && { ...session, session: true }
    }

    /** A tour this person can read: one whose repository GitHub says they can read now, or did a few minutes ago. */
    async function readableMeta(id: string, who: Identity) {
        let meta = await getJson<Meta>(store, `tours/${id}/meta.json`)
        if (!meta)
            return undefined
        let key = `${await digest(who.token)}:${meta.repository.id}`
        if (readers.get(key, now()))
            return meta
        let readable = await github(who.token).readableRepository(meta.repository.owner, meta.repository.name)
        if (readable != meta.repository.id)
            return undefined
        readers.set(key, true, now() + 5 * 60 * 1000)
        return meta
    }

    /** A tour's key, unsealed with one of its commits as this person reads it from GitHub. */
    async function tourKey(meta: Meta, who: Identity) {
        let held = `${await digest(who.token)}:${meta.id}`
        let kept = keys.get(held, now())
        if (kept)
            return kept
        if (!meta.seals)
            throw new Unopenable("This tour was published before tours were encrypted. Publish it again.")
        let hub = github(who.token)
        let found = false
        for (let seal of meta.seals) {
            let tree = await hub.commitTree(meta.repository.owner, meta.repository.name, seal.commit)
            let key = tree && await tourSealer.unseal(seal, meta.id, tree)
            if (key)
                return keys.set(held, key, now() + opening)
            found ||= !!tree
        }
        throw new Unopenable(
            found
                ? "This tour was locked with a key this instance no longer has, so it can't be opened. Publish it again."
                : "GitHub no longer has the commits this tour is locked to, so it can't be opened.",
        )
    }

    /** How a tour stands, with a mismatch's problems decrypted. */
    async function standingOf(meta: Meta, who: Identity): Promise<Standing> {
        if (meta.standing.state != "mismatch")
            return meta.standing
        let problems = await opened(meta, who, "problems.json")
        return { state: "mismatch", problems: problems ? JSON.parse(new TextDecoder().decode(problems.bytes)) as string[] : [] }
    }

    /** One of a tour's stored objects, decrypted. */
    async function opened(meta: Meta, who: Identity, part: string) {
        let object = await store.get(`tours/${meta.id}/${part}`)
        return object && { bytes: await decryptObject(await tourKey(meta, who), `${meta.id}/${part}`, object.bytes), contentType: object.contentType }
    }

    async function storedTour(meta: Meta, who: Identity) {
        // Only to someone whose own token opens it.
        await tourKey(meta, who)
        let cached = tours.get(meta.id, now())
        if (cached)
            return cached
        let stored = await opened(meta, who, "tour.json")
        let parsed = stored && parseTour(JSON.parse(new TextDecoder().decode(stored.bytes)))
        if (!parsed?.ok)
            throw new Error(`Tour ${meta.id} is stored unreadable`)
        return tours.set(meta.id, parsed.value, now() + opening)
    }

    async function handle(request: Request): Promise<Response> {
        let url = new URL(request.url)
        let path = url.pathname
        let method = request.method
        try {
            if (method == "GET" && path == "/")
                return builtPage("/manage.html")
            if (method == "GET" && path == "/auth/sign-in")
                return await signIn(url)
            if (method == "GET" && path == "/auth/callback")
                return await callback(request, url)
            if (method == "POST" && path == "/auth/sign-out")
                return answer(303, undefined, { location: "/", "set-cookie": setCookie(sessionCookie, "", 0) })
            if (method == "GET" && path == "/api/config")
                return json(200, { clientId: options.clientId, githubUrl: signInUrl })
            if (method == "GET" && path == "/api/manage")
                return await manage(request)
            if (method == "POST" && path == "/github/notices")
                return await notice(request)
            if (method == "POST" && path == "/api/tours")
                return await publish(request)
            let shown = path.match(/^\/t\/([\w-]{22})$/)
            if (method == "GET" && shown)
                return await tourPage(request, shown[1]!)
            let api = path.match(/^\/api\/tours\/([\w-]{22})(?:\/(screens\/[\w.-]+\.(?:png|jpg)|context|status|check))?$/)
            if (api)
                return await tourApi(request, method, api[1]!, api[2], url)
            if (method == "GET") {
                let asset = assets.get(path)
                if (asset)
                    return file(asset)
            }
            return json(404, { error: "Not found" })
        } catch (error) {
            if (error instanceof GitHubSignedOut)
                return json(401, { error: "Sign in again." })
            if (error instanceof Unopenable)
                return json(410, { error: error.message })
            if (error instanceof GitHubUnavailable) {
                log("github-unavailable", { path, reason: error.message })
                return json(502, { error: "GitHub didn't answer as it should. Try again." })
            }
            log("error", { path, reason: error instanceof Error ? error.message : String(error) })
            return json(500, { error: "Something went wrong." })
        }
    }

    // Signing in is GitHub's web flow with PKCE: GitHub sends the reader back with a code for their token, which is
    // sealed in a cookie only this site sends and no script reads.
    async function signIn(url: URL) {
        let back = url.searchParams.get("return") ?? ""
        let state = base64url(crypto.getRandomValues(new Uint8Array(16)))
        let verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
        let challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))))
        let sealed = await sealer.seal("sign-in", { state, verifier, back: /^\/t\/[\w-]{22}$/.test(back) ? back : "/" }, 10 * 60 * 1000, now())
        let authorize = new URL(`${signInUrl}/login/oauth/authorize`)
        authorize.search = new URLSearchParams({
            client_id: options.clientId,
            redirect_uri: `${origin}/auth/callback`,
            state,
            code_challenge: challenge,
            code_challenge_method: "S256",
        }).toString()
        return answer(302, undefined, { location: authorize.toString(), "set-cookie": setCookie(signInCookie, sealed, 600) })
    }

    async function callback(request: Request, url: URL) {
        let started = await sealer.open<{ state: string; verifier: string; back: string }>(
            "sign-in",
            cookie(request.headers.get("cookie"), signInCookie),
            now(),
        )
        let code = url.searchParams.get("code")
        if (!started || !code || url.searchParams.get("state") != started.state)
            return page(message("Signing in didn't finish", "Open the tour's link, or this site, again to sign in."), 400)
        let response = await fetcher(`${signInUrl}/login/oauth/access_token`, {
            method: "POST",
            headers: { accept: "application/json", "content-type": "application/json" },
            body: JSON.stringify({
                client_id: options.clientId,
                client_secret: options.clientSecret,
                code,
                redirect_uri: `${origin}/auth/callback`,
                code_verifier: started.verifier,
            }),
            signal: AbortSignal.timeout(30000),
        })
        let granted = response.ok ? await response.json() as { access_token?: string; expires_in?: number } : {}
        if (!granted.access_token)
            return page(message("GitHub didn't sign you in", "Open the tour's link, or this site, again to sign in."), 400)
        let user = await github(granted.access_token).user()
        let lifetime = Math.min(sessionLifetime, (granted.expires_in ?? Infinity) * 1000)
        let sealed = await sealer.seal("session", { token: granted.access_token, user }, lifetime, now())
        log("signed-in", { user: user.login })
        return answer(302, undefined, { location: started.back, "set-cookie": setCookie(sessionCookie, sealed, Math.floor(lifetime / 1000)) })
    }

    async function tourPage(request: Request, id: string) {
        if (!await identity(request))
            return answer(302, undefined, { location: `/auth/sign-in?return=${encodeURIComponent(`/t/${id}`)}` })
        return builtPage("/index.html")
    }

    function builtPage(name: string) {
        let built = assets.get(name)
        return built ? file(built) : json(500, { error: "The page isn't built." })
    }

    /**
     * The instance as one person sees it: each installation of the App they can reach, the repositories they can reach
     * in it, and each one's tours, found by the repository's ID as a tour's readers are. Nothing else lists tours, so a
     * repository GitHub doesn't list for this person shows them none of its tours.
     */
    async function manage(request: Request) {
        let who = await identity(request)
        if (!who)
            return json(401, { error: "Sign in to see the tours here." })
        let [installations, indexed] = await Promise.all([github(who.token).installations(), store.list("index/repositories/")])
        let toursOf = new Map<number, string[]>()
        for (let name of indexed) {
            let [, , repository, id] = name.split("/") as [string, string, string, string]
            toursOf.set(Number(repository), [...toursOf.get(Number(repository)) ?? [], id])
        }
        let byName = (one: string, other: string) => one.localeCompare(other, "en", { sensitivity: "base" })
        let listed = await Promise.all(installations.map(async installation => ({
            account: installation.account,
            ...installation.settingsUrl ? { settingsUrl: installation.settingsUrl } : {},
            repositories: (await Promise.all(installation.repositories.map(async repository => {
                let deletes = repository.admin || !!options.administrators?.includes(who.user.id)
                let tours = await Promise.all((toursOf.get(repository.id) ?? []).map(id => listedTour(id, repository.id, who, deletes)))
                return {
                    owner: repository.owner,
                    name: repository.name,
                    url: `${options.githubUrl}/${repository.owner}/${repository.name}`,
                    canWrite: repository.canWrite,
                    tours: tours.filter(tour => tour != undefined).sort((one, other) => other.publishedAt.localeCompare(one.publishedAt)),
                }
            }))).sort((one, other) => byName(one.name, other.name)),
        })))
        listed.sort((one, other) => byName(one.account, other.account))
        let count = listed.flatMap(installation => installation.repositories.flatMap(repository => repository.tours)).length
        log("listed", { user: who.user.login, tours: count })
        return json(200, {
            user: who.user.login,
            origin,
            // Where the tour tool signs in, which it's told unless it's GitHub itself.
            github: signInUrl,
            ...options.appUrl ? { appUrl: options.appUrl } : {},
            installations: listed,
        })
    }

    /** A tour as the front page lists it, from what's kept beside it in the clear, rather than its tour.json. */
    async function listedTour(id: string, repositoryId: number, who: Identity, deletesAny: boolean) {
        let meta = await getJson<Meta>(store, `tours/${id}/meta.json`)
        if (meta?.repository.id != repositoryId)
            return undefined
        let [opened, closed] = await Promise.all([getText(store, `tours/${id}/opened`), closedPullRequests(id)])
        return {
            id,
            url: `${origin}/t/${id}`,
            title: meta.title,
            stack: meta.stack.map(key => ({ label: stackLabel(key), closed: typeof key == "number" && closed.has(key) })),
            publisher: meta.publisher.login,
            publishedAt: meta.publishedAt,
            ...opened ? { openedAt: opened } : {},
            keptUntil: new Date(keptUntil(meta, opened, closed)).toISOString(),
            standing: meta.standing.state,
            canDelete: deletesAny || meta.publisher.id == who.user.id,
        }
    }

    /** When each of a tour's pull requests closed, as GitHub's notices said. */
    async function closedPullRequests(id: string) {
        let markers = await store.list(`tours/${id}/closed/`)
        return new Map(await Promise.all(markers.map(async marker => [Number(marker.split("/").at(-1)), (await getText(store, marker)) ?? ""] as const)))
    }

    async function tourApi(request: Request, method: string, id: string, part: string | undefined, url: URL) {
        let who = await identity(request)
        if (!who)
            return json(401, { error: "Sign in to read this tour." })
        if (method != "GET" && who.session && request.headers.get("origin") != origin)
            return json(403, { error: "That request didn't come from this site." })
        let meta = await readableMeta(id, who)
        // A tour that doesn't exist and one this person can't read look the same.
        if (!meta)
            return json(404, { error: "There's no tour here that you can read." })
        let { owner, name } = meta.repository
        if (method == "GET" && part == undefined) {
            let stored = await opened(meta, who, "tour.json")
            if (!stored)
                throw new Error(`Tour ${id} has no tour.json`)
            let text = new TextDecoder().decode(stored.bytes)
            let lastOpened = await getText(store, `tours/${id}/opened`)
            if (!lastOpened || now() - Date.parse(lastOpened) > hour)
                await putText(store, `tours/${id}/opened`, new Date(now()).toISOString())
            log("read", { tour: id, user: who.user.login })
            let fields = JSON.stringify({ standing: await standingOf(meta, who), publisher: meta.publisher.login, publishedAt: meta.publishedAt })
            return answer(200, `${fields.slice(0, -1)},"tour":${text}}`, { "content-type": "application/json" })
        }
        if (method == "GET" && part?.startsWith("screens/")) {
            let image = await opened(meta, who, part)
            return image
                ? answer(200, image.bytes, { "content-type": image.contentType, "cache-control": "private, max-age=3600" })
                : json(404, { error: "Not found" })
        }
        if (method == "GET" && part == "context") {
            // Only a file the tour shows, at its own pull request's commits.
            let tour = await storedTour(meta, who)
            let file = tour.files[url.searchParams.get("file") ?? ""]
            let pr = tour.stack.find(entry => stackKey(entry) == file?.pr)
            if (!file || !pr || file.binary)
                return json(404, { error: "That isn't one of this tour's files." })
            let commits = github(who.token).commits(owner, name)
            let [old, current] = await Promise.all([
                file.status == "added" ? new Uint8Array() : commits.read(pr.base.sha, file.path),
                file.status == "deleted" ? new Uint8Array() : commits.read(pr.head.sha, file.path),
            ])
            if (!old || !current)
                return json(404, { error: "GitHub doesn't have this file at the tour's commits." })
            return json(200, { old: decodeText(old), new: decodeText(current) })
        }
        if (method == "GET" && part == "status")
            return json(200, await stackStatus(who, meta, await storedTour(meta, who)))
        if (method == "POST" && part == "check")
            return json(200, await recheck(who, meta, await storedTour(meta, who)))
        if (method == "DELETE" && part == undefined) {
            if (meta.publisher.id != who.user.id && !options.administrators?.includes(who.user.id) && !await administers(who, meta))
                return json(403, { error: "Only whoever published a tour, or an administrator of its repository or this site, can delete it." })
            await remove(meta)
            log("deleted", { tour: id, user: who.user.login })
            return answer(204)
        }
        return json(405, { error: "Not allowed" })
    }

    /**
     * Whether GitHub says this person administers the tour's repository, as an organization's owners do, found by its
     * ID, which stays the same when it's renamed or moves to another owner.
     */
    async function administers(who: Identity, meta: Meta) {
        let installations = await github(who.token).installations()
        return installations.some(installation => installation.repositories.some(repository => repository.id == meta.repository.id && repository.admin))
    }

    /** Where each pull request stands on GitHub now, against the commits the tour shows. */
    async function stackStatus(who: Identity, meta: Meta, tour: Tour) {
        let hub = github(who.token)
        let { owner, name } = meta.repository
        // A branch without a pull request has nothing on GitHub to stand against.
        let requests = tour.stack.flatMap(pr => pr.number == undefined ? [] : [{ ...pr, number: pr.number }])
        return Promise.all(requests.map(async pr => {
            let current = await hub.pullRequest(owner, name, pr.number)
            if (!current)
                return { pr: pr.number, state: "missing" }
            if (current.state == "closed")
                return { pr: pr.number, state: current.merged ? "merged" : "closed" }
            if (current.head == pr.head.sha)
                return { pr: pr.number, state: "current" }
            let compared = await hub.compare(owner, name, pr.head.sha, current.head)
            return compared?.status == "ahead"
                ? { pr: pr.number, state: "moved", since: compared.aheadBy, head: current.head }
                : { pr: pr.number, state: "rewritten", head: current.head }
        }))
    }

    /** A tour published before GitHub had its commits is checked again, by whoever reads it, every ten minutes at most. */
    async function recheck(who: Identity, meta: Meta, tour: Tour) {
        if (meta.standing.state != "unchecked" || now() - Date.parse(meta.checkedAt) < 10 * 60 * 1000)
            return standingOf(meta, who)
        let { standing } = await vouch(github(who.token), meta.repository.owner, meta.repository.name, tour)
        if (standing.state == "mismatch") {
            let problems = new TextEncoder().encode(JSON.stringify(standing.problems))
            await store.put(
                `tours/${meta.id}/problems.json`,
                await encryptObject(await tourKey(meta, who), `${meta.id}/problems.json`, problems),
                "application/json",
            )
        }
        let kept: KeptStanding = standing.state == "mismatch" ? { state: "mismatch" } : standing
        await putJson(store, `tours/${meta.id}/meta.json`, { ...meta, standing: kept, checkedAt: new Date(now()).toISOString() } satisfies Meta)
        log("checked", { tour: meta.id, user: who.user.login, standing: standing.state })
        return standing
    }

    async function publish(request: Request) {
        let bearer = request.headers.get("authorization")
        if (!bearer)
            return json(401, { error: "Publish with the tour command line tool, signed in to GitHub." })
        let who = (await identity(request))!
        let length = Number(request.headers.get("content-length") ?? 0)
        let ceiling = Math.ceil(limits.tourBytes * 1.4) + 1024 * 1024
        if (length > ceiling)
            return json(413, { error: "This tour is too big to publish." })
        let body: { tour?: unknown; screens?: Record<string, unknown> }
        try {
            let bytes = new Uint8Array(await request.arrayBuffer())
            if (bytes.length > ceiling)
                return json(413, { error: "This tour is too big to publish." })
            body = JSON.parse(new TextDecoder().decode(bytes)) as typeof body
        } catch {
            return json(400, { error: "That isn't a tour to publish." })
        }
        let parsed = parseTour(body.tour)
        if (!parsed.ok)
            return json(422, { error: "This tour can't be published.", problems: parsed.problems })
        let tour = parsed.value
        let problems = [...pathProblems(tour)]
        let repository = tour.repository.url?.match(new RegExp(`^${escapeRegExp(options.githubUrl)}/([\\w.-]+)/([\\w.-]+)$`))
        if (!repository)
            problems.push(`Its repository isn't on ${options.githubUrl}: build it from a clone of one there.`)
        let screens = new Map<string, Uint8Array<ArrayBuffer>>()
        let bytes = 0
        for (let screen of tour.screens) {
            let given = body.screens?.[screen.image]
            let image = typeof given == "string" ? Uint8Array.from(atob(given), char => char.charCodeAt(0)) : undefined
            let size = image && imageSize(image)
            if (!image || !size || !screen.image.endsWith(`.${size.type}`) || size.width != screen.width || size.height != screen.height)
                problems.push(`${screen.image}: missing, or not the PNG or JPEG the tour measured`)
            else {
                screens.set(screen.image, image)
                bytes += image.length
            }
        }
        for (let image of Object.keys(body.screens ?? {})) {
            if (!tour.screens.some(screen => screen.image == image))
                problems.push(`${image}: not one of the tour's screenshots`)
        }
        let text = JSON.stringify(tour)
        bytes += text.length
        if (bytes > limits.tourBytes)
            problems.push(`It's ${Math.ceil(bytes / 1024 / 1024)} MB; tours here hold ${Math.floor(limits.tourBytes / 1024 / 1024)} MB at most.`)
        if (problems.length || !repository)
            return json(422, { error: "This tour can't be published.", problems })
        let [, owner, name] = repository as unknown as [string, string, string]

        let hub = github(who.token)
        let installed = await hub.installedRepository(owner, name)
        if (!installed)
            return json(403, { error: `The Laneway Tours app isn't installed on ${owner}/${name}, or you can't reach it through it.` })
        if (!installed.canWrite)
            return json(403, { error: `Only someone who can write to ${owner}/${name} can publish its tours.` })
        let published = await store.list(`index/publishers/${who.user.id}/`)
        if (published.length >= limits.toursPerPublisher)
            return json(429, { error: `You have ${published.length} tours here, the most anyone can. Delete one to publish another.` })

        let { standing, states } = await vouch(hub, owner, name, tour)
        if (standing.state == "mismatch")
            return json(422, { error: "This tour doesn't match its commits on GitHub.", problems: standing.problems })

        let id = base64url(crypto.getRandomValues(new Uint8Array(16)))
        let key = newTourKey()
        let seals = await sealTour(hub, owner, name, id, key, tour)
        if (!seals.length)
            return json(422, { error: `GitHub has no commit of ${owner}/${name} to lock this tour to yet. Push its base, then publish it again.` })
        let at = new Date(now()).toISOString()
        let meta: Meta = {
            id,
            title: tour.title,
            stack: tour.stack.map(stackKey),
            repository: { id: installed.id, owner, name },
            publisher: who.user,
            publishedAt: at,
            prs: tour.stack.flatMap(pr => pr.number == undefined ? [] : [pr.number]),
            closedWhenPublished: states.every(state => state?.state != "open"),
            standing,
            checkedAt: at,
            seals,
        }
        for (let [image, data] of screens)
            await store.put(`tours/${id}/${image}`, await encryptObject(key, `${id}/${image}`, data), image.endsWith(".png") ? "image/png" : "image/jpeg")
        await store.put(`tours/${id}/tour.json`, await encryptObject(key, `${id}/tour.json`, new TextEncoder().encode(text)), "application/json")
        for (let [index, state] of states.entries()) {
            if (state?.state == "closed")
                await putText(store, `tours/${id}/closed/${tour.stack[index]!.number}`, state.closedAt ?? at)
        }
        await putJson(store, `tours/${id}/meta.json`, meta)
        for (let pr of meta.prs)
            await putText(store, `index/prs/${installed.id}/${pr}/${id}`, "")
        await putText(store, `index/publishers/${who.user.id}/${id}`, "")
        await putText(store, `index/repositories/${installed.id}/${id}`, "")
        log("published", { tour: id, user: who.user.login, repository: `${owner}/${name}`, standing: standing.state })
        return json(201, { id, url: `${origin}/t/${id}`, standing })
    }

    /**
     * Seals a tour's key under commits GitHub has, which only the repository's readers can read: its base, or failing
     * that, as for a tour of a branch based on commits not yet pushed, the default branch's latest commit; and its top
     * head, so it opens while GitHub has either.
     */
    async function sealTour(hub: GitHub, owner: string, name: string, id: string, key: Uint8Array<ArrayBuffer>, tour: Tour) {
        let seals: Seal[] = []
        let sealWith = async (commit: string | undefined) => {
            if (!commit || seals.some(seal => seal.commit == commit))
                return true
            let tree = await hub.commitTree(owner, name, commit)
            if (tree)
                seals.push(await tourSealer.seal(key, id, commit, tree))
            return !!tree
        }
        if (!await sealWith(tour.base.sha))
            await sealWith(await hub.defaultBranchHead(owner, name))
        await sealWith(tour.stack.at(-1)!.head.sha)
        return seals
    }

    /**
     * A tour checked against its commits on GitHub, and each open pull request's diff there against the tour's: GitHub
     * diffs a pull request from where its base branch and its head fork, which is where the tour's diff must start.
     */
    async function vouch(hub: GitHub, owner: string, name: string, tour: Tour) {
        let standing: Standing = await checkTour(tour, hub.commits(owner, name))
        // A branch without a pull request is never looked up: its state stays unknown, beside the others by place.
        let states = await Promise.all(tour.stack.map(pr => pr.number == undefined ? undefined : hub.pullRequest(owner, name, pr.number)))
        if (standing.state == "checked") {
            let problems: string[] = []
            for (let [index, pr] of tour.stack.entries()) {
                let state = states[index]
                if (state?.state != "open" || !state.base)
                    continue
                let compared = await hub.compare(owner, name, state.base, pr.head.sha)
                if (compared && compared.mergeBase != pr.base.sha) {
                    problems.push(
                        `#${pr.number}: on GitHub its diff starts at ${compared.mergeBase.slice(0, 7)}, not at ${pr.base.sha.slice(0, 7)} as the tour's does`,
                    )
                }
            }
            if (problems.length)
                standing = { state: "mismatch", problems }
        }
        return { standing, states }
    }

    async function remove(meta: Meta) {
        for (let name of await store.list(`tours/${meta.id}/`))
            await store.delete(name)
        for (let pr of meta.prs)
            await store.delete(`index/prs/${meta.repository.id}/${pr}/${meta.id}`)
        await store.delete(`index/publishers/${meta.publisher.id}/${meta.id}`)
        await store.delete(`index/repositories/${meta.repository.id}/${meta.id}`)
        tours.delete(meta.id)
        keys.forget(key => key.endsWith(`:${meta.id}`))
    }

    // GitHub's notices that a pull request closed or reopened, signed with the instance's secret. GitHub gives up on
    // one that takes ten seconds, so each only marks the tours it concerns.
    async function notice(request: Request) {
        let body = new Uint8Array(await request.arrayBuffer())
        if (!await signedBy(options.webhookSecret, body, request.headers.get("x-hub-signature-256")))
            return json(401, { error: "That notice isn't signed with this instance's secret." })
        if (request.headers.get("x-github-event") != "pull_request")
            return answer(204)
        let event = JSON.parse(new TextDecoder().decode(body)) as {
            action?: string
            number?: number
            repository?: { id?: number }
            pull_request?: { closed_at?: string | null }
        }
        if ((event.action != "closed" && event.action != "reopened") || !event.repository?.id || !event.number)
            return answer(204)
        let ids = (await store.list(`index/prs/${event.repository.id}/${event.number}/`)).map(name => name.split("/").at(-1)!)
        for (let id of ids) {
            let marker = `tours/${id}/closed/${event.number}`
            if (event.action == "closed")
                await putText(store, marker, event.pull_request?.closed_at ?? new Date(now()).toISOString())
            else
                await store.delete(marker)
        }
        log("notice", { action: event.action, repository: event.repository.id, pr: event.number, tours: ids.length })
        return answer(204)
    }

    /** Deletes every tour that's no longer kept. */
    async function sweep() {
        let deleted = 0
        for (let name of await store.list("tours/")) {
            if (!name.endsWith("/meta.json"))
                continue
            let meta = await getJson<Meta>(store, name)
            if (!meta)
                continue
            if (expired(meta, await getText(store, `tours/${meta.id}/opened`), await closedPullRequests(meta.id), now())) {
                await remove(meta)
                deleted++
            }
        }
        log("swept", { deleted })
        return deleted
    }

    return { handle, sweep }
}

/** Paths a tour names that couldn't be a file in a repository, which the instance never asks GitHub for. */
function* pathProblems(tour: Tour) {
    for (let [key, file] of Object.entries(tour.files)) {
        let parts = file.path.split("/")
        if (parts.some(part => part == "" || part == "." || part == ".." || part.includes("\\") || part.includes("\0")))
            yield `${key}: not a path in a repository`
    }
}

async function signedBy(secret: string, body: Uint8Array<ArrayBuffer>, header: string | null) {
    let key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
    let expected = `sha256=${[...new Uint8Array(await crypto.subtle.sign("HMAC", key, body))].map(byte => byte.toString(16).padStart(2, "0")).join("")}`
    if (!header || header.length != expected.length)
        return false
    let difference = 0
    for (let index = 0; index < expected.length; index++)
        difference |= expected.charCodeAt(index) ^ header.charCodeAt(index)
    return difference == 0
}

async function digest(text: string) {
    return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))))
}

function escapeRegExp(text: string) {
    return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")
}

/** Values that last until their time, of which a few thousand are kept. */
class Expiring<T> {
    private readonly values = new Map<string, { value: T; until: number }>()
    get(key: string, now: number) {
        let found = this.values.get(key)
        if (found && found.until <= now)
            this.values.delete(key)
        return found && found.until > now ? found.value : undefined
    }
    /** Lets go of every value whose time has passed. */
    prune(now: number) {
        for (let [key, found] of this.values) {
            if (found.until <= now)
                this.values.delete(key)
        }
    }
    forget(test: (key: string) => boolean) {
        for (let key of this.values.keys()) {
            if (test(key))
                this.values.delete(key)
        }
    }
    set(key: string, value: T, until: number) {
        if (this.values.size > 5000)
            this.values.clear()
        this.values.set(key, { value, until })
        return value
    }
    delete(key: string) {
        this.values.delete(key)
    }
}

// Every answer forbids framing and sniffing, sends no referrer, and isn't cached unless it's a built file.
let securityHeaders = {
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
    "cache-control": "no-store",
}

/** The page's policy: the desktop app's, plus nothing from elsewhere, no framing, and forms only to this site. */
let pagePolicy =
    "default-src 'self'; style-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"

function answer(status: number, body?: BodyInit, headers: Record<string, string> = {}) {
    return new Response(body, { status, headers: { ...securityHeaders, ...headers } })
}

function json(status: number, value: unknown) {
    return answer(status, JSON.stringify(value), { "content-type": "application/json" })
}

function page(html: string, status = 200) {
    return answer(status, html, { "content-type": "text/html; charset=utf-8", "content-security-policy": pagePolicy })
}

function message(title: string, text: string) {
    let escape = (value: string) => value.replace(/[&<>"]/g, char => `&#${char.charCodeAt(0)};`)
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${
        escape(title)
    }</title></head><body><h1>${escape(title)}</h1><p>${escape(text)}</p></body></html>`
}

interface Asset {
    path: string
    contentType: string
    immutable: boolean
}

let contentTypes: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".wasm": "application/wasm",
    ".json": "application/json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".woff2": "font/woff2",
}

/** The built page's files by the path they're served at, listed once, so a request can't reach anything else. */
function assetFiles(folder: string) {
    let assets = new Map<string, Asset>()
    let entries: string[] = []
    try {
        entries = readdirSync(folder, { recursive: true }) as string[]
    } catch {
        return assets
    }
    for (let entry of entries) {
        let path = join(folder, entry)
        let type = contentTypes[extname(entry)]
        if (type && statSync(path).isFile())
            assets.set(`/${entry.replaceAll("\\", "/")}`, { path, contentType: type, immutable: !entry.endsWith(".html") })
    }
    return assets
}

function file(asset: Asset) {
    let headers: Record<string, string> = { "content-type": asset.contentType }
    if (asset.immutable)
        headers["cache-control"] = "public, max-age=31536000, immutable"
    if (asset.contentType.startsWith("text/html"))
        headers["content-security-policy"] = pagePolicy
    return answer(200, readFileSync(asset.path), headers)
}
