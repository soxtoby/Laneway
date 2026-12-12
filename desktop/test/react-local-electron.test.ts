import { expect, test } from "bun:test"
import electron from "electron"
import { spawn } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve, sep } from "node:path"

test("the built React renderer commits, manages branches, and composes through production IPC, restoring drafts across restart", async () => {
    let directory = await mkdtemp(join(tmpdir(), "laneway-react-local-electron-"))
    let root = resolve(import.meta.dir, "../..")
    try {
        await mkdir(join(directory, "repository"))
        git("init", "-q", "-b", "main")
        git("config", "user.name", "Desktop Test")
        git("config", "user.email", "test@example.invalid")
        git("config", "commit.gpgsign", "false")
        await writeFile(join(directory, "repository", "file.txt"), "desktop commit\n")
        await writeFile(
            join(directory, "workspace.json"),
            JSON.stringify({
                version: 1,
                activeRepositoryId: "fixture",
                repositories: [{
                    id: "fixture",
                    path: join(directory, "repository"),
                    name: "repository",
                    anchors: [],
                    open: true,
                    columns: [],
                    layoutInitialized: false,
                }],
            }),
        )

        // The test script builds desktop/out once; parallel test files must not rebuild it.
        for (let phase of ["draft", "commit", "branches", "stage", ...process.env.LANEWAY_PERF ? ["operations"] : [], "compose", "compare"]) {
            if (phase == "compare")
                git("tag", "-a", "before-compose", "-m", "before compose", "HEAD~1")
            if (phase == "stage")
                await writeFile(join(directory, "repository", "file.txt"), "stage in desktop\n")
            if (phase == "compose")
                await writeFile(join(directory, "repository", "file.txt"), "composed desktop change\n")
            let env: NodeJS.ProcessEnv = {
                ...process.env,
                LANEWAY_ENGINE_PATH: join(root, "cli/bin/lane.exe"),
                LANEWAY_SETTINGS_PATH: join(directory, "settings.json"),
                LANEWAY_WORKSPACE_PATH: join(directory, "workspace.json"),
            }
            delete env.ELECTRON_RUN_AS_NODE
            let errors = ""
            let exitCode = await new Promise<number | null>((done, reject) => {
                let child = spawn(electron as unknown as string, [
                    join(import.meta.dir, "fixtures/react-local-electron.cjs"),
                    directory,
                    join(root, "desktop/out/main/index.js"),
                    phase,
                ], {
                    env,
                    windowsHide: true,
                    stdio: ["ignore", "ignore", "pipe"],
                    timeout: 75_000,
                })
                child.stderr.on("data", chunk => errors += String(chunk))
                child.on("error", reject)
                child.on("close", done)
            })
            let result = await readFile(join(directory, `${phase}.json`), "utf8").catch(() => errors)
            expect(exitCode, result).toBe(0)
            if (phase == "branches" || phase == "operations") {
                let timings = JSON.parse(result)
                expect(Object.keys(timings)).toEqual(phase == "branches" ? ["Create branch", "Checkout"] : ["Commit", "Undo commit", "Amend", "Stash"])
                for (let { readyMs } of Object.values(timings) as { readyMs: number }[])
                    expect(readyMs).toBeGreaterThan(0)
                if (process.env.LANEWAY_PERF)
                    console.table(timings)
                if (phase == "operations") {
                    expect(git("log", "-1", "--format=%s")).toBe(`Persistent desktop commit ${"x".repeat(80)}`)
                    expect(git("stash", "list")).toBe("")
                    expect(await readFile(join(directory, "repository", "file.txt"), "utf8")).toBe("stage in desktop\n")
                }
                continue
            }
            if (phase == "stage") {
                let timings = JSON.parse(result)
                expect(Object.keys(timings)).toEqual(["Stage all", "Undo last operation", "Redo operation", "Unstage all"])
                for (let { feedbackMs, readyMs } of Object.values(timings) as { feedbackMs: number; readyMs: number }[])
                    expect(feedbackMs).toBeLessThan(readyMs)
                expect(git("diff", "--cached", "--name-only")).toBe("")
                if (process.env.LANEWAY_PERF)
                    console.table(timings)
                continue
            }
            expect(JSON.parse(result)).toEqual(
                {
                    draft: { draft: true },
                    commit: { committed: true },
                    compose: { composed: true },
                    compare: { compared: true },
                }[phase],
            )
        }
        expect(git("log", "-2", "--format=%s")).toBe(`Composed in desktop\nPersistent desktop commit ${"x".repeat(80)}`)
        expect(git("show", "HEAD:file.txt")).toBe("composed desktop change")
        expect(git("status", "--porcelain")).toBe("")
        expect(git("branch", "--show-current")).toBe("main")
        expect(git("branch", "--list", "alias", "renamed")).toBe("")
    } finally {
        if (!resolve(directory).startsWith(resolve(tmpdir()) + sep))
            throw new Error("Invalid fixture path")
        await rm(directory, { recursive: true, force: true })
    }
    function git(...args: string[]) {
        let result = Bun.spawnSync(["git", ...args], { cwd: join(directory, "repository"), stdout: "pipe", stderr: "pipe" })
        if (result.exitCode)
            throw new Error(result.stderr.toString())
        return result.stdout.toString().trim()
    }
}, 180_000)
