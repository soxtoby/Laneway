import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test"
import { spawn } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import type { Tour } from "../../tour/src/format"
import { resolveTour } from "../../tour/src/resolve"
import { png, recipeSource, removeDirectories, type StackRepository, stackRepository, temporaryDirectory } from "../../tour/test/fixtures"
import { fakeGitHub } from "../scripts/fake-github"
import { createTourWeb } from "../src/server/app"
import { createSealer } from "../src/server/sessions"
import { memoryStore } from "../src/server/store"

// The tour command line tool, as the one file that ships, signing in to an instance by hand, then publishing there and
// deleting what it published. It sends a tour or a token only to an instance its author signed in to.

let bundle: string
let repository: StackRepository
let tour: Tour
let folder: string
let tokens: string
let instances: Instance[] = []

beforeAll(async () => {
    let directory = temporaryDirectory("bundle")
    let built = await Bun.build({
        entrypoints: [resolve(import.meta.dir, "../../tour/src/main.ts")],
        target: "node",
        format: "esm",
        outdir: directory,
        naming: "laneway-tour.mjs",
    })
    if (!built.success)
        throw new AggregateError(built.logs, "The tour tool didn't build")
    bundle = join(directory, "laneway-tour.mjs")
    repository = stackRepository()
    let sourceDirectory = temporaryDirectory("source")
    writeFileSync(join(sourceDirectory, "list.png"), png(800, 465))
    tour = resolveTour(recipeSource(), { repository: repository.root, sourceDirectory, web: "https://github.com/example/recipe-box" }).tour!
})

beforeEach(() => {
    folder = temporaryDirectory("tour")
    mkdirSync(join(folder, "screens"))
    writeFileSync(join(folder, "tour.json"), JSON.stringify(tour))
    writeFileSync(join(folder, "screens", "list.png"), png(800, 465))
    tokens = join(temporaryDirectory("tokens"), "tokens.json")
})

afterEach(() => {
    for (let instance of instances.splice(0))
        instance.stop()
})

afterAll(removeDirectories)

test("publish to an instance not signed in to sends nothing and says how to sign in", async () => {
    let instance = await startInstance()

    let result = await run("publish", folder, "--to", instance.url)

    expect([result.code, result.stderr]).toEqual([
        1,
        `You haven't signed in to ${instance.url}. To publish tours there, run this yourself, in a terminal: node "${bundle}" sign-in ${instance.url}\n`,
    ])
    expect(instance.requests).toEqual([])
    expect(instance.github.requests).toEqual([])
}, 60000)

test("sign-in to an instance that signs in somewhere other than GitHub refuses, unless told where", async () => {
    let instance = await startInstance()

    let result = await run("sign-in", instance.url)

    expect([result.code, result.stderr]).toEqual([
        1,
        `${instance.url} signs in at ${instance.github.url}, not https://github.com. If that's your GitHub, sign in with --github ${instance.github.url}.\n`,
    ])
    expect(instance.github.requests).toEqual([])
}, 60000)

test("publish to an instance signed in to by hand renews its token, records each address, and unpublish deletes one", async () => {
    let instance = await startInstance()

    let signedIn = await run("sign-in", instance.url, "--github", instance.github.url)
    let first = await run("publish", folder, "--to", `${instance.url}/`)
    let kept = JSON.parse(readFileSync(tokens, "utf8"))
    kept.instances[instance.url].expires = 0
    writeFileSync(tokens, JSON.stringify(kept))
    let renewed = await run("publish", folder, "--to", instance.url)
    let address = first.stdout.trim()
    let removed = await run("unpublish", address)

    expect([signedIn.code, signedIn.stdout, signedIn.stderr]).toEqual([
        0,
        `Signed in: tours publish to ${instance.url} from now on\n`,
        `To publish tours to ${instance.url}, sign in to GitHub: open ${instance.github.url}/login/device and enter WDJB-MJHT\n`,
    ])
    expect([first.code, first.stderr, renewed.code, renewed.stderr]).toEqual([0, "", 0, ""])
    expect(address).toMatch(/^http:\/\/localhost:\d+\/t\/[\w-]{22}$/)
    expect(instance.github.requests.filter(request => request.startsWith("grant "))).toEqual([
        "grant urn:ietf:params:oauth:grant-type:device_code",
        "grant refresh_token",
    ])
    expect(JSON.parse(readFileSync(join(folder, "published.json"), "utf8")).map((entry: { url: string }) => entry.url)).toEqual([
        address,
        renewed.stdout.trim(),
    ])
    expect([removed.code, removed.stdout.trim()]).toEqual([0, `Deleted ${address}`])
    expect(instance.store.names().filter(name => name.includes(address.split("/").at(-1)!))).toEqual([])
}, 60000)

test("publish without --to publishes to the instance signed in to last", async () => {
    let first = await startInstance()
    let last = await startInstance()
    await run("sign-in", first.url, "--github", first.github.url)
    await run("sign-in", last.url, "--github", last.github.url)

    let result = await run("publish", folder)

    expect([result.code, result.stderr]).toEqual([0, ""])
    expect(result.stdout.startsWith(`${last.url}/t/`)).toBe(true)
    expect(first.requests.filter(request => request.startsWith("POST"))).toEqual([])
}, 60000)

test("publish without --to before any sign-in says how to sign in", async () => {
    let result = await run("publish", folder)

    expect([result.code, result.stderr]).toEqual([
        1,
        `You haven't signed in to an instance to publish to. Run this yourself, in a terminal, with its address: node "${bundle}" sign-in <instance>\n`,
    ])
}, 60000)

test("verifies a built tour against the repository it's of", async () => {
    let edited = structuredClone(tour)
    edited.stack[0]!.stat.added++
    let other = temporaryDirectory("edited")
    writeFileSync(join(other, "tour.json"), JSON.stringify(edited))

    let checked = await run("verify", folder, "--repo", repository.root)
    let mismatched = await run("verify", other, "--repo", repository.root)

    expect([checked.code, checked.stdout.trim()]).toEqual([0, `${folder}: matches its commits`])
    expect([mismatched.code, mismatched.stderr.trim()]).toEqual([1, `${other} has a problem:\n  #11: its counts aren't its files'`])
}, 60000)

interface Instance {
    url: string
    github: ReturnType<typeof fakeGitHub>
    store: ReturnType<typeof memoryStore>
    /** Each request the instance was sent, as its method and path. */
    requests: string[]
    stop(): void
}

/** A tour-web instance over a stand-in GitHub that holds the recipe box, which "author" can write to. */
async function startInstance(): Promise<Instance> {
    let github = fakeGitHub({
        clientId: "app-client",
        clientSecret: "app-secret",
        users: [{ id: 1, login: "author", token: "token-author" }],
        repositories: [{
            id: 41,
            owner: "example",
            name: "recipe-box",
            root: repository.root,
            private: true,
            installed: true,
            access: { author: "write" },
            pulls: {},
        }],
        signInAs: "author",
    })
    let store = memoryStore()
    let requests: string[] = []
    let server = Bun.serve({
        port: 0,
        fetch: request => {
            requests.push(`${request.method} ${new URL(request.url).pathname}`)
            return app.handle(request)
        },
    })
    let url = server.url.origin
    let app = createTourWeb({
        publicUrl: url,
        githubUrl: "https://github.com",
        githubApiUrl: github.url,
        githubSignInUrl: github.url,
        clientId: "app-client",
        clientSecret: "app-secret",
        webhookSecret: "notices",
        sealer: await createSealer(btoa(String.fromCharCode(...new Uint8Array(32).fill(1)))),
        toursKey: btoa(String.fromCharCode(...new Uint8Array(32).fill(2))),
        store,
        www: temporaryDirectory("www"),
    })
    let instance = {
        url,
        github,
        store,
        requests,
        stop() {
            server.stop(true)
            github.stop()
        },
    }
    instances.push(instance)
    return instance
}

function run(...args: string[]) {
    return new Promise<{ code: number | null; stdout: string; stderr: string }>(done => {
        let child = spawn("node", [bundle, ...args], { cwd: temporaryDirectory("cwd"), env: { ...process.env, LANEWAY_TOUR_TOKENS: tokens } })
        let stdout = ""
        let stderr = ""
        child.stdout.on("data", chunk => stdout += chunk)
        child.stderr.on("data", chunk => stderr += chunk)
        child.on("close", code => done({ code, stdout, stderr }))
    })
}
