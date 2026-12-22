import { expect, test } from "bun:test"
import electron from "electron"
import { spawn } from "node:child_process"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve, sep } from "node:path"

test("a request to GitHub that must not be followed is answered with where it's sent, and nothing is asked there", async () => {
    let directory = await mkdtemp(join(tmpdir(), "laneway-github-fetch-"))
    try {
        let build = await Bun.build({
            entrypoints: [join(import.meta.dir, "../src/main/github-fetch.ts")],
            outdir: directory,
            target: "node",
            format: "cjs",
            external: ["electron"],
        })
        expect(build.success, build.logs.join("\n")).toBe(true)

        let env = { ...process.env }
        delete env.ELECTRON_RUN_AS_NODE
        let errors = ""
        let code = await new Promise<number | null>((done, reject) => {
            let child = spawn(electron as unknown as string, [join(import.meta.dir, "fixtures/github-fetch-electron.cjs"), directory], {
                env,
                windowsHide: true,
                stdio: ["ignore", "ignore", "pipe"],
                timeout: 30_000,
            })
            child.stderr.on("data", chunk => errors += chunk)
            child.on("error", reject)
            child.on("close", done)
        })
        let result = JSON.parse(await readFile(join(directory, "result.json"), "utf8").catch(() => JSON.stringify({ error: errors })))

        expect(result.error).toBeUndefined()
        expect(code, errors).toBe(0)
        // The address is whole, wherever it leads, and one on the same site is too.
        expect(result.attached).toEqual({ status: 302, location: `http://localhost:${result.storage}/stored.png?signature=a%20b` })
        expect(result.moved).toEqual({ status: 301, location: `http://127.0.0.1:${result.github}/attached` })
        expect(result.missing).toEqual({ status: 404, location: null })
        expect(result.slow).toBe("TimeoutError")
        // Only the site asked heard the token: nothing went on to the storage.
        expect(result.askedUnfollowed).toEqual(
            ["/attached", "/moved", "/missing", "/slow"].map(path => ({ site: "github", path, authorization: "Bearer secret-token" })),
        )
        expect(result.followed).toEqual({ status: 404, text: "Not Found" })
    } finally {
        if (!resolve(directory).startsWith(resolve(tmpdir()) + sep))
            throw new Error("Invalid test path")
        await rm(directory, { recursive: true, force: true })
    }
}, 60_000)
