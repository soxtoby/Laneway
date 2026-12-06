import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from "bun:test"
import { spawn } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import type { Tour } from "../../tour/src/format"
import { type Publishing, publishTour, signIn } from "../../tour/src/publish"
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
    // The tool run here, rather than as the file that ships, keeps its sign-ins there too, never in the user's own.
    process.env.LANEWAY_TOUR_TOKENS = tokens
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
        `${instance.url} signs in at ${instance.github.url}, not https://github.com. If that's your GitHub, add --github ${instance.github.url}.\n`,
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

test("sign-in to another instance where no one can answer keeps the default, until publish --make-default changes it", async () => {
    let first = await startInstance()
    let other = await startInstance()
    await run("sign-in", first.url, "--github", first.github.url)

    let signedIn = await run("sign-in", other.url, "--github", other.github.url)
    let toFirst = await run("publish", folder)
    let made = await run("publish", folder, "--to", other.url, "--make-default")
    let toOther = await run("publish", folder)

    expect([signedIn.code, signedIn.stdout]).toEqual([
        0,
        `Signed in to ${other.url}. Tours still publish to ${first.url}: name ${other.url} with --to, or sign in with --make-default to publish there from now on\n`,
    ])
    expect([toFirst, made, toOther].map(result => [result.code, result.stdout.split("/t/")[0]])).toEqual([[0, first.url], [0, other.url], [0, other.url]])
}, 60000)

test("sign-in to the first instance in a terminal asks whether to make it the default, suggesting yes", async () => {
    let instance = await startInstance()
    let sut = terminal(false)

    let result = await signIn(instance.url, { githubUrl: instance.github.url }, sut.publishing)

    expect(sut.asked).toEqual([[`Publish tours to ${instance.url} from now on?`, true]])
    expect(result).toBe(
        `Signed in to ${instance.url}. You have no default instance: name ${instance.url} with --to, or sign in with --make-default to publish there from now on`,
    )
}, 60000)

test("sign-in to another instance in a terminal asks whether to make it the default, suggesting no, and does only when told yes", async () => {
    let first = await startInstance()
    let declined = await startInstance()
    let accepted = await startInstance()
    await run("sign-in", first.url, "--github", first.github.url)
    let sut = terminal(false, true)

    let kept = await signIn(declined.url, { githubUrl: declined.github.url }, sut.publishing)
    let made = await signIn(accepted.url, { githubUrl: accepted.github.url }, sut.publishing)

    expect(sut.asked).toEqual([[`Publish tours to ${declined.url} from now on, instead of ${first.url}?`, false], [
        `Publish tours to ${accepted.url} from now on, instead of ${first.url}?`,
        false,
    ]])
    expect([kept, made]).toEqual([
        `Signed in to ${declined.url}. Tours still publish to ${first.url}: name ${declined.url} with --to, or sign in with --make-default to publish there from now on`,
        `Signed in: tours publish to ${accepted.url} from now on`,
    ])
}, 60000)

test("publish to an instance not signed in to, in a terminal, signs in before sending it anything more, then publishes there", async () => {
    let first = await startInstance()
    let other = await startInstance()
    await run("sign-in", first.url, "--github", first.github.url)
    let sut = terminal(false)

    let result = await publishTour(folder, other.url, sut.publishing, { githubUrl: other.github.url })

    expect(result.url.startsWith(`${other.url}/t/`)).toBe(true)
    expect(other.requests).toEqual(["GET /api/config", "POST /api/tours"])
    expect(other.github.requests.filter(request => request.startsWith("grant "))).toEqual(["grant urn:ietf:params:oauth:grant-type:device_code"])
    expect(sut.asked).toEqual([[`Publish tours to ${other.url} from now on, instead of ${first.url}?`, false]])
    expect(sut.said.at(-1)).toBe(
        `Signed in to ${other.url}. Tours still publish to ${first.url}: name ${other.url} with --to, or sign in with --make-default to publish there from now on`,
    )
}, 60000)

test("publish with a lapsed sign-in, in a terminal, signs in again at the same GitHub, without asking about the default", async () => {
    let first = await startInstance()
    let other = await startInstance()
    await run("sign-in", first.url, "--github", first.github.url)
    await run("sign-in", other.url, "--github", other.github.url)
    let kept = JSON.parse(readFileSync(tokens, "utf8"))
    kept.instances[other.url] = { ...kept.instances[other.url], expires: 0, refreshExpires: 0 }
    writeFileSync(tokens, JSON.stringify(kept))
    let sut = terminal()

    let result = await publishTour(folder, other.url, sut.publishing)

    expect(result.url.startsWith(`${other.url}/t/`)).toBe(true)
    expect(sut.said).toEqual([`To publish tours to ${other.url}, sign in to GitHub: open ${other.github.url}/login/device and enter WDJB-MJHT`])
    expect(sut.asked).toEqual([])
    expect(JSON.parse(readFileSync(tokens, "utf8")).default).toBe(first.url)
}, 60000)

test("publish without --to and no default instance says how to sign in and choose one", async () => {
    let result = await run("publish", folder)

    expect([result.code, result.stderr]).toEqual([
        1,
        `You have no default instance to publish to. Run this yourself, in a terminal, with its address: node "${bundle}" sign-in <instance> --make-default\n`,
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

/** The tool as run in a terminal, where someone gives each answer in turn, and what it said and asked there. */
function terminal(...answers: boolean[]) {
    let said: string[] = []
    let asked: [question: string, suggested: boolean][] = []
    let publishing: Publishing = {
        say: line => said.push(line),
        command: "laneway-tour",
        async ask(question, suggested) {
            asked.push([question, suggested])
            return answers.shift() ?? false
        },
    }
    return { publishing, said, asked }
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
