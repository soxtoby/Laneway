import { expect, test } from "bun:test"
import electron from "electron"
import { spawn } from "node:child_process"
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve, sep } from "node:path"

test("a row under a diff's line grows with what it shows, and the lines keep their places as the drawn lines move past it", async () => {
    let directory = await mkdtemp(join(tmpdir(), "laneway-react-diff-notes-"))
    try {
        let build = await Bun.build({ entrypoints: [join(import.meta.dir, "fixtures/react-diff-notes.tsx")], outdir: directory, target: "browser" })
        expect(build.success, build.logs.join("\n")).toBe(true)

        // The React page with its CSP, loading the fixture and the stylesheet its imports bundle into.
        let styles = (await readdir(directory)).filter(name => name.endsWith(".css")).map(name => `<link rel="stylesheet" href="./${name}" />`).join("")
        let html = (await readFile(join(import.meta.dir, "../src/renderer/index.html"), "utf8"))
            .replace('<script type="module" src="./app/main.tsx"></script>', `${styles}<script type="module" src="./react-diff-notes.js"></script>`)
        await writeFile(join(directory, "index.html"), html)

        let env = { ...process.env }
        delete env.ELECTRON_RUN_AS_NODE
        let errors = ""
        let code = await new Promise<number | null>((done, reject) => {
            let child = spawn(electron as unknown as string, [join(import.meta.dir, "fixtures/diff-notes-electron.cjs"), directory], {
                env,
                windowsHide: true,
                stdio: ["ignore", "ignore", "pipe"],
                timeout: 30_000,
            })
            child.stderr.on("data", chunk => errors += chunk)
            child.on("error", reject)
            child.on("close", done)
        })
        let result = JSON.parse(await readFile(join(directory, "result.json"), "utf8").catch(() => errors))

        expect(code, errors).toBe(0)
        expect(result.error, result.text).toBeUndefined()
        expect(result.errors).toEqual([])

        // Unified, line 60 sits under 59 lines and the note on line 40, and line 200 under 199 lines, the line 100
        // replaced, and both notes. The note's row grows by what the note does, and the diff with it.
        let { unified, into, split, sideways, panes } = result
        expect(unified.folded.tops).toEqual([59 * 24 + 24])
        expect(unified.grown).toEqual({ tops: [59 * 24 + 300], height: unified.folded.height + 276 })
        // Drawn from past the note, the lines are where they were with it drawn.
        expect(unified.past).toEqual({ tops: [200 * 24 + 324], height: unified.grown.height })
        expect(unified.back).toEqual(unified.grown)
        expect(unified.shrunk).toEqual(unified.folded)
        // A note that grew out of sight doesn't push the lines in view as the view scrolls up into it.
        expect(into.steps).toBeGreaterThan(40)
        expect(into.jumps).toEqual([])

        // Where lines scroll sideways, the note is as wide as the view shows, not as the longest line.
        expect(sideways.scrolled).toBe(300)
        expect(sideways.still.width).toBeLessThan(sideways.view)
        expect(sideways.still.width).toBeGreaterThan(sideways.view - 100)
        expect(sideways.after).toEqual(sideways.still)

        // Side by side, the pane without the note leaves it room, so both panes draw a line level.
        expect(split.folded.tops).toEqual([59 * 24 + 24, 59 * 24 + 24])
        expect(split.grown).toEqual({ tops: [59 * 24 + 300, 59 * 24 + 300], height: split.folded.height + 276 })
        expect(split.past).toEqual({ tops: [199 * 24 + 324, 199 * 24 + 324], height: split.grown.height })
        expect(split.back).toEqual(split.grown)
        // The pane that left the note room gives it up when the note shrinks.
        expect(split.shrunk).toEqual(split.folded)
        expect(new Set(panes).size).toBe(1)
    } finally {
        if (!resolve(directory).startsWith(resolve(tmpdir()) + sep))
            throw new Error("Invalid test path")
        await rm(directory, { recursive: true, force: true })
    }
}, 60_000)
