import { expect, test } from "bun:test"
import electron from "electron"
import { spawn } from "node:child_process"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve, sep } from "node:path"

test(
    "rendered Markdown in the diff column selects with the pointer, within its file, and side by side within the side it starts on, and opens a folded section on a click",
    async () => {
        let directory = await mkdtemp(join(tmpdir(), "laneway-react-markdown-selection-"))
        let root = resolve(import.meta.dir, "../..")
        try {
            await mkdir(join(directory, "repository"))
            git("init", "-q", "-b", "main")
            git("config", "user.name", "Desktop Test")
            git("config", "user.email", "test@example.invalid")
            git("config", "commit.gpgsign", "false")
            let guide = (middle: string) => `# Guide\n\nFirst kept paragraph.\n\n${middle} middle paragraph.\n\nLast kept paragraph.\n`
            await writeFile(join(directory, "repository", "guide.md"), guide("Old"))
            await writeFile(join(directory, "repository", "notes.md"), "Notes paragraph, first draft.\n\n~~~mermaid\nflowchart LR\nA-->Old\n~~~\n")
            git("add", ".")
            git("commit", "-q", "-m", "Add the guide")
            await writeFile(join(directory, "repository", "guide.md"), guide("New"))
            await writeFile(
                join(directory, "repository", "notes.md"),
                [
                    "Notes paragraph, second draft.",
                    "<details><summary>Folded notes</summary>Shown once opened.</details>",
                    "~~~mermaid\nflowchart LR\nA-->|new|B-->C\nlinkStyle 0 stroke:#25a048,stroke-width:4px\n~~~",
                    "~~~diff\n--- a/app.ts\n+++ b/app.ts\n@@ -1 +1 @@\n-const a = 1\n+const a = 2\n~~~",
                    "~~~diff python\n-print(False)\n+print(True)\n~~~",
                ].join("\n\n"),
            )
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
                    join(import.meta.dir, "fixtures/react-markdown-selection-electron.cjs"),
                    directory,
                    join(root, "desktop/out/main/index.js"),
                ], {
                    env,
                    windowsHide: true,
                    stdio: ["ignore", "ignore", "pipe"],
                    timeout: 60_000,
                })
                child.stderr.on("data", chunk => errors += String(chunk))
                child.on("error", reject)
                child.on("close", done)
            })
            let result = await readFile(join(directory, "result.json"), "utf8").catch(() => errors || "Electron exited before writing its result.")
            expect(exitCode, result).toBe(0)

            // Each drag runs from guide.md's first kept paragraph to its last, or on into notes.md, below it; the old side
            // has the old middle paragraph, and the new side the new one.
            let { unified, intoNextFile, old, newAfterOld, oldIntoNew, section } = JSON.parse(result) as Record<string, string> & {
                section: { startsFolded: boolean; opensOnClick: boolean }
            }
            expect(unified).toContain("First kept paragraph")
            expect(unified).toContain("Last kept paragraph")
            expect(intoNextFile).toContain("Last kept paragraph")
            expect(intoNextFile).not.toContain("Notes paragraph")
            expect(sides(old)).toEqual({ firsts: 1, old: true, new: false, last: true })
            expect(sides(newAfterOld)).toEqual({ firsts: 1, old: false, new: true, last: true })
            expect(sides(oldIntoNew)).toEqual({ firsts: 1, old: true, new: false, last: true })
            // A press on a summary acts on it, where a press on text beside it starts a selection.
            expect(section).toEqual({ startsFolded: true, opensOnClick: true })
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
    },
    90_000,
)

// Which of the side by side blocks a selection took: the first kept paragraph shows on both sides, so it shows once
// in a selection that kept to one side.
function sides(text: string) {
    return {
        firsts: text.split("First kept paragraph").length - 1,
        old: text.includes("Old middle paragraph"),
        new: text.includes("New middle paragraph"),
        last: text.includes("Last kept paragraph"),
    }
}
