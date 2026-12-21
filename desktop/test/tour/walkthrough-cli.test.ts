import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { readWalkthrough, screenshotAreas } from "../../src/tour/walkthrough"
import { paintedPng, recipeDirectory, recipeSource, removeDirectories, temporaryDirectory } from "./fixtures"

// The walkthrough tool ships in the skill as one file that runs on Node alone, so it's tested as that file, under Node.
let bundle: string
let sourceDirectory: string

beforeAll(async () => {
    let directory = temporaryDirectory("walkthrough-bundle")
    let built = await Bun.build({
        entrypoints: [resolve(import.meta.dir, "../../src/tour/walkthrough-main.ts")],
        target: "node",
        format: "esm",
        outdir: directory,
        naming: "screenshot-walkthrough.mjs",
    })
    if (!built.success)
        throw new AggregateError(built.logs, "The walkthrough tool didn't build")
    bundle = join(directory, "screenshot-walkthrough.mjs")
})

beforeEach(() => {
    sourceDirectory = recipeDirectory()
})

afterAll(removeDirectories)

function run(...args: string[]) {
    let result = spawnSync("node", [bundle, ...args], { encoding: "utf8", cwd: sourceDirectory })
    return { code: result.status, stdout: result.stdout, stderr: result.stderr }
}

function writeSource(name: string, source: unknown) {
    let path = join(sourceDirectory, name)
    writeFileSync(path, JSON.stringify(source))
    return path
}

function shoppingScreen() {
    let { id, title, image, col, row, hotspots } = recipeSource().screens![0]!
    return { id, title, image, col, row, hotspots }
}

describe("screenshot-walkthrough", () => {
    test("walkthrough writes a file's screens as a description's Markdown beside their marked screenshots", () => {
        let screen = shoppingScreen()
        writeFileSync(join(sourceDirectory, "screens", "list.png"), paintedPng(800, 465))
        let path = writeSource("walkthrough.json", { screens: [screen] })

        let result = run("write", path)

        expect(result.stderr).toBe("")
        expect(result.code).toBe(0)
        let walkthrough = join(sourceDirectory, "walkthrough")
        expect(readdirSync(walkthrough).sort()).toEqual(["list.png", "walkthrough.md"])
        let [read] = readWalkthrough(readFileSync(join(walkthrough, "walkthrough.md"), "utf8"))
        let hotspot = screen.hotspots![0]!
        expect(read).toMatchObject({ number: "1", title: screen.title, image: "./list.png", hotspots: [{ letter: "A", label: hotspot.label }] })
        expect(screenshotAreas(readFileSync(join(walkthrough, "list.png")))).toEqual({ A: { x: hotspot.x, y: hotspot.y, w: hotspot.w, h: hotspot.h } })
        expect(readFileSync(join(sourceDirectory, "screens", "list.png"))).toEqual(Buffer.from(paintedPng(800, 465)))
    }, 60000)

    test("walkthrough writes a generated tour's screens from its tour.json", () => {
        writeFileSync(join(sourceDirectory, "screens", "list.png"), paintedPng(800, 465))
        let path = writeSource("tour.json", recipeSource())

        let result = run("write", path)

        expect(result.stderr).toBe("")
        expect(result.code).toBe(0)
        expect(readdirSync(join(sourceDirectory, "walkthrough")).sort()).toEqual(["list.png", "walkthrough.md"])
    }, 60000)

    test("walkthrough on a file with a problem reports it and writes nothing", () => {
        let path = writeSource("walkthrough.json", { screens: [{ ...shoppingScreen(), image: "screens/missing.png" }] })

        let result = run("write", path)

        expect(result.code).toBe(1)
        expect(result.stderr).toContain("screen list: its image couldn't be marked")
        expect(readdirSync(sourceDirectory).sort()).toEqual(["screens", "walkthrough.json"])
    }, 60000)

    test("walkthrough names a field it doesn't know", () => {
        let path = writeSource("walkthrough.json", { screens: [{ ...shoppingScreen(), hotspot: [] }] })

        let result = run("write", path)

        expect(result.code).toBe(1)
        expect(result.stderr).toContain("screens[0]")
        expect(result.stderr).toContain("hotspot")
    }, 60000)

    test("schema prints the fields a walkthrough is written from", () => {
        let result = run("schema")

        expect(result.code).toBe(0)
        let schema = JSON.parse(result.stdout)
        expect(schema.required).toEqual(["screens"])
        expect(Object.keys(schema.properties.screens.items.properties)).toEqual(["id", "title", "image", "col", "row", "entry", "hotspots"])
    }, 60000)

    test("imports nothing but Node's own modules", () => {
        let imported = [...readFileSync(bundle, "utf8").matchAll(/^import .* from "([^"]+)"/gm)].map(match => match[1])

        expect(imported.length > 0 && imported.every(name => name!.startsWith("node:"))).toBe(true)
    })

    test("carries no library, only Laneway's own code", () => {
        expect(readFileSync(bundle, "utf8")).not.toContain("node_modules")
    })

    test("on an unknown command, prints how to use it and fails", () => {
        let result = run("publish")

        expect(result.code).toBe(2)
        expect(result.stderr).toContain("Usage:")
    }, 60000)
})
