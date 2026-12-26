import { expect, test } from "bun:test"
import electron from "electron"
import { spawn } from "node:child_process"
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve, sep } from "node:path"

test("React audio diffs load and play both versions under the production CSP, in the room held for them", async () => {
    let directory = await mkdtemp(join(tmpdir(), "laneway-react-audio-diff-"))
    try {
        await buildPage(directory)
        let { code, errors } = await runElectron(directory)
        let result = JSON.parse(await readFile(join(directory, "result.json"), "utf8").catch(() => JSON.stringify({ errors })))

        expect(code, errors).toBe(0)
        expect(result.messages.filter((message: string) => /content security policy|refused/i.test(message))).toEqual([])
        expect(result.error).toBeUndefined()
        expect(result.players).toEqual([{ label: "Old audio", controls: true, duration: 1, played: true }, {
            label: "New audio",
            controls: true,
            duration: 2,
            played: true,
        }])
        expect(result.captions).toEqual(["Old · 7.9 KB", "New · 15.7 KB"])
        expect(result.height.reading).toBeGreaterThan(50)
        expect(result.height.loaded).toBe(result.height.reading)
        expect(result.playingOnceRemoved).toBe(false)
        expect(result.undecodable).toEqual(["Could not play this file."])
    } finally {
        if (!resolve(directory).startsWith(resolve(tmpdir()) + sep))
            throw new Error("Invalid test path")
        await rm(directory, { recursive: true, force: true })
    }
}, 45_000)

// The React page with its CSP, loading the fixture and the stylesheet its imports bundle into.
async function buildPage(directory: string) {
    let build = await Bun.build({ entrypoints: [join(import.meta.dir, "fixtures/react-audio-diff.tsx")], outdir: directory, target: "browser" })
    expect(build.success, build.logs.join("\n")).toBe(true)

    let styles = (await readdir(directory)).filter(file => file.endsWith(".css")).map(file => `<link rel="stylesheet" href="./${file}" />`).join("")
    let html = (await readFile(join(import.meta.dir, "../src/renderer/index.html"), "utf8"))
        .replace('<script type="module" src="./app/main.tsx"></script>', `${styles}<script type="module" src="./react-audio-diff.js"></script>`)
    await writeFile(join(directory, "index.html"), html)
}

async function runElectron(directory: string) {
    let env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    let errors = ""
    let code = await new Promise<number | null>((done, reject) => {
        let child = spawn(electron as unknown as string, [join(import.meta.dir, "fixtures/audio-diff-electron.cjs"), directory], {
            env,
            windowsHide: true,
            stdio: ["ignore", "ignore", "pipe"],
            timeout: 30_000,
        })
        child.stderr.on("data", chunk => errors += chunk)
        child.on("error", reject)
        child.on("close", done)
    })
    return { code, errors }
}
