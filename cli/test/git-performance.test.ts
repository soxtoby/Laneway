import { openRepository } from "@laneway/git"
import { expect, test } from "bun:test"
import { readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { createRepository, runEngineAt, runGitAt } from "./engine-fixture"

// Measure actual Git launches from the shipped Engine. Wall time is diagnostic because CI runs many repositories in parallel.
test("common desktop operations stay within their Git process budgets", async () => {
    let path = await createRepository()
    try {
        expect(runGitAt(path, "config", "commit.gpgsign", "false").exitCode).toBe(0)
        expect(runGitAt(path, "config", "core.hooksPath", ".git/no-hooks").exitCode).toBe(0)
        let { descriptor } = await openRepository(path)
        let { git, commonDirectory } = descriptor
        let flags = ["--json", "--git-path", git.path, "--opened-repository", JSON.stringify({ version: git.version, commonDirectory })]
        let timings: Record<string, { launches: number; ms: number }> = {}
        async function measure(name: string, budget: number, ...args: string[]) {
            let trace = join(commonDirectory, name + ".trace").replaceAll("\\", "/")
            let start = performance.now()
            let result = await runEngineAt(path, [...args, ...flags], { GIT_TRACE2_EVENT: trace })
            let ms = Math.round(performance.now() - start)
            expect(result.exitCode, result.stderr + result.stdout).toBe(0)
            let events = (await readFile(trace, "utf8")).trim().split("\n").map(line => JSON.parse(line))
            let launches = events.filter(event => event.event == "start" && !event.sid.includes("/")).length
            expect(launches, name).toBeGreaterThan(0)
            expect(launches, name).toBeLessThanOrEqual(budget)
            timings[name] = { launches, ms }
            return JSON.parse(result.stdout.trim().split("\n").at(-1)!)
        }

        // Pay the one-time legacy import before measuring normal use.
        await writeFile(join(path, "README.md"), "staged\n")
        let info = { action: "commit-info", path, review: false }
        expect((await runEngineAt(path, ["local-preview", "--request", JSON.stringify(info), ...flags])).exitCode).toBe(0)
        let stage = await measure("stage", 8, "local", "--request", JSON.stringify({ action: "stage", path, files: ["README.md"], unstage: false }))
        expect(stage.stagedToken).toBeString()
        await measure("undo", 6, "undo")
        await measure("redo", 6, "redo")
        let review = await measure("review", 7, "local-preview", "--request", JSON.stringify({ ...info, review: true }))
        expect(review.preview.token).toBe(stage.stagedToken)
        let commit = await measure(
            "commit",
            25,
            "local",
            "--request",
            JSON.stringify({ action: "commit", path, title: "Staged", message: "" }),
            "--expected",
            stage.stagedToken,
        )
        expect(commit.status).toBe("performed")
        await writeFile(join(path, "README.md"), "working\n")
        await writeFile(join(path, "new.txt"), "untracked\n")
        let request = JSON.stringify({ action: "stash-create", path, label: "Park work" })
        let stash = await measure("stashReview", 12, "local-preview", "--request", request)
        let saved = await measure("stash", 20, "local", "--request", request, "--expected", stash.preview.token)
        expect(saved.status).toBe("performed")
        expect(runGitAt(path, "status", "--porcelain").stdout.toString().trim()).toBe("")
        // Undo must not push every later stash back onto the list.
        for (let name of ["one", "two", "three"]) {
            await writeFile(join(path, "README.md"), name)
            expect(runGitAt(path, "stash", "push", "-m", name).exitCode).toBe(0)
        }
        await measure("stashUndo", 18, "undo")
        expect(runGitAt(path, "stash", "list", "--format=%H").stdout.toString().trim().split("\n")).toHaveLength(3)
        expect(await readFile(join(path, "new.txt"), "utf8")).toBe("untracked\n")
        expect(runGitAt(path, "add", "-A").exitCode).toBe(0)
        let stagedOnly = await measure("stagedStashReview", 9, "local-preview", "--request", request)
        expect(stagedOnly.preview.staged).toBe(true)
        if (process.env.LANEWAY_PERF)
            console.table(timings)
    } finally {
        await rm(path, { recursive: true, force: true })
    }
}, 60_000)
