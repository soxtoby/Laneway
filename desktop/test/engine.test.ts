import { openRepository } from "@laneway/git"
import type { EngineMessage, PublishRequest } from "@laneway/shared"
import { afterEach, describe, expect, test } from "bun:test"
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { generateCommitMessage } from "../src/main/commit-message"
import { inspectEngine, parseEngineIdentity, parseEngineMessage, resolveEnginePath, runDesktopOperation, runEngineCommand, runRepositoryCommand } from "../src/main/engine"
import { runPublish } from "../src/main/publish"

let enginePath = join(import.meta.dir, "../../cli/bin/lane.exe")
let directories: string[] = []

afterEach(async () => {
    await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

describe("Laneway Engine client", () => {
    test("accepts the shipped Engine identity", () => {
        expect(parseEngineIdentity("lane 0.1.0\n")).toEqual({
            name: "lane",
            version: "0.1.0",
        })
    })

    test("rejects malformed and incompatible Engine identities", () => {
        expect(() => parseEngineIdentity("hello\n")).toThrow(
            "The selected Laneway Engine returned an invalid --version response.",
        )
        expect(() => parseEngineIdentity("lane 0.2.0\n")).toThrow(
            "Incompatible Laneway Engine version 0.2.0; expected 0.1.0.",
        )
    })

    test("resolves override, packaged, and development Engine paths", () => {
        let applicationPath = join("D:\\Apps", "Laneway.exe")
        let workspacePath = join("D:\\src", "Laneway")

        expect(resolveEnginePath({
            override: join("D:\\tools", "custom-engine.exe"),
            isPackaged: false,
            applicationPath,
            workspacePath,
        })).toBe(join("D:\\tools", "custom-engine.exe"))
        expect(resolveEnginePath({
            isPackaged: true,
            applicationPath,
            workspacePath,
        })).toBe(join("D:\\Apps", "lane.exe"))
        expect(resolveEnginePath({
            isPackaged: false,
            applicationPath,
            workspacePath,
        })).toBe(join(workspacePath, "cli", "bin", "lane.exe"))
    })

    test("inspects the selected Engine executable", async () => {
        await expect(inspectEngine(enginePath)).resolves.toEqual({
            path: enginePath,
            name: "lane",
            version: "0.1.0",
        })
    })

    test("AI describes only the reviewed tree and refuses a stale selection before contacting the provider", async () => {
        let path = await repositoryWithoutRemote()
        let repo = await openRepository(path)
        let review = async () => {
            let output = await runDesktopOperation(enginePath, repo.descriptor, { action: "commit-info", path, review: true }).result
            let result = output.messages[0]
            if (result.type != "result" || result.command != "local-preview" || !result.preview)
                throw new Error(JSON.stringify(result))
            return result.preview.token
        }
        let prompts: string[] = []
        let generate = (token: string, amend = false) =>
            generateCommitMessage(
                enginePath,
                repo,
                path,
                token,
                amend,
                { provider: "codex", prompt: amend ? "Use short titles" : undefined },
                async (_, prompt) => {
                    prompts.push(prompt)
                    return JSON.stringify({ title: "Add greeting", message: "" })
                },
            )
        await writeFile(join(path, "file.txt"), "staged greeting\n")
        await repo.command(path, ["add", "file.txt"])
        let staged = await review()
        await writeFile(join(path, "file.txt"), "later edit\n")
        await writeFile(join(path, "new.txt"), "new content\n")
        await expect(generate(staged)).resolves.toMatchObject({ title: "Add greeting" })
        expect(prompts[0]).toContain("72 characters")
        expect(prompts[0]).toContain("staged greeting")
        expect(prompts[0]).not.toContain("later edit")
        expect(prompts[0]).not.toContain("new content")
        await repo.command(path, ["reset", "-q", "HEAD", "--", "file.txt"])
        await expect(generate(staged)).rejects.toThrow("Review the files")
        expect(prompts).toHaveLength(1)
        let all = await review()
        let { title, message } = await generate(all)
        expect(prompts[1]).toContain("later edit")
        expect(prompts[1]).toContain("new content")
        expect(prompts[1]).toContain("init")
        await generate(all, true)
        expect(prompts[2]).toStartWith("Use short titles")
        expect(prompts[2]).toContain("new file mode")
        expect(prompts[2]).not.toContain("72 characters")
        expect((await repo.command(path, ["diff", "--cached"])).length).toBe(0)
        let commit = runDesktopOperation(enginePath, repo.descriptor, { action: "commit", path, title, message }, all)
        expect((await commit.result).messages[0]).toMatchObject({ status: "performed" })
        await commit.closed
        expect((await repo.command(path, ["log", "-1", "--format=%s"])).toString().trim()).toBe(title)
        expect((await repo.command(path, ["show", "HEAD:new.txt"])).toString().trim()).toBe("new content")
    }, 30000)

    test("a large commit shares the patch among source files and still lists omitted tool output", async () => {
        let path = await repositoryWithoutRemote()
        let repo = await openRepository(path)
        await writeFile(join(path, "bun.lock"), "dependency".repeat(30_000))
        await writeFile(join(path, "client.generated.ts"), "generated code".repeat(20_000))
        await writeFile(join(path, "first.ts"), "first change\n" + "🍎".repeat(50_000))
        await writeFile(join(path, "second.ts"), "second change\n" + "🍊".repeat(50_000))
        await writeFile(join(path, "z last.ts"), "small change\n")
        let review = runDesktopOperation(enginePath, repo.descriptor, { action: "commit-info", path, review: true })
        let result = (await review.result).messages[0]
        if (result.type != "result" || result.command != "local-preview" || !result.preview?.commitTree)
            throw new Error(JSON.stringify(result))

        let message = await generateCommitMessage(enginePath, repo, path, result.preview.token, false, { provider: "codex" }, async (_, prompt) => {
            let { files, diff, truncated } = JSON.parse(prompt.split("\n").at(-1)!)
            expect(files).toEqual(["A first.ts", "A second.ts", "A z last.ts", "A bun.lock", "A client.generated.ts"])
            expect(truncated).toBe(true)
            expect(Buffer.byteLength(diff)).toBeLessThanOrEqual(128 * 1024)
            expect(diff).not.toContain("dependency")
            expect(diff).not.toContain("generated code")
            expect(diff).toContain("first change")
            expect(diff).toContain("second change")
            expect(diff).toContain("small change")
            expect(diff).toContain("[truncated]")
            expect(diff).not.toContain("\ufffd")
            return JSON.stringify({ title: "Update source files", message: "" })
        })
        expect(message.tree).toBe(result.preview.commitTree)
        await review.closed
    }, 30000)

    test("rapid staging shares an Engine while Undo reverses one gesture at a time", async () => {
        let path = await repositoryWithoutRemote()
        let { descriptor } = await openRepository(path)
        let stage = (file: string) => runDesktopOperation(enginePath, descriptor, { action: "stage", path, files: [file], unstage: false })
        await writeFile(join(path, "file.txt"), "first\n")
        let first = stage("file.txt")
        expect((await first.result).messages[0]).toMatchObject({ status: "performed" })
        await writeFile(join(path, "other.txt"), "second\n")
        let second = stage("other.txt")
        expect(second.pid).toBe(first.pid)
        expect((await second.result).messages[0]).toMatchObject({ status: "performed" })
        let staged = () => Bun.spawnSync(["git", "diff", "--cached", "--name-only"], { cwd: path }).stdout.toString().trim()
        expect(staged()).toBe("file.txt\nother.txt")
        await writeFile(join(path, "file.txt"), "later\n")
        for (let remaining of ["file.txt", ""]) {
            let undo = runDesktopOperation(enginePath, descriptor, { action: "undo" })
            expect(undo.pid).toBe(first.pid)
            expect((await undo.result).exitCode).toBe(0)
            expect(staged()).toBe(remaining)
        }
        expect(await Bun.file(join(path, "file.txt")).text()).toBe("later\n")
        let redo = runDesktopOperation(enginePath, descriptor, { action: "redo" })
        expect(redo.pid).toBe(first.pid)
        expect((await redo.result).exitCode).toBe(0)
        let review = runDesktopOperation(enginePath, descriptor, { action: "commit-info", path, review: true })
        expect(review.pid).toBe(first.pid)
        let result = (await review.result).messages[0]
        if (result.type != "result" || result.command != "local-preview" || !result.preview)
            throw new Error(JSON.stringify(result))
        let commit = runDesktopOperation(enginePath, descriptor, { action: "commit", path, title: "First only", message: "" }, result.preview.token)
        expect(commit.pid).toBe(first.pid)
        expect((await commit.result).messages[0]).toMatchObject({ status: "performed" })
        expect(await Bun.file(join(path, "file.txt")).text()).toBe("later\n")
        let request = { action: "stash-create" as const, path, label: "Park remaining edits" }
        let stashReview = runDesktopOperation(enginePath, descriptor, request)
        let preview = (await stashReview.result).messages[0]
        if (preview.type != "result" || preview.command != "local-preview" || !preview.preview)
            throw new Error(JSON.stringify(preview))
        let stash = runDesktopOperation(enginePath, descriptor, request, preview.preview.token)
        expect(stash.pid).toBe(stashReview.pid)
        expect((await stash.result).messages[0]).toMatchObject({ status: "performed" })
        await stash.closed
    }, 30000)

    test("reuses an opened repository only while Git still reports the same common directory", async () => {
        let path = await repositoryWithoutRemote()
        let { descriptor } = await openRepository(path)
        let options = { enginePath, args: ["recovery-status"] }
        let result = await runRepositoryCommand(descriptor, options).result
        expect(result.messages).toContainEqual({ type: "result", command: "recovery-status", worktrees: [] })
        let stale = await runRepositoryCommand({ ...descriptor, commonDirectory: join(path, "other") }, options).result
        expect(stale.exitCode).not.toBe(0)
        expect(stale.messages).toContainEqual(expect.objectContaining({ code: "git.invalid-root" }))
    })

    test("runs one Engine process and streams validated messages", async () => {
        let received: EngineMessage[] = []
        let run = runEngineCommand({
            enginePath,
            cwd: join(import.meta.dir, "../.."),
            args: ["echo", "From desktop", "--delay-ms", "0"],
            onMessage: message => received.push(message),
        })

        let result = await run.result

        expect(result.exitCode).toBe(0)
        expect(result.diagnostics).toBe("")
        expect(result.messages).toEqual(received)
        expect(result.messages.at(-1)).toEqual({
            type: "result",
            command: "echo",
            message: "From desktop",
        })
    })

    test("rejects malformed Engine output", () => {
        expect(() => parseEngineMessage("not json")).toThrow(
            "Laneway Engine returned malformed NDJSON: not json",
        )
        expect(() => parseEngineMessage('{"type":"result","command":"other"}')).toThrow(
            'Laneway Engine returned malformed NDJSON: {"type":"result","command":"other"}',
        )
    })

    test("cancels the active Engine process cooperatively", async () => {
        let progressReceived: () => void
        let firstProgress = new Promise<void>(resolveProgress => {
            progressReceived = resolveProgress
        })
        let run = runEngineCommand({
            enginePath,
            cwd: join(import.meta.dir, "../.."),
            args: ["echo", "Cancelled", "--delay-ms", "1000"],
            onMessage: message => {
                if (message.type == "progress")
                    progressReceived()
            },
        })

        await firstProgress
        run.cancel()
        let result = await run.result

        expect(result.exitCode).toBe(3)
        expect(result.messages.at(-1)).toEqual({
            type: "cancelled",
            command: "echo",
            message: "Cancellation acknowledged.",
        })
    })
})

describe("runPublish", () => {
    test("a publish left unpublished exits with failure, and its result still comes back", async () => {
        let path = await repositoryWithoutRemote()
        let request: PublishRequest = { action: "plan", branch: "refs/heads/feature" }

        let result = await runPublish(enginePath, (await openRepository(path)).descriptor, request)

        expect(result).toMatchObject({ ok: true, result: { status: "blocked", message: "Add a remote to publish." } })
        let direct = await runEngineCommand({ enginePath, cwd: path, args: ["publish", "--request", JSON.stringify(request)] }).result
        expect(direct.exitCode).toBe(1)
    })
})

async function repositoryWithoutRemote() {
    let path = await realpath(await mkdtemp(join(tmpdir(), "laneway-publish-")))
    directories.push(path)
    let git = (...args: string[]) => {
        let result = Bun.spawnSync(["git", ...args], { cwd: path, stdout: "pipe", stderr: "pipe" })
        if (result.exitCode)
            throw new Error(result.stderr.toString())
    }
    git("init", "-q", "-b", "main")
    git("config", "user.name", "Publish Test")
    git("config", "user.email", "test@example.invalid")
    git("config", "commit.gpgsign", "false")
    await writeFile(join(path, "file.txt"), "a\n")
    git("add", ".")
    git("commit", "-q", "-m", "init")
    git("switch", "-qc", "feature")
    return path
}
