// Runs tour-web locally for development, with no Azure or GitHub App: against a stand-in for GitHub over a repository
// on disk, keeping its tours on disk.
//   bun run dev:tour-web [<repository>] [--tour <folder>]... [--owner <owner> --name <name>] [--port 47400]
//       [--sign-in-as <author|reader|stranger>] [--publish-as <author|reader|stranger>] [--fresh]
// Without a repository, it serves the recipe box the tour tests use, a stack of three pull requests, with a tour of it.
// A repository given is served as the GitHub repository its origin names, unless --owner and --name say otherwise, and
// the tour in each --tour folder is published to it, again whenever the tour has changed since.
// The repository counts as private, with the App installed: "author" can write to it, "reader" can read it, and
// "stranger" can't. Readers sign in as --sign-in-as (reader by default), and tours are published as --publish-as
// (author by default). Its pull requests are open at the heads its `refs/pr/<number>` refs name, if any. Its front page
// lists the repository's tours; the stranger sees how to set the instance up instead.
// Editing the pages rebuilds them, and open pages reload; editing the server restarts it, under `bun --watch`. The
// recipe box, the tours, and the keys they're sealed with stay in tmp/tour-web-dev, by port and repository, so a
// restart keeps you signed in and your tours where they were; --fresh starts over.
import { parseTour } from "@laneway/tour/format"
import { resolveTour } from "@laneway/tour/resolve"
import { execFileSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, watch, writeFileSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { recipeSource, stackRepository } from "../../tour/test/fixtures"
import { createTourWeb } from "../src/server/app"
import { createSealer } from "../src/server/sessions"
import { getJson } from "../src/server/store"
import { buildPage } from "./build"
import { fakeGitHub, type FakePullRequest } from "./fake-github"
import { folderStore } from "./folder-store"

let laneway = resolve(import.meta.dir, "../..")
let { positionals, values } = parseArgs({
    args: Bun.argv.slice(2),
    allowPositionals: true,
    options: {
        owner: { type: "string" },
        name: { type: "string" },
        port: { type: "string" },
        "sign-in-as": { type: "string" },
        "publish-as": { type: "string" },
        tour: { type: "string", multiple: true },
        fresh: { type: "boolean" },
    },
})
let [folder] = positionals
let repository = folder ? resolve(folder) : undefined
if (repository && !existsSync(join(repository, ".git"))) {
    console.error(`${repository} isn't a Git repository.`)
    console.error(
        "Usage: bun run dev:tour-web [<repository>] [--tour <folder>]... [--owner <owner> --name <name>] [--port <port>] [--sign-in-as <author|reader|stranger>] [--fresh]",
    )
    process.exit(2)
}
let port = Number(values.port ?? 47400)
let state = join(laneway, "tmp/tour-web-dev", repository ? `${port}-${basename(repository)}-${Bun.hash(repository).toString(36)}` : `${port}-sample`)

// `bun --watch` restarts the process it runs, so this one, unwatched, starts over once, if asked, then runs itself watched.
if (!process.env.TOUR_WEB_DEV_WATCHED) {
    if (values.fresh)
        rmSync(state, { recursive: true, force: true })
    let watched = Bun.spawn([process.execPath, "--watch", import.meta.path, ...Bun.argv.slice(2).filter(arg => arg != "--fresh")], {
        env: { ...process.env, TOUR_WEB_DEV_WATCHED: "1" },
        stdio: ["inherit", "inherit", "inherit"],
    })
    process.on("SIGINT", () => watched.kill())
    process.exit(await watched.exited)
}

mkdirSync(state, { recursive: true })
let served = repository ?? join(state, "recipe-box")
if (!existsSync(served))
    makeRecipeBox(served)
let git = (...args: string[]) => execFileSync("git", ["-C", served, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
let origin = (() => {
    try {
        return git("remote", "get-url", "origin").trim().match(/github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?$/)
    } catch {
        return undefined
    }
})()
let owner = values.owner ?? origin?.[1] ?? "example"
let name = values.name ?? origin?.[2] ?? "recipe-box"
let pulls: Record<number, FakePullRequest> = {}
for (let line of git("for-each-ref", "--format=%(refname:strip=2) %(objectname)", "refs/pr/").split("\n")) {
    let [number, head] = line.split(" ")
    if (number && head)
        pulls[Number(number)] = { state: "open", head }
}

let users = [{ id: 1, login: "author", token: "token-author" }, { id: 2, login: "reader", token: "token-reader" }, {
    id: 3,
    login: "stranger",
    token: "token-stranger",
}]
let signInAs = values["sign-in-as"] ?? "reader"
let publisher = users.find(user => user.login == (values["publish-as"] ?? "author"))!
let github = fakeGitHub({
    clientId: "dev-client",
    clientSecret: "dev-secret",
    users,
    repositories: [{ id: 41, owner, name, root: served, private: true, installed: true, access: { author: "write", reader: "read" }, pulls }],
    signInAs,
    deviceSignInAs: publisher.login,
    port: port + 1,
})

// The same keys every time, so a session and the tours stored outlast a restart.
let keysFile = join(state, "keys.json")
if (!existsSync(keysFile)) {
    let key = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64")
    writeFileSync(keysFile, JSON.stringify({ session: key(), tours: key() }))
}
let keys = JSON.parse(readFileSync(keysFile, "utf8")) as { session: string; tours: string }
// A session is sealed for whoever --sign-in-as names, so naming someone else signs you out.
let sealer = await createSealer(new Bun.CryptoHasher("sha256").update(`${keys.session} ${signInAs}`).digest("base64"))
let store = folderStore(join(state, "store"))
let publicUrl = `http://localhost:${port}`
let instance = (www: string) =>
    createTourWeb({
        publicUrl,
        githubUrl: "https://github.com",
        githubApiUrl: github.url,
        githubSignInUrl: github.url,
        appUrl: `${github.url}/apps/laneway-tours`,
        clientId: "dev-client",
        clientSecret: "dev-secret",
        webhookSecret: "dev-notices",
        sealer,
        toursKey: keys.tours,
        store,
        www,
        log: (event, fields) => console.log(event, JSON.stringify(fields)),
    })

// Each build of the pages gets its own folder and its own instance, which lists the built files once. The pages listen
// for the build that replaces theirs, and reload; a restart makes a new build, so they reload then too.
interface Page {
    build: string
    www: string
    web: ReturnType<typeof createTourWeb>
}
let builds = join(state, "www")
rmSync(builds, { recursive: true, force: true })
let page = await built().catch(error => {
    // Served unbuilt, the instance says the page isn't built, until fixing the pages builds them.
    reportBuild(error)
    let www = join(builds, "unbuilt")
    mkdirSync(www, { recursive: true })
    return { build: "unbuilt", www, web: instance(www) }
})
let reloads = new Set<(build: string) => void>()
let reloadScript = `{
    let build = new URL(document.currentScript.src).searchParams.get("build")
    new EventSource("/__dev/build").onmessage = event => {
        if (event.data != build)
            location.reload()
    }
}`

let server = Bun.serve({
    port,
    fetch(request, server) {
        let path = new URL(request.url).pathname
        if (path == "/__dev/reload.js")
            return new Response(reloadScript, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" } })
        if (path == "/__dev/build") {
            // An open page listens as long as it's open, which the server would otherwise end as idle.
            server.timeout(request, 0)
            return buildEvents(request)
        }
        if (page.build == "unbuilt" && request.method == "GET" && (path == "/" || path.startsWith("/t/"))) {
            return new Response(
                `<!DOCTYPE html><title>Not built</title><p>The pages didn't build: see the terminal. This reloads once they do.</p><script src="/__dev/reload.js?build=unbuilt"></script>`,
                { headers: { "content-type": "text/html; charset=utf-8" } },
            )
        }
        return page.web.handle(request)
    },
})

let rebuilding: ReturnType<typeof setTimeout> | undefined
let building = Promise.resolve()
for (let source of ["tour-web/src/client", "tour/src", "diff-view/src", "ui/src", "markdown-diff/src", "shared/src"]) {
    watch(join(laneway, source), { recursive: true }, () => {
        clearTimeout(rebuilding)
        rebuilding = setTimeout(() => building = building.then(rebuild), 100)
    })
}

let published = await keepPublished()
console.log(`tour-web at ${server.url}, signing readers in as ${signInAs}, with GitHub stood in for at ${github.url}, holding ${owner}/${name}`)
for (let { title, id } of published)
    console.log(`  ${title}: ${publicUrl}/t/${id}`)
console.log(`Editing the pages reloads them, and editing the server restarts it. Kept in ${state}; --fresh starts over.`)

async function built(): Promise<Page> {
    let build = crypto.randomUUID().slice(0, 8)
    let www = await buildPage(join(builds, build), true)
    for (let name of ["index.html", "manage.html"]) {
        let file = join(www, name)
        let html = readFileSync(file, "utf8")
        if (!html.includes("</head>"))
            throw new Error(`The built ${name} has no </head> to add the reload script to.`)
        writeFileSync(file, html.replace("</head>", `<script src="/__dev/reload.js?build=${build}"></script></head>`))
    }
    return { build, www, web: instance(www) }
}

async function rebuild() {
    let started = performance.now()
    try {
        let previous = page
        page = await built()
        rmSync(previous.www, { recursive: true, force: true })
        for (let reload of reloads)
            reload(page.build)
        console.log(`Rebuilt the pages in ${Math.round(performance.now() - started)}ms`)
    } catch (error) {
        reportBuild(error)
    }
}

function reportBuild(error: unknown) {
    for (let reason of error instanceof AggregateError ? error.errors : [error])
        console.error(reason)
    console.error("The pages didn't build. Fixing them builds them again.")
}

function buildEvents(request: Request) {
    let encoder = new TextEncoder()
    let send: (build: string) => void = () => {}
    let stop = () => {
        reloads.delete(send)
    }
    request.signal.addEventListener("abort", stop)
    return new Response(
        new ReadableStream<Uint8Array>({
            start(controller) {
                send = build => {
                    try {
                        controller.enqueue(encoder.encode(`retry: 500\ndata: ${build}\n\n`))
                    } catch {
                        stop()
                    }
                }
                send(page.build)
                reloads.add(send)
            },
            cancel: stop,
        }),
        { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } },
    )
}

/** The recipe box, made once, with its pull requests open at its branches. */
function makeRecipeBox(root: string) {
    let making = `${root}.making`
    rmSync(making, { recursive: true, force: true })
    let made = stackRepository(making)
    for (let [number, head] of [["11", "recipes"], ["12", "pantry"], ["13", "windows"]])
        made.git("update-ref", `refs/pr/${number}`, `refs/heads/${head}`)
    renameSync(making, root)
}

/**
 * Publishes, as the tour tool would, the recipe box's tour, or each --tour folder's, unless it's already here as it is
 * now, then lists every tour of the repository here.
 */
async function keepPublished() {
    let file = join(state, "published.json")
    let kept: Record<string, { id: string; digest: string }> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}
    let wanted = [
        ...repository ? [] : [{ key: "the recipe box's tour", body: recipeBoxTour }],
        ...(values.tour ?? []).map(folder => ({ key: resolve(folder), body: () => folderTour(resolve(folder)) })),
    ]
    for (let { key, body } of wanted) {
        try {
            let sent = body()
            let digest = new Bun.CryptoHasher("sha256").update(sent).digest("hex")
            let previous = kept[key]
            let there = previous && await store.get(`tours/${previous.id}/meta.json`)
            if (there && previous.digest == digest)
                continue
            if (there)
                await call("DELETE", `/api/tours/${previous.id}`)
            let response = await call("POST", "/api/tours", sent)
            let answer = await response.json() as { url?: string; error?: string; problems?: string[] }
            if (!answer.url)
                throw new Error([answer.error ?? `The instance answered ${response.status}.`, ...answer.problems ?? []].join("\n  "))
            kept[key] = { id: answer.url.split("/").at(-1)!, digest }
        } catch (error) {
            console.error(`Couldn't publish ${key}: ${error instanceof Error ? error.message : error}`)
        }
    }
    writeFileSync(file, JSON.stringify(kept, undefined, 2))
    let ids = (await store.list("index/repositories/41/")).map(name => name.split("/").at(-1)!)
    let metas = await Promise.all(ids.map(id => getJson<{ id: string; title: string }>(store, `tours/${id}/meta.json`)))
    return metas.filter(meta => meta != undefined)
}

function call(method: string, path: string, body?: string) {
    return page.web.handle(
        new Request(new URL(path, publicUrl), { method, body, headers: { authorization: `Bearer ${publisher.token}`, "content-type": "application/json" } }),
    )
}

function recipeBoxTour() {
    let source = join(state, "recipe-box-source")
    mkdirSync(source, { recursive: true })
    copyFileSync(join(laneway, "assets/brand/preview.png"), join(source, "list.png"))
    let resolved = resolveTour(recipeSource(), { repository: served, sourceDirectory: source, web: `https://github.com/${owner}/${name}` })
    if (!resolved.tour)
        throw new Error(resolved.problems.join("\n  "))
    let screens = Object.fromEntries(resolved.screenshots.map(shot => [shot.to, readFileSync(shot.from).toString("base64")]))
    return JSON.stringify({ tour: resolved.tour, screens })
}

function folderTour(folder: string) {
    let tour = parseTour(JSON.parse(readFileSync(join(folder, "tour.json"), "utf8")))
    if (!tour.ok)
        throw new Error(`It isn't a tour:\n  ${tour.problems.join("\n  ")}`)
    let screens = Object.fromEntries(tour.value.screens.map(screen => [screen.image, readFileSync(join(folder, screen.image)).toString("base64")]))
    return JSON.stringify({ tour: tour.value, screens })
}
