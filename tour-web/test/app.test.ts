import type { Tour } from "@laneway/tour/format"
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { resolveTour } from "../../tour/src/resolve"
import { asBranches, png, recipeDirectory, recipeSource, removeDirectories, type StackRepository, stackRepository, temporaryDirectory } from "../../tour/test/fixtures"
import { fakeGitHub, type FakeGitHubOptions, type FakeRepository } from "../scripts/fake-github"
import { createTourWeb, type Limits } from "../src/server/app"
import { createSealer } from "../src/server/sessions"
import { getJson, memoryStore, putJson } from "../src/server/store"

// tour-web against a stand-in for GitHub over the recipe stack: #11, #12, and #13 of example/recipe-box, which the
// author can write to and the reader can read; the stranger can read neither.

let instance = "https://tours.test"
let users = {
    author: { id: 1, login: "author", token: "token-author" },
    reader: { id: 2, login: "reader", token: "token-reader" },
    stranger: { id: 3, login: "stranger", token: "token-stranger" },
    /** Administers example/recipe-box where a test says so, as an organization's owner would. */
    owner: { id: 4, login: "owner", token: "token-owner" },
    /** Reads example/recipe-box where a test says so, with a token that reaches its metadata but not its contents. */
    metadata: { id: 5, login: "metadata", token: "token-metadata", contents: false },
    /** The author, with a token another App issued, which reaches example/recipe-box as if that App were installed there too. */
    elsewhere: { id: 1, login: "author", token: "token-author-elsewhere", app: "other-client" },
}
let day = 24 * 60 * 60 * 1000
let screenshot = png(800, 465)
let repository: StackRepository
let tour: Tour
/** The recipe tour with #11 a branch without a pull request, and the tour with no pull requests at all. */
let mixed: Tour
let branches: Tour
let www: string
let running: { stop(): void }[] = []

beforeAll(() => {
    let sourceDirectory = recipeDirectory()
    repository = stackRepository()
    let resolve = (source: ReturnType<typeof recipeSource>) =>
        resolveTour(source, { repository: repository.root, sourceDirectory, web: "https://github.com/example/recipe-box" }).tour!
    tour = resolve(recipeSource())
    mixed = resolve(asBranches(recipeSource(), [11]))
    branches = resolve(asBranches(recipeSource()))
    www = temporaryDirectory("www")
    writeFileSync(join(www, "index.html"), "<!DOCTYPE html><title>Tour</title>")
    writeFileSync(join(www, "manage.html"), "<!DOCTYPE html><title>Tours</title>")
    writeFileSync(join(www, "chunk-a1.js"), "export {}")
}, 30000)

afterEach(() => {
    for (let server of running.splice(0))
        server.stop()
})

afterAll(removeDirectories)

async function start(
    change: (repository: FakeRepository) => void = () => {},
    instanceOptions: { limits?: Partial<Limits>; administrators?: number[]; appUrl?: string; toursKey?: string; store?: ReturnType<typeof memoryStore> } = {},
    others: FakeRepository[] = [],
) {
    // Each pull request's base branch is the one below it, as GitHub would diff it.
    let bases = ["main", "recipes", "pantry"].map(branch => repository.git("rev-parse", branch).trim())
    let recipes: FakeRepository = {
        id: 41,
        owner: "example",
        name: "recipe-box",
        root: repository.root,
        private: true,
        installed: true,
        access: { author: "write", reader: "read" },
        pulls: Object.fromEntries(tour.stack.map((pr, index) => [pr.number, { state: "open", head: pr.head.sha, base: bases[index] }])),
    }
    change(recipes)
    let options: FakeGitHubOptions = {
        clientId: "app-client",
        clientSecret: "app-secret",
        users: Object.values(users),
        repositories: [recipes, ...others],
        signInAs: "reader",
    }
    let github = fakeGitHub(options)
    running.push(github)
    let store = instanceOptions.store ?? memoryStore()
    let clock = { now: Date.parse("2026-11-29T00:00:00Z") }
    let events: [string, Record<string, unknown>][] = []
    let app = createTourWeb({
        publicUrl: instance,
        githubUrl: "https://github.com",
        githubApiUrl: github.url,
        githubSignInUrl: github.url,
        clientId: "app-client",
        clientSecret: "app-secret",
        webhookSecret: "notice-secret",
        sealer: await createSealer(btoa(String.fromCharCode(...new Uint8Array(32).fill(7)))),
        toursKey: btoa(String.fromCharCode(...new Uint8Array(32).fill(9))),
        store,
        www,
        now: () => clock.now,
        log: (event, fields) => void events.push([event, fields]),
        ...instanceOptions,
    })
    let call = (path: string, init: RequestInit = {}) => app.handle(new Request(`${instance}${path}`, init))
    let publish = async (
        published: unknown = tour,
        token = users.author.token,
        screens: Record<string, string> = { "screens/list.png": base64(screenshot) },
    ) => {
        let response = await call("/api/tours", {
            method: "POST",
            headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
            body: JSON.stringify({ tour: published, screens }),
        })
        return { status: response.status, body: await response.json() as { id: string; url: string; standing: unknown; error?: string; problems?: string[] } }
    }
    /** Signs in through GitHub's web flow as someone, returning the session cookie. */
    let signIn = async (login: keyof typeof users, back = "/t/0123456789abcdefghijkl") => {
        options.signInAs = login
        let started = await call(`/auth/sign-in?return=${encodeURIComponent(back)}`)
        let state = cookieOf(started)
        let authorized = await fetch(started.headers.get("location")!, { redirect: "manual" })
        let finished = await app.handle(new Request(authorized.headers.get("location")!, { headers: { cookie: state } }))
        expect(finished.headers.get("location")).toBe(back)
        return cookieOf(finished)
    }
    let notify = async (action: string, number: number, secret = "notice-secret") => {
        let body = JSON.stringify({ action, number, repository: { id: 41 }, pull_request: { closed_at: new Date(clock.now).toISOString() } })
        return call("/github/notices", {
            method: "POST",
            headers: { "x-github-event": "pull_request", "x-hub-signature-256": await signature(secret, body) },
            body,
        })
    }
    return { app, github, store, clock, events, call, publish, signIn, notify, recipes }
}

describe("tour-web", () => {
    test("publishes a tour its author can write to, checked against GitHub, for readers of its repository alone", async () => {
        let { call, publish, signIn, events } = await start()

        let published = await publish()
        let reader = await signIn("reader")
        let read = await call(`/api/tours/${published.body.id}`, { headers: { cookie: reader } })
        let body = await read.json() as { tour: Tour; standing: unknown; publisher: string }
        let image = await call(`/api/tours/${published.body.id}/screens/list.png`, { headers: { cookie: reader } })
        let stranger = await call(`/api/tours/${published.body.id}`, { headers: { cookie: await signIn("stranger") } })
        let nowhere = await call("/api/tours/0123456789abcdefghijkl", { headers: { cookie: reader } })

        expect(published.status).toBe(201)
        expect(published.body).toEqual({ id: expect.stringMatching(/^[\w-]{22}$/), url: `${instance}/t/${published.body.id}`, standing: { state: "checked" } })
        expect([body.tour.title, body.standing, body.publisher]).toEqual([tour.title, { state: "checked" }, "author"])
        expect(read.headers.get("cache-control")).toBe("no-store")
        expect([image.status, image.headers.get("content-type"), new Uint8Array(await image.arrayBuffer())]).toEqual([200, "image/png", screenshot])
        expect([stranger.status, await stranger.json()]).toEqual([404, await nowhere.json()])
        expect(JSON.stringify(events)).not.toContain(tour.files["11:src/menu.ts"]!.patch!.slice(0, 40))
    }, 30000)

    test("sends a reader who isn't signed in to sign in, then back to the tour", async () => {
        let { call, publish, signIn } = await start()
        let { body } = await publish()

        let page = await call(`/t/${body.id}`)
        let api = await call(`/api/tours/${body.id}`)
        let session = await signIn("reader", `/t/${body.id}`)
        let shown = await call(`/t/${body.id}`, { headers: { cookie: session } })
        let started = await call(`/auth/sign-in?return=${encodeURIComponent("https://elsewhere.test/")}`)
        let forged = await call(`/auth/callback?code=code-1&state=forged`, { headers: { cookie: cookieOf(started) } })
        let tampered = await call(`/api/tours/${body.id}`, { headers: { cookie: session.replace(/.{4}$/, "AAAA") } })

        expect([page.status, page.headers.get("location")]).toEqual([302, `/auth/sign-in?return=%2Ft%2F${body.id}`])
        expect(api.status).toBe(401)
        expect(session).toStartWith("__Host-tour-session=")
        expect([shown.status, await shown.text()]).toEqual([200, "<!DOCTYPE html><title>Tour</title>"])
        expect(shown.headers.get("content-security-policy")).toContain("frame-ancestors 'none'")
        expect(new URL(started.headers.get("location")!).searchParams.get("code_challenge_method")).toBe("S256")
        expect(forged.status).toBe(400)
        expect(tampered.status).toBe(401)
    }, 30000)

    test("refuses to publish a tour it can't vouch for, storing nothing", async () => {
        let { call, publish, github, store, recipes } = await start()
        let edited = structuredClone(tour)
        edited.files["11:src/menu.ts"]!.patch = edited.files["11:src/menu.ts"]!.patch!.replace("+    return days * 4", "+    return days * 5")
        let escaping = structuredClone(tour)
        escaping.files["11:src/menu.ts"]!.path = "src/../../menu.ts"

        let anonymous = await call("/api/tours", { method: "POST", body: "{}" })
        let readOnly = await publish(tour, users.reader.token)
        let mismatched = await publish(edited)
        let outside = await publish(escaping)
        let resized = await publish(tour, users.author.token, { "screens/list.png": base64(png(10, 10)) })
        github.failing.add("/user/installations")
        let unavailable = await publish()
        github.failing.clear()
        recipes.installed = false
        let uninstalled = await publish()

        expect(anonymous.status).toBe(401)
        expect([readOnly.status, readOnly.body.error]).toEqual([403, "Only someone who can write to example/recipe-box can publish its tours."])
        expect([mismatched.status, mismatched.body.problems]).toEqual([422, ["#11 src/menu.ts: its patch doesn't turn #11's base into its head"]])
        expect([outside.status, outside.body.problems]).toEqual([422, ["files.11:src/menu.ts.path: A path within the repository"]])
        expect([resized.status, resized.body.problems]).toEqual([422, ["screens/list.png: missing, or not the PNG or JPEG the tour measured"]])
        expect(unavailable.status).toBe(502)
        expect(uninstalled.status).toBe(403)
        expect(store.names()).toEqual([])
    }, 30000)

    test("publishes a tour of commits GitHub doesn't have yet as not checked, and checks it once it has them", async () => {
        let top = tour.stack[2]!.head.sha
        let { call, publish, signIn, clock, recipes } = await start(recipes => recipes.unpushed = new Set([top]))

        let published = await publish()
        let reader = await signIn("reader")
        let early = await call(`/api/tours/${published.body.id}/check`, { method: "POST", headers: { cookie: reader, origin: instance } })
        recipes.unpushed = undefined
        clock.now += 11 * 60 * 1000
        let elsewhere = await call(`/api/tours/${published.body.id}/check`, { method: "POST", headers: { cookie: reader, origin: "https://elsewhere.test" } })
        let checked = await call(`/api/tours/${published.body.id}/check`, { method: "POST", headers: { cookie: reader, origin: instance } })
        let read = await call(`/api/tours/${published.body.id}`, { headers: { cookie: reader } })

        expect([published.status, published.body.standing]).toEqual([201, { state: "unchecked", missing: [top] }])
        expect(await early.json()).toEqual({ state: "unchecked", missing: [top] })
        expect(elsewhere.status).toBe(403)
        expect(await checked.json()).toEqual({ state: "checked" })
        expect((await read.json() as { standing: unknown }).standing).toEqual({ state: "checked" })
    }, 30000)

    test("reads the lines a patch leaves out from GitHub, with the reader's own token, for the tour's own files alone", async () => {
        let { call, publish, signIn, github } = await start()
        let { body } = await publish()
        let reader = await signIn("reader")
        let pr = tour.stack[0]!

        let context = await call(`/api/tours/${body.id}/context?file=${encodeURIComponent("11:src/menu.ts")}`, { headers: { cookie: reader } })
        let foreign = await call(`/api/tours/${body.id}/context?file=${encodeURIComponent("11:../secret")}`, { headers: { cookie: reader } })
        let stranger = await call(`/api/tours/${body.id}/context?file=${encodeURIComponent("11:src/menu.ts")}`, {
            headers: { cookie: await signIn("stranger") },
        })

        expect(await context.json()).toEqual({
            old: repository.git("show", `${pr.base.sha}:src/menu.ts`),
            new: repository.git("show", `${pr.head.sha}:src/menu.ts`),
        })
        expect(foreign.status).toBe(404)
        expect(stranger.status).toBe(404)
        expect(github.requests.filter(request => /\/\.\.(\/|$)/.test(request))).toEqual([])
    }, 30000)

    test("says where each pull request stands on GitHub now", async () => {
        repository.git("checkout", "-q", "pantry")
        writeFileSync(join(repository.root, "src", "later.ts"), "export let later = 1\n")
        repository.git("add", "-A")
        repository.git("-c", "user.name=Test", "-c", "user.email=test@example.test", "commit", "-qm", "Later")
        let moved = repository.git("rev-parse", "HEAD").trim()
        let { call, publish, signIn, recipes } = await start()
        let { body } = await publish()
        recipes.pulls[11] = { state: "closed", merged: true, closedAt: "2026-11-29T01:00:00Z", head: tour.stack[0]!.head.sha }
        recipes.pulls[12] = { state: "open", head: moved }
        delete recipes.pulls[13]

        let status = await call(`/api/tours/${body.id}/status`, { headers: { cookie: await signIn("reader") } })

        expect(await status.json()).toEqual([{ pr: 11, state: "merged" }, { pr: 12, state: "moved", since: 1, head: moved }, { pr: 13, state: "missing" }])
    }, 30000)

    test("keeps a tour until three days after its pull requests close, or 30 days after anyone last opened it", async () => {
        let { call, publish, signIn, notify, store, clock, app } = await start()
        let kept = (id: string) => store.names().some(name => name.startsWith(`tours/${id}/`))
        let closing = await publish()
        let reopened = await publish()
        let unopened = await publish()
        let opened = await publish()

        expect((await notify("closed", 11, "another-secret")).status).toBe(401)
        for (let pr of [11, 12, 13])
            expect((await notify("closed", pr)).status).toBe(204)
        expect((await notify("reopened", 13)).status).toBe(204)
        await app.sweep()
        let early = [closing, reopened, unopened, opened].map(tour => kept(tour.body.id))
        clock.now += 20 * day
        await call(`/api/tours/${opened.body.id}`, { headers: { cookie: await signIn("reader") } })
        clock.now += 11 * day
        await app.sweep()

        expect(early).toEqual([true, true, true, true])
        expect([closing, reopened, unopened, opened].map(tour => kept(tour.body.id))).toEqual([false, false, false, true])
        expect(store.names().filter(name => name.startsWith("index/")).every(name => name.endsWith(opened.body.id))).toBe(true)
    }, 30000)

    test("deletes a tour published after its pull requests closed 30 days later, however often it's opened", async () => {
        let { call, publish, signIn, store, clock, app } = await start(recipes => {
            for (let pull of Object.values(recipes.pulls))
                Object.assign(pull, { state: "closed", closedAt: "2026-11-01T00:00:00Z" })
        })
        let { body } = await publish()
        let reader = await signIn("reader")

        clock.now += 29 * day
        await call(`/api/tours/${body.id}`, { headers: { cookie: reader } })
        await app.sweep()
        let early = store.names().length
        clock.now += 2 * day
        await app.sweep()

        expect(early).toBeGreaterThan(0)
        expect(store.names()).toEqual([])
    }, 30000)

    test("lets a tour's publisher, and administrators of its repository, delete it", async () => {
        let { call, publish, signIn, store } = await start(recipes => recipes.access.owner = "admin")
        let first = await publish()
        let second = await publish()
        let bearer = (login: keyof typeof users) => ({ authorization: `Bearer ${users[login].token}` })
        let remove = (id: string, headers: Record<string, string>) => call(`/api/tours/${id}`, { method: "DELETE", headers })
        let deletable = async (login: keyof typeof users) => {
            let management = await (await call("/api/manage", { headers: bearer(login) })).json() as {
                installations: { repositories: { tours: { canDelete: boolean }[] }[] }[]
            }
            return management.installations[0]!.repositories[0]!.tours.map(tour => tour.canDelete)
        }

        let listed = [await deletable("reader"), await deletable("author"), await deletable("owner")]
        let byReader = await remove(first.body.id, bearer("reader"))
        let fromElsewhere = await remove(first.body.id, { cookie: await signIn("author"), origin: "https://elsewhere.test" })
        let byAuthor = await remove(first.body.id, bearer("author"))
        let byOwner = await remove(second.body.id, bearer("owner"))

        expect(listed).toEqual([[false, false], [true, true], [true, true]])
        expect([byReader.status, fromElsewhere.status, byAuthor.status, byOwner.status]).toEqual([403, 403, 204, 204])
        expect(store.names()).toEqual([])
    }, 30000)

    test("stores each tour encrypted, and opens it with whichever of its commits GitHub still has", async () => {
        let { call, publish, store, clock, recipes } = await start()
        let { body } = await publish()
        let reader = { authorization: `Bearer ${users.reader.token}` }
        let read = async () => {
            let response = await call(`/api/tours/${body.id}`, { headers: reader })
            return [response.status, await response.json() as { tour?: Tour; error?: string }] as const
        }
        let stored = async (part: string) => (await store.get(`tours/${body.id}/${part}`))!.bytes
        let top = tour.stack.at(-1)!.head.sha
        let later = () => clock.now += 6 * 60 * 1000

        let text = new TextDecoder().decode(await stored("tour.json"))
        let image = await stored("screens/list.png")
        let meta = (await getJson<{ seals: { commit: string }[] }>(store, `tours/${body.id}/meta.json`))!
        let opened = await read()
        let screen = await call(`/api/tours/${body.id}/screens/list.png`, { headers: reader })
        recipes.unpushed = new Set([tour.base.sha])
        later()
        let byHead = await read()
        recipes.unpushed = new Set([tour.base.sha, top])
        later()
        let gone = await read()
        recipes.unpushed = undefined
        await putJson(store, `tours/${body.id}/meta.json`, { ...meta, seals: undefined })
        later()
        let unsealed = await read()

        // Neither the tour's title and code nor the screenshot's header are stored as they are.
        expect([text.includes(tour.title), text.includes("days * 4"), Buffer.from(image).includes(Buffer.from(screenshot.subarray(0, 16)))]).toEqual([
            false,
            false,
            false,
        ])
        expect(meta.seals.map(seal => seal.commit)).toEqual([tour.base.sha, top])
        expect([opened[0], opened[1].tour?.title]).toEqual([200, tour.title])
        expect(new Uint8Array(await screen.arrayBuffer())).toEqual(screenshot)
        expect([byHead[0], byHead[1].tour?.title]).toEqual([200, tour.title])
        expect(gone).toEqual([410, { error: "GitHub no longer has the commits this tour is locked to, so it can't be opened." }])
        expect(unsealed).toEqual([410, { error: "This tour was published before tours were encrypted. Publish it again." }])
    }, 30000)

    test("opens a tour only for a token that reaches one of its commits itself, though another has just opened it", async () => {
        let { call, publish } = await start(recipes => recipes.access.metadata = "read")
        let { body } = await publish()
        let open = (login: keyof typeof users, part = "") =>
            call(`/api/tours/${body.id}${part}`, { headers: { authorization: `Bearer ${users[login].token}` } })

        let cold = await open("metadata")
        let reader = await open("reader")
        let warm = await open("metadata")
        let screen = await open("metadata", "/screens/list.png")
        let status = await open("metadata", "/status")

        expect([cold.status, reader.status, warm.status, screen.status, status.status]).toEqual([410, 200, 410, 410, 410])
    }, 30000)

    test("opens no tour from a copy of its store without its tours key, though GitHub has the tour's commits", async () => {
        let first = await start()
        let { body } = await first.publish()
        let copy = await start(undefined, { store: first.store, toursKey: btoa(String.fromCharCode(...new Uint8Array(32).fill(3))) })
        let read = async (instance: typeof first) => {
            let response = await instance.call(`/api/tours/${body.id}`, { headers: { authorization: `Bearer ${users.reader.token}` } })
            return [response.status, (await response.json() as { error?: string }).error] as const
        }

        expect([await read(first), await read(copy)]).toEqual([[200, undefined], [
            410,
            "This tour was locked with a key this instance no longer has, so it can't be opened. Publish it again.",
        ]])
    }, 30000)

    test("accepts only tokens its own GitHub App issued, though another App's reaches the repository", async () => {
        let { call, publish, store } = await start()
        let { body } = await publish()
        let elsewhere = { authorization: `Bearer ${users.elsewhere.token}` }

        let published = await publish(tour, users.elsewhere.token)
        let read = await call(`/api/tours/${body.id}`, { headers: elsewhere })
        let listed = await call("/api/manage", { headers: elsewhere })
        let removed = await call(`/api/tours/${body.id}`, { method: "DELETE", headers: elsewhere })

        expect([published.status, read.status, listed.status, removed.status]).toEqual([401, 401, 401, 401])
        expect(await store.list("index/publishers/")).toEqual([`index/publishers/1/${body.id}`])
    }, 30000)

    test("keeps Git object IDs, from which tours' keys are derived, out of what it logs when GitHub fails", async () => {
        let { publish, github, events } = await start()
        github.failing.add("/repos/example/recipe-box/git/trees/")

        let failed = await publish()

        expect(failed.status).toBe(502)
        expect(events.find(([event]) => event == "github-unavailable")?.[1].reason).toMatch(
            /^GitHub answered 500 for \/repos\/example\/recipe-box\/git\/trees\/<object>$/,
        )
        expect(JSON.stringify(events)).not.toMatch(/[0-9a-f]{40}/)
    }, 30000)

    test("lets its repository's administrators delete a tour after the repository is renamed", async () => {
        let { call, publish, recipes } = await start(recipes => recipes.access.owner = "admin")
        let { body } = await publish()
        Object.assign(recipes, { name: "recipe-cards", formerNames: ["recipe-box"] })
        let owner = { authorization: `Bearer ${users.owner.token}` }

        let management = await (await call("/api/manage", { headers: owner })).json() as {
            installations: { repositories: { name: string; tours: { canDelete: boolean }[] }[] }[]
        }
        let removed = await call(`/api/tours/${body.id}`, { method: "DELETE", headers: owner })

        expect(management.installations[0]!.repositories.map(({ name, tours }) => [name, tours.map(tour => tour.canDelete)])).toEqual([["recipe-cards", [
            true,
        ]]])
        expect(removed.status).toBe(204)
    }, 30000)

    test("keeps what a later check finds wrong with a tour encrypted, and shows it to its readers", async () => {
        let edited = structuredClone(tour)
        edited.files["11:src/menu.ts"]!.patch = edited.files["11:src/menu.ts"]!.patch!.replace("+    return days * 4", "+    return days * 5")
        let top = tour.stack[2]!.head.sha
        let { call, publish, store, clock, recipes } = await start(recipes => recipes.unpushed = new Set([top]))
        let reader = { authorization: `Bearer ${users.reader.token}` }
        let { body } = await publish(edited)
        recipes.unpushed = undefined
        clock.now += 11 * 60 * 1000

        let checked = await (await call(`/api/tours/${body.id}/check`, { method: "POST", headers: reader })).json()
        let meta = new TextDecoder().decode((await store.get(`tours/${body.id}/meta.json`))!.bytes)
        let read = await (await call(`/api/tours/${body.id}`, { headers: reader })).json() as { standing: unknown }

        let problems = ["#11 src/menu.ts: its patch doesn't turn #11's base into its head"]
        expect(checked).toEqual({ state: "mismatch", problems })
        expect(read.standing).toEqual({ state: "mismatch", problems })
        expect(JSON.parse(meta).standing).toEqual({ state: "mismatch" })
        expect(meta.includes("src/menu.ts")).toBe(false)
    }, 30000)

    test("locks a tour of commits GitHub doesn't have yet to its default branch's latest commit, and refuses one with none", async () => {
        let tree = repository.git("rev-parse", "main^{tree}").trim()
        let trunk = repository.git("-c", "user.name=Test", "-c", "user.email=test@example.test", "commit-tree", tree, "-p", "main", "-m", "Trunk").trim()
        repository.git("update-ref", "refs/heads/trunk", trunk)
        let local = new Set([tour.base.sha, ...tour.stack.map(pr => pr.head.sha)])
        let pushed = await start(recipes => Object.assign(recipes, { unpushed: local, defaultBranch: "trunk" }))
        let unpushed = await start(recipes => Object.assign(recipes, { unpushed: new Set([...local, trunk]), defaultBranch: "trunk" }))

        let published = await pushed.publish()
        let meta = await getJson<{ seals: { commit: string }[] }>(pushed.store, `tours/${published.body.id}/meta.json`)
        let read = await pushed.call(`/api/tours/${published.body.id}`, { headers: { authorization: `Bearer ${users.reader.token}` } })
        let refused = await unpushed.publish()

        expect([published.status, (published.body.standing as { state: string }).state]).toEqual([201, "unchecked"])
        expect(meta!.seals.map(seal => seal.commit)).toEqual([trunk])
        expect(read.status).toBe(200)
        expect([refused.status, refused.body.error]).toEqual([
            422,
            "GitHub has no commit of example/recipe-box to lock this tour to yet. Push its base, then publish it again.",
        ])
        expect(unpushed.store.names()).toEqual([])
    }, 30000)

    test("refuses a tour whose pull request GitHub diffs from somewhere else, or whose trees GitHub lists only in part", async () => {
        let elsewhere = await start(recipes => recipes.pulls[11]!.base = repository.git("rev-parse", "pantry").trim())
        let refused = await elsewhere.publish()
        let truncated = await start(recipes => recipes.truncatedTrees = true)
        let unavailable = await truncated.publish()

        expect([refused.status, refused.body.problems]).toEqual([422, [
            expect.stringMatching(/^#11: on GitHub its diff starts at \w{7}, not at \w{7} as the tour's does$/),
        ]])
        expect(unavailable.status).toBe(502)
        expect([elsewhere.store.names(), truncated.store.names()]).toEqual([[], []])
    }, 30000)

    test("ends a session after eight hours, and a reader's access minutes after GitHub withdraws it", async () => {
        let { call, publish, signIn, clock, recipes, github } = await start()
        let { body } = await publish()
        let reader = await signIn("reader")
        let read = () => call(`/api/tours/${body.id}`, { headers: { cookie: reader } })

        let first = await read()
        recipes.access = { author: "write" }
        let remembered = await read()
        clock.now += 6 * 60 * 1000
        let withdrawn = await read()
        recipes.access = { author: "write", reader: "read" }
        github.failing.add("/repos/example/recipe-box")
        let unavailable = await read()
        github.failing.clear()
        clock.now += 8 * 60 * 60 * 1000
        let expired = await read()

        expect([first.status, remembered.status, withdrawn.status, unavailable.status, expired.status]).toEqual([200, 200, 404, 502, 401])
    }, 30000)

    test("counts a screenshot shared between two screens once toward the tour size", async () => {
        let shared = structuredClone(tour)
        shared.screens.push({ ...shared.screens[0]!, id: "again" })
        let tourBytes = JSON.stringify(shared).length + screenshot.length
        let { publish } = await start(() => {}, { limits: { tourBytes } })

        let result = await publish(shared)

        expect(result.status).toBe(201)
    }, 30000)

    test("caps the tours one person keeps, and the size of each", async () => {
        let counted = await start(() => {}, { limits: { toursPerPublisher: 1 } })
        let sized = await start(() => {}, { limits: { tourBytes: 2000 } })

        let first = await counted.publish()
        let second = await counted.publish()
        let big = await sized.publish()

        expect([first.status, second.status]).toEqual([201, 429])
        expect([big.status, big.body.problems]).toEqual([422, [expect.stringMatching(/^It's \d+ MB; tours here hold 0 MB at most\.$/)]])
    }, 30000)

    test("lets an administrator delete any tour they can read", async () => {
        let { call, publish, store } = await start(() => {}, { administrators: [users.reader.id] })
        let { body } = await publish()

        let removed = await call(`/api/tours/${body.id}`, { method: "DELETE", headers: { authorization: `Bearer ${users.reader.token}` } })

        expect(removed.status).toBe(204)
        expect(store.names()).toEqual([])
    }, 30000)

    test("publishes a tour of branches without pull requests, looks none up on GitHub, and keeps it 30 days", async () => {
        let { call, publish, signIn, store, clock, app, github } = await start()

        let published = await publish(branches)
        let reader = await signIn("reader")
        let context = await call(`/api/tours/${published.body.id}/context?file=${encodeURIComponent("recipes:src/menu.ts")}`, { headers: { cookie: reader } })
        let status = await call(`/api/tours/${published.body.id}/status`, { headers: { cookie: reader } })
        clock.now += 29 * day
        await call(`/api/tours/${published.body.id}`, { headers: { cookie: reader } })
        await app.sweep()
        let kept = store.names().length
        clock.now += 2 * day
        await app.sweep()

        expect([published.status, published.body.standing]).toEqual([201, { state: "checked" }])
        expect(context.status).toBe(200)
        expect(await status.json()).toEqual([])
        expect(github.requests.filter(request => request.includes("/pulls/"))).toEqual([])
        expect(kept).toBeGreaterThan(0)
        expect(store.names()).toEqual([])
    }, 30000)

    test("keeps a tour of a stack with some pull requests until they close, whatever its branches without one do", async () => {
        let { publish, notify, store, clock, app } = await start()
        let { body } = await publish(mixed)

        for (let pr of [12, 13])
            await notify("closed", pr)
        clock.now += 4 * day
        await app.sweep()

        expect(body.standing).toEqual({ state: "checked" })
        expect(store.names().some(name => name.startsWith(`tours/${body.id}/`))).toBe(false)
    }, 30000)

    test("follows a tour's repository by its ID, so another repository later given its name can't read it", async () => {
        let { call, publish, signIn, recipes } = await start()
        let { body } = await publish()
        recipes.id = 99

        let read = await call(`/api/tours/${body.id}`, { headers: { cookie: await signIn("reader") } })

        expect(read.status).toBe(404)
    }, 30000)

    test("lists the tours of each repository a person reaches through the App, and nothing of the others", async () => {
        let secret: FakeRepository = {
            id: 42,
            owner: "example",
            name: "secret-box",
            root: repository.root,
            private: true,
            installed: true,
            access: { author: "write" },
            pulls: {},
        }
        let { call, publish, signIn, notify, clock, github } = await start(() => {}, { appUrl: "https://github.com/apps/laneway-tours" }, [secret])
        let elsewhere = JSON.parse(JSON.stringify(branches).replaceAll("example/recipe-box", "example/secret-box")) as Tour
        let list = async (headers: Record<string, string>) => await (await call("/api/manage", { headers })).json() as Record<string, unknown>

        let signedOut = await call("/api/manage")
        let front = await call("/")
        let stacked = await publish()
        clock.now += 60 * 1000
        let ofBranches = await publish(branches)
        let hidden = await publish(elsewhere)
        await notify("closed", 11)
        let reader = await list({ cookie: await signIn("reader", "/") })
        let author = await list({ authorization: `Bearer ${users.author.token}` }) as {
            installations: { repositories: { name: string; canWrite: boolean; tours: unknown[] }[] }[]
        }
        let stranger = await list({ cookie: await signIn("stranger", "/") })

        expect(signedOut.status).toBe(401)
        expect([front.status, await front.text()]).toEqual([200, "<!DOCTYPE html><title>Tours</title>"])
        expect(hidden.status).toBe(201)
        expect(reader).toEqual({
            user: "reader",
            origin: instance,
            github: github.url,
            appUrl: "https://github.com/apps/laneway-tours",
            installations: [{
                account: "example",
                settingsUrl: expect.stringMatching(/\/organizations\/example\/settings\/installations\/\d+$/),
                repositories: [{
                    owner: "example",
                    name: "recipe-box",
                    url: "https://github.com/example/recipe-box",
                    canWrite: false,
                    tours: [{
                        id: ofBranches.body.id,
                        url: ofBranches.body.url,
                        title: branches.title,
                        stack: ["recipes", "pantry", "windows"].map(label => ({ label, closed: false })),
                        publisher: "author",
                        publishedAt: "2026-11-29T00:01:00.000Z",
                        keptUntil: "2026-12-29T00:01:00.000Z",
                        standing: "checked",
                        canDelete: false,
                    }, {
                        id: stacked.body.id,
                        url: stacked.body.url,
                        title: tour.title,
                        stack: [{ label: "#11", closed: true }, { label: "#12", closed: false }, { label: "#13", closed: false }],
                        publisher: "author",
                        publishedAt: "2026-11-29T00:00:00.000Z",
                        keptUntil: "2026-12-29T00:00:00.000Z",
                        standing: "checked",
                        canDelete: false,
                    }],
                }],
            }],
        })
        expect(author.installations.flatMap(installation => installation.repositories.map(({ name, canWrite, tours }) => [name, canWrite, tours.length])))
            .toEqual([["recipe-box", true, 2], ["secret-box", true, 1]])
        expect(stranger.installations).toEqual([])
    }, 30000)

    test("says when a listed tour will be deleted, as it's opened and its pull requests close", async () => {
        let { call, publish, notify, clock } = await start()
        let { body } = await publish()
        // Days apart, so the reader's token, as the tour tool would send it, rather than a session that ends sooner.
        let reader = { authorization: `Bearer ${users.reader.token}` }
        let listed = async () => {
            let management = await (await call("/api/manage", { headers: reader })).json() as {
                installations: { repositories: { tours: { openedAt?: string; keptUntil: string }[] }[] }[]
            }
            let { openedAt, keptUntil } = management.installations[0]!.repositories[0]!.tours[0]!
            return [openedAt, keptUntil]
        }

        let published = await listed()
        clock.now += 10 * day
        await call(`/api/tours/${body.id}`, { headers: reader })
        let opened = await listed()
        for (let pr of [11, 12, 13])
            await notify("closed", pr)
        let closed = await listed()

        expect(published).toEqual([undefined, "2026-12-29T00:00:00.000Z"])
        expect(opened).toEqual(["2026-12-09T00:00:00.000Z", "2027-01-08T00:00:00.000Z"])
        expect(closed).toEqual(["2026-12-09T00:00:00.000Z", "2026-12-12T00:00:00.000Z"])
    }, 30000)

    test("serves only the built page's files, cached for good, and nothing else on disk", async () => {
        let { call } = await start()

        let chunk = await call("/chunk-a1.js")
        let outside = await call("/../package.json")

        expect([chunk.status, chunk.headers.get("cache-control")]).toEqual([200, "public, max-age=31536000, immutable"])
        expect(outside.status).toBe(404)
    }, 30000)
})

function base64(bytes: Uint8Array) {
    return btoa(String.fromCharCode(...bytes))
}

function cookieOf(response: Response) {
    return response.headers.get("set-cookie")!.split(";")[0]!
}

async function signature(secret: string, body: string) {
    let key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
    let digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body)))
    return `sha256=${[...digest].map(byte => byte.toString(16).padStart(2, "0")).join("")}`
}
