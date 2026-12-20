import { openRepository } from "@laneway/git"
import type { FileDiffPage, FileVersionRequest } from "@laneway/shared"
import { afterEach, expect, test } from "bun:test"
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { contextDiff } from "../src/renderer/diffs/diff-context"
import { readDiffContext, readMarkdownVersions } from "../src/renderer/inspection/diff-readers"

let directories: string[] = []
afterEach(async () => {
    let temporaryRoot = await realpath(tmpdir())
    for (let directory of directories.splice(0)) {
        if (dirname(await realpath(directory)) != temporaryRoot)
            throw new Error(`Unexpected test directory: ${directory}`)
        await rm(directory, { recursive: true, force: true })
    }
})

test("context reads assemble complete paginated files and retain original hunk boundaries", async () => {
    let { api, page, original, current } = await scenario()
    let files = await readDiffContext(api, "fixture", page, new AbortController().signal)
    expect(files.oldFile.contents).toBe(original)
    expect(files.newFile.contents).toBe(current)
    let hydrated = contextDiff(page, files)!
    expect(hydrated.hunks).toHaveLength(2)
    expect(hydrated.hunks.map(hunk => hunk.additionStart)).toEqual([1107, 2107])
    expect(hydrated.additionLines[1109]).toBe("first change\n")

    let partial = { ...page, nextOffset: 3, lines: page.lines.slice(0, 3) }
    let bounded = contextDiff(partial, files)!
    expect(bounded.additionLines.join("")).not.toContain("second change")
    expect(bounded.additionLines).toHaveLength(1108)
})

test("context expansion rejects a source edit made during the full-file read", async () => {
    let { api, page, path } = await scenario()
    let read = api.readFileDiff
    api.readFileDiff = async (...args) => {
        let result = await read(...args)
        if (result.ok && args[2].entireFile && result.page.nextOffset == undefined)
            await writeFile(path, "a newer file\n")
        return result
    }
    await expect(readDiffContext(api, "fixture", page, new AbortController().signal)).rejects.toThrow("source changed")
})

test("context reads a page that ignores whitespace the way it was read", async () => {
    let { api, page, path, current } = await scenario()
    let indented = current.replace("line 500\n", "    line 500\n")
    await writeFile(path, indented)
    let result = await api.readFileDiff("fixture", "ignoring", { source: page.source, path: "file.txt", ignoreWhitespace: true })
    if (!result.ok)
        throw new Error(result.error.message)

    let files = await readDiffContext(api, "fixture", result.page, new AbortController().signal)
    expect(files.newFile.contents).toBe(indented)
    expect(contextDiff(result.page, files)!.hunks).toHaveLength(2)
})

test("readMarkdownVersions reads a renamed document's old version where each view keeps it", async () => {
    let requests: FileVersionRequest[] = []
    let api = {
        cancelInspection: async () => false,
        readFileVersion: async (_id: string, _requestId: string, request: FileVersionRequest) => {
            requests.push(request)
            return { ok: true as const, content: { state: "ready" as const, bytes: new TextEncoder().encode(`${request.side} ${request.path}`), size: 0 } }
        },
    }
    let page = (view: FileDiffPage["view"]): FileDiffPage => ({
        source: { kind: "working", worktreePath: "C:/work" },
        file: { path: "docs/b.md", oldPath: "docs/a.md", status: "renamed", staged: true, unstaged: true, untracked: false, ignored: false, conflicted: false },
        view,
        version: "one",
        lines: [],
        summary: [],
        selectable: false,
    })

    expect(await readMarkdownVersions(api, "repository", page("combined"), new AbortController().signal)).toEqual({
        old: "old docs/a.md",
        new: "new docs/b.md",
    })
    expect(await readMarkdownVersions(api, "repository", page("unstaged"), new AbortController().signal)).toEqual({
        old: "old docs/b.md",
        new: "new docs/b.md",
    })
    expect(requests.map(request => request.view)).toEqual(["combined", "combined", "unstaged", "unstaged"])
})

test("readMarkdownVersions leaves out a version that doesn't have the document", async () => {
    let api = {
        cancelInspection: async () => false,
        readFileVersion: async (_id: string, _requestId: string, request: FileVersionRequest) =>
            request.side == "old"
                ? { ok: true as const, content: { state: "missing" as const } }
                : { ok: true as const, content: { state: "ready" as const, bytes: new TextEncoder().encode("# New"), size: 5 } },
    }
    let page: FileDiffPage = {
        source: { kind: "working", worktreePath: "C:/work" },
        file: { path: "new.md", status: "added", staged: false, unstaged: false, untracked: true, ignored: false, conflicted: false },
        view: "combined",
        version: "one",
        lines: [],
        summary: [],
        selectable: false,
    }

    expect(await readMarkdownVersions(api, "repository", page, new AbortController().signal)).toEqual({ new: "# New" })
})

async function scenario() {
    let root = await mkdtemp(join(await realpath(tmpdir()), "laneway-diff-context-"))
    directories.push(root)
    let git = (...args: string[]) => {
        let result = Bun.spawnSync(["git", ...args], { cwd: root })
        if (result.exitCode != 0)
            throw new Error(result.stderr.toString())
    }
    git("init", "-q")
    git("config", "core.autocrlf", "false")
    let path = join(root, "file.txt")
    let original = Array.from({ length: 2300 }, (_, index) => `line ${index + 1}`).join("\n")
    await writeFile(path, original)
    git("add", ".")
    git("-c", "user.name=Test", "-c", "user.email=test@example.test", "commit", "-qm", "original")
    let current = original.replace("line 1110\n", "first change\n").replace("line 2110\n", "second change\n")
    await writeFile(path, current)
    let repository = await openRepository(root)
    let page: FileDiffPage = await repository.startReadFileDiff({ source: { kind: "working", worktreePath: root }, path: "file.txt" }).result
    let reads = new Map<string, ReturnType<typeof repository.startReadFileDiff>>()
    let api: Pick<Window["laneway"], "readFileDiff" | "cancelInspection"> = {
        readFileDiff: async (_repositoryId, requestId, request) => {
            let read = repository.startReadFileDiff(request)
            reads.set(requestId, read)
            try {
                return { ok: true, page: await read.result }
            } catch (error) {
                return { ok: false, error: { code: "git.command-failed", message: error instanceof Error ? error.message : String(error) } }
            } finally {
                reads.delete(requestId)
            }
        },
        cancelInspection: async (_repositoryId, requestId) => {
            reads.get(requestId)?.cancel()
            return true
        },
    }

    return { api, page, path, original, current }
}
