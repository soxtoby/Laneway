import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { parseTour } from "../src/format"
import { png, recipeSource, removeDirectories, type StackRepository, stackRepository, temporaryDirectory } from "./fixtures"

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
    sourceDirectory = temporaryDirectory("source")
    writeFileSync(join(sourceDirectory, "list.png"), png(800, 465))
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
    test("build writes the tour and its screenshots beside the source", () => {
        let source = writeSource("recipes.json", recipeSource())

        let result = run("build", source)

        expect(result.stderr).toBe("")
        expect(result.code).toBe(0)
        let tour = parseTour(JSON.parse(readFileSync(join(sourceDirectory, "recipes.tour", "tour.json"), "utf8")))
        expect(tour.ok && tour.value.stack.map(pr => pr.number)).toEqual([11, 12, 13])
        expect(existsSync(join(sourceDirectory, "recipes.tour", "screens", "list.png"))).toBe(true)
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

    test("check reports a source's problems and fails, writing nothing", () => {
        let broken = recipeSource()
        broken.stops[0]!.nodes.push("ghost")
        let source = writeSource("broken.json", broken)

        let result = run("check", source, "--no-web")

        expect(result.code).toBe(1)
        expect(result.stderr).toContain("stop menus: unknown node ghost")
        expect(existsSync(join(sourceDirectory, "broken.tour"))).toBe(false)
    }, 60000)

    test("schema prints the source's JSON Schema", () => {
        let result = run("schema")

        expect(result.code).toBe(0)
        expect(JSON.parse(result.stdout).properties.format.const).toBe("laneway-tour-source")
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
