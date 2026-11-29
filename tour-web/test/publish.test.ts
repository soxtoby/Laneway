import { afterAll, beforeAll, expect, test } from "bun:test"
import { spawn } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { resolveTour } from "../../tour/src/resolve"
import { png, recipeSource, removeDirectories, type StackRepository, stackRepository, temporaryDirectory } from "../../tour/test/fixtures"
import { fakeGitHub } from "../scripts/fake-github"
import { createTourWeb } from "../src/server/app"
import { createSealer } from "../src/server/sessions"
import { memoryStore } from "../src/server/store"

// The tour command line tool, as the one file that ships, publishing to an instance and deleting what it published:
// it signs in with GitHub's device flow once, then keeps the token for that instance.

let bundle: string
let repository: StackRepository
let folder: string
let tokens: string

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
    let tour = resolveTour(recipeSource(), { repository: repository.root, sourceDirectory, web: "https://github.com/example/recipe-box" }).tour!
    folder = temporaryDirectory("tour")
    mkdirSync(join(folder, "screens"))
    writeFileSync(join(folder, "tour.json"), JSON.stringify(tour))
    writeFileSync(join(folder, "screens", "list.png"), png(800, 465))
    tokens = join(temporaryDirectory("tokens"), "tokens.json")
})

afterAll(removeDirectories)

function run(...args: string[]) {
    return new Promise<{ code: number | null; stdout: string; stderr: string }>(done => {
        let child = spawn("node", [bundle, ...args], { cwd: repository.root, env: { ...process.env, LANEWAY_TOUR_TOKENS: tokens } })
        let stdout = ""
        let stderr = ""
        child.stdout.on("data", chunk => stdout += chunk)
        child.stderr.on("data", chunk => stderr += chunk)
        child.on("close", code => done({ code, stdout, stderr }))
    })
}

test("publishes a tour, signing in to GitHub once, and deletes it again", async () => {
    let users = [{ id: 1, login: "author", token: "token-author" }]
    let github = fakeGitHub({
        clientId: "app-client",
        clientSecret: "app-secret",
        users,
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
    let server = Bun.serve({ port: 0, fetch: request => app.handle(request) })
    let instance = server.url.origin
    let app = createTourWeb({
        publicUrl: instance,
        githubUrl: "https://github.com",
        githubApiUrl: github.url,
        githubSignInUrl: github.url,
        clientId: "app-client",
        clientSecret: "app-secret",
        webhookSecret: "notices",
        sealer: await createSealer(btoa(String.fromCharCode(...new Uint8Array(32).fill(1)))),
        store,
        www: temporaryDirectory("www"),
    })
    try {
        let first = await run("publish", folder, "--to", instance)
        let second = await run("publish", folder, "--to", instance)
        // Once its token lapses, the tool renews it without signing in again.
        let kept = JSON.parse(readFileSync(tokens, "utf8"))
        kept[instance].expires = 0
        writeFileSync(tokens, JSON.stringify(kept))
        let renewed = await run("publish", folder, "--to", instance)
        let address = first.stdout.trim()
        let removed = await run("unpublish", address)

        expect([first.code, first.stderr]).toEqual([0, `To publish, sign in to GitHub: open ${github.url}/login/device and enter WDJB-MJHT\n`])
        expect(address).toMatch(/^http:\/\/localhost:\d+\/t\/[\w-]{22}$/)
        expect([second.code, second.stderr]).toEqual([0, ""])
        expect([renewed.code, renewed.stderr]).toEqual([0, ""])
        expect(github.requests.filter(request => request == "POST /login/device/code")).toHaveLength(1)
        expect(github.requests.filter(request => request.startsWith("grant "))).toEqual([
            "grant urn:ietf:params:oauth:grant-type:device_code",
            "grant refresh_token",
        ])
        expect([removed.code, removed.stdout.trim()]).toEqual([0, `Deleted ${address}`])
        expect(store.names().filter(name => name.includes(address.split("/").at(-1)!))).toEqual([])
        expect(existsSync(tokens) && Object.keys(JSON.parse(readFileSync(tokens, "utf8")))).toEqual([instance])
    } finally {
        server.stop(true)
        github.stop()
    }
}, 60000)

test("verifies a built tour against the repository it's of", async () => {
    let checked = await run("verify", folder)
    let edited = JSON.parse(readFileSync(join(folder, "tour.json"), "utf8"))
    edited.stack[0].stat.added++
    let other = temporaryDirectory("edited")
    writeFileSync(join(other, "tour.json"), JSON.stringify(edited))
    let mismatched = await run("verify", other)

    expect([checked.code, checked.stdout.trim()]).toEqual([0, `${folder}: matches its commits`])
    expect([mismatched.code, mismatched.stderr.trim()]).toEqual([1, `${other} has a problem:\n  #11: its counts aren't its files'`])
}, 60000)
