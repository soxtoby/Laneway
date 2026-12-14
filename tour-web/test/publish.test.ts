import { afterAll, afterEach, beforeAll, beforeEach, expect, spyOn, test } from "bun:test"
import { spawn } from "node:child_process"
import { readFileSync, renameSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { parseTour, type TourDocument } from "../../tour/src/format"
import { type Publishing, publishSnapshot, publishTour, signIn } from "../../tour/src/publish"
import { resolveTour } from "../../tour/src/resolve"
import { png, recipeDirectory, recipeSource, removeDirectories, type StackRepository, stackRepository, temporaryDirectory } from "../../tour/test/fixtures"
import { fakeGitHub } from "../scripts/fake-github"
import { createTourWeb } from "../src/server/app"
import { createSealer } from "../src/server/sessions"
import { memoryStore } from "../src/server/store"

// The tour command line tool, as the one file that ships, signing in to an instance, then publishing there and deleting
// what it published. It sends a tour or a token only to an instance its author signed in to, by entering GitHub's code.

let bundle: string
let repository: StackRepository
let tour: TourDocument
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
    let sourceDirectory = recipeDirectory()
    tour = resolveTour(recipeSource(), { repository: repository.root, sourceDirectory, web: "https://github.com/example/recipe-box" }).document!
})

beforeEach(() => {
    folder = recipeDirectory()
    writeFileSync(join(folder, "tour.json"), JSON.stringify(tour))
    tokens = join(temporaryDirectory("tokens"), "tokens.json")
    // The tool run here, rather than as the file that ships, keeps its sign-ins there too, never in the user's own.
    process.env.LANEWAY_TOUR_TOKENS = tokens
})

afterEach(() => {
    for (let instance of instances.splice(0))
        instance.stop()
})

afterAll(removeDirectories)

test(
    "publish to an instance not signed in to, where no one can answer, gives GitHub's code and ends, and publishes when run again once it's entered",
    async () => {
        let instance = await startInstance()
        instance.github.holdCodes()
        let publish = () => run("publish", folder, "--to", instance.url, "--github", instance.github.url)
        let enter = `To publish tours to ${instance.url}, sign in to GitHub: open ${instance.github.url}/login/device and enter WDJB-MJHT`

        let begun = await publish()
        let waiting = await publish()
        await enterCode(instance.github.url)
        let published = await publish()

        expect([begun.code, begun.stdout, begun.stderr]).toEqual([1, "", `${enter}, then run this again.\n`])
        expect([waiting.code, waiting.stdout, waiting.stderr]).toEqual([1, "", `GitHub is still waiting for the code. ${enter}, then run this again.\n`])
        expect([published.code, published.stdout.split("/t/")[0], published.stderr]).toEqual([
            0,
            instance.url,
            `Signed in to ${instance.url}. Tours still publish to https://tour.laneway.dev: name ${instance.url} with --to, adding --make-default to publish there from now on\n`,
        ])
        expect(instance.requests).toEqual(["GET /api/config", "GET /api/config", "GET /api/config", "POST /api/tours"])
        expect(instance.github.requests.filter(request => request == "POST /login/device/code")).toHaveLength(1)
    },
    60000,
)

test("publish with a lapsed sign-in, where no one can answer, gives a code at the GitHub it signed in at, and publishes once it's entered", async () => {
    let instance = await startInstance()
    await run("sign-in", instance.url, "--github", instance.github.url)
    lapse(instance.url)
    instance.github.holdCodes()

    let begun = await run("publish", folder, "--to", instance.url)
    await enterCode(instance.github.url)
    let published = await run("publish", folder, "--to", instance.url)

    expect([begun.code, begun.stderr]).toEqual([
        1,
        `To publish tours to ${instance.url}, sign in to GitHub: open ${instance.github.url}/login/device and enter WDJB-MJHT, then run this again.\n`,
    ])
    expect([published.code, published.stdout.split("/t/")[0], published.stderr]).toEqual([0, instance.url, ""])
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
        `Signed in to ${instance.url}. Tours still publish to https://tour.laneway.dev: name ${instance.url} with --to, adding --make-default to publish there from now on\n`,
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

test("sign-in where no one can answer leaves the default be, which --make-default changes", async () => {
    let first = await startInstance()
    let other = await startInstance()
    await run("sign-in", first.url, "--github", first.github.url, "--make-default")

    let signedIn = await run("sign-in", other.url, "--github", other.github.url)
    let toFirst = await run("publish", folder)
    let made = await run("publish", folder, "--to", other.url, "--make-default")
    let toOther = await run("publish", folder)

    expect([signedIn.code, signedIn.stdout]).toEqual([
        0,
        `Signed in to ${other.url}. Tours still publish to ${first.url}: name ${other.url} with --to, adding --make-default to publish there from now on\n`,
    ])
    expect([toFirst, made, toOther].map(result => [result.code, result.stdout.split("/t/")[0]])).toEqual([[0, first.url], [0, other.url], [0, other.url]])
}, 60000)

test("sign-in in a terminal, before choosing a default, asks whether to publish there instead of Laneway's own instance, suggesting yes", async () => {
    let instance = await startInstance()
    let sut = terminal(false)

    let result = await signIn(instance.url, { githubUrl: instance.github.url }, sut.publishing)

    expect(sut.asked).toEqual([[`Publish tours to ${instance.url} from now on, instead of https://tour.laneway.dev?`, true]])
    expect(result).toBe(
        `Signed in to ${instance.url}. Tours still publish to https://tour.laneway.dev: name ${instance.url} with --to, adding --make-default to publish there from now on`,
    )
}, 60000)

test("sign-in to another instance in a terminal asks whether to make it the default, suggesting no, and does only when told yes", async () => {
    let first = await startInstance()
    let declined = await startInstance()
    let accepted = await startInstance()
    await run("sign-in", first.url, "--github", first.github.url, "--make-default")
    let sut = terminal(false, true)

    let kept = await signIn(declined.url, { githubUrl: declined.github.url }, sut.publishing)
    let made = await signIn(accepted.url, { githubUrl: accepted.github.url }, sut.publishing)

    expect(sut.asked).toEqual([[`Publish tours to ${declined.url} from now on, instead of ${first.url}?`, false], [
        `Publish tours to ${accepted.url} from now on, instead of ${first.url}?`,
        false,
    ]])
    expect([kept, made]).toEqual([
        `Signed in to ${declined.url}. Tours still publish to ${first.url}: name ${declined.url} with --to, adding --make-default to publish there from now on`,
        `Signed in: tours publish to ${accepted.url} from now on`,
    ])
}, 60000)

test("publish to an instance not signed in to, in a terminal, signs in before sending it anything more, then publishes there", async () => {
    let first = await startInstance()
    let other = await startInstance()
    await run("sign-in", first.url, "--github", first.github.url, "--make-default")
    let sut = terminal(false)

    let result = await publishTour(folder, other.url, sut.publishing, { githubUrl: other.github.url })

    expect(result.url.startsWith(`${other.url}/t/`)).toBe(true)
    expect(other.requests).toEqual(["GET /api/config", "POST /api/tours"])
    expect(other.github.requests.filter(request => request.startsWith("grant "))).toEqual(["grant urn:ietf:params:oauth:grant-type:device_code"])
    expect(sut.asked).toEqual([[`Publish tours to ${other.url} from now on, instead of ${first.url}?`, false]])
    expect(sut.said.at(-1)).toBe(
        `Signed in to ${other.url}. Tours still publish to ${first.url}: name ${other.url} with --to, adding --make-default to publish there from now on`,
    )
}, 60000)

test("publish to an instance not signed in to, in a terminal, waits for GitHub's code to be entered", async () => {
    let instance = await startInstance()
    instance.github.holdCodes()
    let sut = terminal(false)

    let publishing = publishTour(folder, instance.url, sut.publishing, { githubUrl: instance.github.url })
    await until(() => instance.github.requests.includes("grant urn:ietf:params:oauth:grant-type:device_code"))
    await enterCode(instance.github.url)
    let result = await publishing

    expect(result.url.startsWith(`${instance.url}/t/`)).toBe(true)
    expect(instance.github.requests.filter(request => request.startsWith("grant "))).toHaveLength(2)
}, 60000)

test("publish with a lapsed sign-in, in a terminal, signs in again at the same GitHub, without asking about the default", async () => {
    let first = await startInstance()
    let other = await startInstance()
    await run("sign-in", first.url, "--github", first.github.url, "--make-default")
    await run("sign-in", other.url, "--github", other.github.url)
    lapse(other.url)
    let sut = terminal()

    let result = await publishTour(folder, other.url, sut.publishing)

    expect(result.url.startsWith(`${other.url}/t/`)).toBe(true)
    expect(sut.said).toEqual([`To publish tours to ${other.url}, sign in to GitHub: open ${other.github.url}/login/device and enter WDJB-MJHT`])
    expect(sut.asked).toEqual([])
    expect(JSON.parse(readFileSync(tokens, "utf8")).default).toBe(first.url)
}, 60000)

test("a generated tour publishes from memory after the author enters the device code", async () => {
    let instance = await startInstance()
    instance.github.holdCodes()
    let parsed = parseTour(tour)
    if (!parsed.ok)
        throw new Error(parsed.problems.join("\n"))
    let snapshot = parsed.value
    let images = new Map(snapshot.screens.map(screen => [screen.image, readFileSync(join(folder, screen.image))]))
    let publish = () => publishSnapshot(snapshot, images, instance.url, { say() {} }, { githubUrl: instance.github.url })
    await expect(publish()).rejects.toMatchObject({ code: "WDJB-MJHT", page: instance.github.url + "/login/device" })
    expect(instance.requests).toEqual(["GET /api/config"])
    await enterCode(instance.github.url)
    let result = await publish()
    expect(result.url.startsWith(instance.url + "/t/")).toBe(true)
    expect(result.standing).toBe("checked")
    expect(instance.requests.filter(request => request == "POST /api/tours")).toHaveLength(1)
}, 30000)

test("publish names missing or resized screenshots before signing in", async () => {
    let instance = await startInstance()
    let path = join(folder, "screens", "list.png")
    let publish = () => run("publish", folder, "--to", instance.url)
    renameSync(path, join(folder, "screens", "moved.png"))

    let missing = await publish()
    writeFileSync(path, png(100, 100))
    let resized = await publish()

    expect(missing.stderr).toContain("screens/list.png is missing")
    expect(resized.stderr).toContain("screens/list.png has changed")
    expect(resized.stderr).toContain("Rebuild")
}, 30000)

test("publish without --to, before choosing a default, signs in to Laneway's own instance before sending it anything", async () => {
    // Laneway's own instance is real, so it's never reached from here.
    let fetching = spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 503 }))
    try {
        let publishing = publishTour(folder, undefined, terminal().publishing)

        await expect(publishing).rejects.toThrow("https://tour.laneway.dev/api/config answered 503")
        expect(fetching.mock.calls.map(([input]) => String(input))).toEqual(["https://tour.laneway.dev/api/config"])
    } finally {
        fetching.mockRestore()
    }
})

test("verifies a built tour against the repository it's of", async () => {
    let edited = structuredClone(tour)
    edited.resolved.stack[0]!.stat.added++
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
        async ask(question, suggested) {
            asked.push([question, suggested])
            return answers.shift() ?? false
        },
    }
    return { publishing, said, asked }
}

/** Enters GitHub's code at the stand-in's page for it, as an author would at GitHub's. */
async function enterCode(github: string) {
    await fetch(`${github}/login/device`, { method: "POST", body: new URLSearchParams({ code: "WDJB-MJHT" }) })
}

async function until(condition: () => boolean) {
    while (!condition())
        await Bun.sleep(10)
}

/** Lets an instance's sign-in lapse, past renewing. */
function lapse(instance: string) {
    let kept = JSON.parse(readFileSync(tokens, "utf8"))
    kept.instances[instance] = { ...kept.instances[instance], expires: 0, refreshExpires: 0 }
    writeFileSync(tokens, JSON.stringify(kept))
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
