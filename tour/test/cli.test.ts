import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { parseTour } from "../src/format"
import { readWalk, screenshotAreas } from "../src/walk"
import { paintedPng, png, recipeDirectory, recipeSource, removeDirectories, type StackRepository, stackRepository, temporaryDirectory } from "./fixtures"

// The command line tool ships as one file that runs on Node with Git alone, so it's tested as that file, under Node.
let bundle: string
let repository: StackRepository
let sourceDirectory: string

beforeAll(async () => {
    let directory = temporaryDirectory("bundle")
    let built = await Bun.build({
        entrypoints: [resolve(import.meta.dir, "../src/main.ts")],
        target: "node",
        format: "esm",
        outdir: directory,
        naming: "laneway-tour.mjs",
    })
    if (!built.success)
        throw new AggregateError(built.logs, "The tour tool didn't build")
    bundle = join(directory, "laneway-tour.mjs")
    repository = stackRepository()
})

beforeEach(() => {
    sourceDirectory = recipeDirectory()
})

afterAll(removeDirectories)

function run(...args: string[]) {
    let result = spawnSync("node", [bundle, ...args], { encoding: "utf8", cwd: repository.root })
    return { code: result.status, stdout: result.stdout, stderr: result.stderr }
}

function writeSource(name: string, source: unknown) {
    let path = join(sourceDirectory, name)
    writeFileSync(path, JSON.stringify(source))
    return path
}

describe("laneway-tour", () => {
    test("build updates one editable tour in place and shares its screenshots", () => {
        let source = recipeSource()
        source.screens![0]!.id = "shopping"
        source.screens!.push({ ...source.screens![0]!, id: "again" })
        source.overview.walkStart = "shopping"
        source.stops[1]!.screens = ["shopping"]
        let path = writeSource("tour.json", source)
        writeFileSync(join(sourceDirectory, "screens", "keep.png"), "mine")

        let result = run("build", path)

        expect(result.stderr).toBe("")
        expect(result.code).toBe(0)
        expect(result.stdout.trim()).toEndWith("1 screenshot")
        let built = JSON.parse(readFileSync(path, "utf8"))
        let { resolved, ...authored } = built
        expect(authored).toEqual(source)
        expect(resolved.files["11:src/menu.ts"].patch).toContain("+    return days * 4")
        expect(JSON.stringify(resolved)).not.toContain(source.overview.goal)
        let tour = parseTour(built)
        expect(tour.ok && tour.value.stack.map(pr => pr.number)).toEqual([11, 12, 13])
        expect(tour.ok && tour.value.screens[0]!.image).toBe("screens/list.png")
        expect(readdirSync(sourceDirectory).sort()).toEqual(["screens", "tour.json"])
        expect(readdirSync(join(sourceDirectory, "screens")).sort()).toEqual(["keep.png", "list.png"])
        expect(readFileSync(join(sourceDirectory, "screens", "keep.png"), "utf8")).toBe("mine")

        built.nodes[0].focus = ["all"]
        expect(parseTour(built)).toMatchObject({ ok: false, problems: [expect.stringContaining("build")] })
        built.resolved = { incomplete: true }
        writeSource("tour.json", built)
        expect(run("build", path).code).toBe(0)
        let rebuilt = JSON.parse(readFileSync(path, "utf8"))
        expect(rebuilt.resolved.nodes[0].focus.lines.length).toBeGreaterThan(resolved.nodes[0].focus.lines.length)
        expect(run("verify", sourceDirectory).code).toBe(0)
    }, 60000)

    test.skipIf(process.platform == "win32")("build through a symlink updates the target and preserves the link", () => {
        let target = join(temporaryDirectory("target"), "original.json")
        writeFileSync(target, JSON.stringify(recipeSource()), { mode: 0o600 })
        let path = join(sourceDirectory, "tour.json")
        symlinkSync(target, path)

        let result = run("build", path)

        expect(result.code).toBe(0)
        expect(lstatSync(path).isSymbolicLink()).toBe(true)
        expect(lstatSync(target).mode & 0o777).toBe(0o600)
        expect(parseTour(JSON.parse(readFileSync(target, "utf8"))).ok).toBe(true)
    }, 60000)

    test("build on a legacy source still writes a separate readable snapshot", () => {
        let source = recipeSource()
        source.screens![0]!.image = "original.png"
        writeFileSync(join(sourceDirectory, "original.png"), png(800, 465))
        let path = writeSource("recipes.json", { ...source, format: "laneway-tour-source", version: 1 })

        let result = run("build", path)

        expect(result.code).toBe(0)
        let snapshot = JSON.parse(readFileSync(join(sourceDirectory, "recipes.tour", "tour.json"), "utf8"))
        expect(snapshot.version).toBe(1)
        expect(parseTour(snapshot).ok).toBe(true)
        expect(readFileSync(join(sourceDirectory, "recipes.tour", "screens", "list.png"))).toEqual(Buffer.from(png(800, 465)))
    }, 60000)

    test("build into a folder that holds something else fails, leaving it alone", () => {
        let source = writeSource("elsewhere.json", recipeSource())
        let out = temporaryDirectory("out")
        mkdirSync(join(out, "screens"))
        writeFileSync(join(out, "screens", "keep.png"), "mine")

        let result = run("build", source, "--out", out)

        expect(result.code).toBe(1)
        expect(result.stderr).toContain("holds something other than a tour")
        expect(readFileSync(join(out, "screens", "keep.png"), "utf8")).toBe("mine")
    }, 60000)

    test("build with --out exports a snapshot and leaves the editable tour alone", () => {
        let source = recipeSource()
        let path = writeSource("tour.json", source)
        let out = temporaryDirectory("out")

        let result = run("build", path, "--out", out)

        expect(result.code).toBe(0)
        expect(JSON.parse(readFileSync(join(out, "tour.json"), "utf8")).version).toBe(1)
        expect(readFileSync(path, "utf8")).toBe(JSON.stringify(source))
        expect(run("build", path, "--out", sourceDirectory).code).toBe(1)
        expect(readFileSync(path, "utf8")).toBe(JSON.stringify(source))
    }, 60000)

    test("re-export keeps only the new spelling of a renamed screenshot and preserves unrelated images", () => {
        let source = recipeSource()
        source.screens!.push({ ...source.screens![0]!, id: "dropped", image: "screens/dropped.png" })
        writeFileSync(join(sourceDirectory, "screens", "dropped.png"), png(800, 465))
        let path = writeSource("tour.json", source)
        let out = temporaryDirectory("out")
        expect(run("build", path, "--out", out).code).toBe(0)
        expect(readdirSync(join(out, "screens"))).toContain("dropped.png")
        source.screens!.pop()
        writeFileSync(join(out, "screens", "keep.png"), "mine")
        renameSync(join(sourceDirectory, "screens", "list.png"), join(sourceDirectory, "screens", "LIST.png"))
        source.screens![0]!.image = "screens/LIST.png"
        writeSource("tour.json", source)

        let result = run("build", path, "--out", out)

        expect(result.code).toBe(0)
        expect(readdirSync(join(out, "screens")).sort()).toEqual(["LIST.png", "keep.png"])
    }, 60000)

    test.each(["source", "export"])("re-export refuses shared screenshots when the %s folder is linked", linked => {
        let source = recipeSource()
        let path = writeSource("tour.json", source)
        let out = temporaryDirectory("out")
        expect(run("build", path, "--out", out).code).toBe(0)
        let snapshot = readFileSync(join(out, "tour.json"), "utf8")
        let [link, target] = linked == "source" ? [sourceDirectory, out] : [out, sourceDirectory]
        renameSync(join(link, "screens"), join(link, "previous"))
        symlinkSync(join(target, "screens"), join(link, "screens"), process.platform == "win32" ? "junction" : "dir")
        delete source.screens
        delete source.overview.walkStart
        source.overview.noScreens = "Nothing to show."
        delete source.stops[1]!.screens
        writeSource("tour.json", source)

        let result = run("build", path, "--out", out)

        expect(result.code).toBe(1)
        expect(result.stderr).toContain("separate export folder")
        expect(readFileSync(join(out, "tour.json"), "utf8")).toBe(snapshot)
        expect(readFileSync(join(sourceDirectory, "screens", "list.png"))).toEqual(Buffer.from(png(800, 465)))
    }, 60000)

    test("check identifies a zero-width screenshot", () => {
        writeFileSync(join(sourceDirectory, "screens", "list.png"), png(0, 465))
        let path = writeSource("tour.json", recipeSource())

        let result = run("check", path)

        expect(result.code).toBe(1)
        expect(result.stderr).toContain("screens/list.png has zero width or height")
    }, 60000)

    test("build reports an invalid repository URL before resolving the tour", () => {
        let path = writeSource("tour.json", recipeSource())

        let result = run("build", path, "--web", "http://example.com/repo")

        expect(result.code).toBe(1)
        expect(result.stderr).toContain("--web needs an HTTPS repository URL")
    })

    test("check and build leave the file intact on a bad edit", () => {
        let broken = recipeSource()
        broken.stops[0]!.nodes.push("ghost")
        let source = writeSource("broken.json", broken)

        for (let command of ["check", "build"]) {
            let result = run(command, source, "--no-web")

            expect(result.code).toBe(1)
            expect(result.stderr).toContain("stop menus: unknown node ghost")
            expect(readFileSync(source, "utf8")).toBe(JSON.stringify(broken))
        }
    }, 60000)

    test("walk writes a tour's screens as a description's Markdown beside their marked screenshots", () => {
        let source = recipeSource()
        writeFileSync(join(sourceDirectory, "screens", "list.png"), paintedPng(800, 465))
        let path = writeSource("tour.json", source)

        let result = run("walk", path)

        expect(result.stderr).toBe("")
        expect(result.code).toBe(0)
        let walk = join(sourceDirectory, "walk")
        expect(readdirSync(walk).sort()).toEqual(["list.png", "walk.md"])
        let [screen] = readWalk(readFileSync(join(walk, "walk.md"), "utf8"))
        let hotspot = source.screens![0]!.hotspots![0]!
        expect(screen).toMatchObject({ number: "1", title: source.screens![0]!.title, image: "./list.png", hotspots: [{ letter: "A", label: hotspot.label }] })
        expect(screenshotAreas(readFileSync(join(walk, "list.png")))).toEqual({ A: { x: hotspot.x, y: hotspot.y, w: hotspot.w, h: hotspot.h } })
        expect(readFileSync(join(sourceDirectory, "screens", "list.png"))).toEqual(Buffer.from(paintedPng(800, 465)))
    }, 60000)

    test("walk on a file with a problem reports it and writes nothing", () => {
        let path = writeSource("walk.json", { screens: [{ ...recipeSource().screens![0]!, image: "screens/missing.png" }] })

        let result = run("walk", path)

        expect(result.code).toBe(1)
        expect(result.stderr).toContain("screen list: its image couldn't be marked")
        expect(readdirSync(sourceDirectory).sort()).toEqual(["screens", "walk.json"])
    }, 60000)

    test("schema prints the source's JSON Schema", () => {
        let result = run("schema")

        expect(result.code).toBe(0)
        expect(JSON.parse(result.stdout).properties).toMatchObject({ format: { const: "laneway-tour" }, version: { const: 2 } })
        expect(JSON.parse(run("schema", "tour").stdout).required).toContain("resolved")
        expect(JSON.parse(run("schema", "walk").stdout).required).toEqual(["screens"])
    }, 60000)

    test("imports nothing but Node's own modules", () => {
        let imported = [...readFileSync(bundle, "utf8").matchAll(/^import .* from "([^"]+)"/gm)].map(match => match[1])

        expect(imported.length > 0 && imported.every(name => name!.startsWith("node:"))).toBe(true)
    })

    test("on an unknown command, prints how to use it and fails", () => {
        let result = run("publish")

        expect(result.code).toBe(2)
        expect(result.stderr).toContain("Usage:")
    }, 60000)
})
