import { openRepository } from "@laneway/git"
import assert from "node:assert/strict"
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve, sep } from "node:path"
import { type EngineCommandResult, runDesktopOperation } from "../src/main/engine"

let samples = Number(process.argv[2] ?? 10)
assert(Number.isSafeInteger(samples) && samples > 0, "Provide a positive sample count.")
let enginePath = resolve(import.meta.dir, "../../cli/bin/lane.exe")
let temporary = await realpath(tmpdir())
let root = await mkdtemp(join(temporary, "laneway-benchmark-"))
let path = join(root, "main")
let timings = new Map<string, number[]>()
let closed: Promise<void> | undefined
let tracked = 5000, changed = 300
let files = Array.from({ length: tracked }, (_, i) => `dir-${i % 50}/file-${i}.txt`)

try {
    // Inherited Git variables can redirect even an explicit working directory to another index or repository.
    for (let key of Object.keys(process.env)) {
        if (key.toUpperCase().startsWith("GIT_"))
            delete process.env[key]
    }
    process.env.GIT_CONFIG_NOSYSTEM = "1"
    process.env.GIT_CONFIG_GLOBAL = join(root, "gitconfig")
    process.env.LANEWAY_SETTINGS_PATH = join(root, "settings.json")
    await mkdir(path)
    git("init", "-q", "-b", "main")
    git("config", "user.name", "Benchmark")
    git("config", "user.email", "benchmark@example.invalid")
    git("config", "core.hooksPath", join(root, "no-hooks"))
    for (let i = 0; i < 50; i++)
        await mkdir(join(path, `dir-${i}`))
    for (let i = 0; i < tracked; i += 100)
        await Promise.all(files.slice(i, i + 100).map(file => writeFile(join(path, file), `original ${file}\n`)))
    git("add", ".")
    git("commit", "-qm", "Base")
    for (let branch of ["one", "two"])
        git("worktree", "add", "-q", "-b", branch, join(root, branch))
    await Promise.all(files.slice(2, changed).map(file => writeFile(join(path, file), "edited\n")))

    let repository = await openRepository(path)
    let { descriptor } = repository
    let source = { kind: "working" as const, worktreePath: path }
    let command = (request: Parameters<typeof runDesktopOperation>[2], token?: string) => {
        let run = runDesktopOperation(enginePath, descriptor, request, token)
        closed = run.closed
        return run.result
    }
    let read = () => repository.startReadChanges({ source }).result
    let paths = files.slice(0, 2)
    console.log(`Git ${descriptor.git.version}, ${tracked} tracked files, ${changed} modified files, 3 worktrees, ${samples} samples after warmup`)
    for (let i = 0; i <= samples; i++) {
        await Promise.all(paths.map(file => writeFile(join(path, file), `round ${i}\n`)))
        let before = await read()
        assert.equal(before.files.length, changed)
        let first = await measure("Stage first file", () => stage(paths[0]))
        let second = await measure("Stage next file", () => stage(paths[1]))
        assert.equal(first.pid, second.pid)
        let refresh = { version: before.version, paths }
        let partial = await measure("Refresh two files", () => repository.startReadChanges({ source, refresh }).result)
        assert(partial.partial)
        let full = await measure("Refresh full worktree", read)
        assert.equal(partial.version, full.version)
        assert.deepEqual(partial.files, full.files)
        assert.deepEqual(full.files.filter(file => file.staged).map(file => file.path), paths)
        performed(await measure("Undo", () => command({ action: "undo" })))
        assert.equal(git("diff", "--name-only", "--cached"), paths[0])
        performed(await measure("Redo", () => command({ action: "redo" })))
        let request = { action: "commit" as const, path, title: `Round ${i}`, message: "" }
        performed(await measure("Commit", () => command(request, second.token)))
        assert.equal(git("log", "-1", "--format=%s"), `Round ${i}`)
        if (i == 0)
            timings.clear()
    }
    console.table(Object.fromEntries([...timings].map(([name, values]) => {
        values.sort((a, b) => a - b)
        let percentile = (p: number) => Math.round(values[Math.ceil(values.length * p) - 1])
        return [name, { p50Ms: percentile(0.5), p95Ms: percentile(0.95) }]
    })))

    async function stage(file: string) {
        let run = runDesktopOperation(enginePath, descriptor, { action: "stage", path, files: [file], unstage: false })
        closed = run.closed
        let result = performed(await run.result)
        assert(result.command == "local" && result.stagedToken)
        return { pid: run.pid, token: result.stagedToken }
    }
} finally {
    await closed
    if (resolve(root).startsWith(temporary + sep + "laneway-benchmark-"))
        await rm(root, { recursive: true, force: true })
}

function git(...args: string[]) {
    let result = Bun.spawnSync(["git", ...args], { cwd: path })
    assert.equal(result.exitCode, 0, result.stderr.toString())
    return result.stdout.toString().trim()
}

function performed(output: EngineCommandResult) {
    let result = output.messages.at(-1)
    assert(result?.type == "result" && "status" in result && result.status == "performed", JSON.stringify(output))
    return result
}

async function measure<T>(name: string, action: () => Promise<T>) {
    let start = performance.now()
    let result = await action()
    let values = timings.get(name) ?? []
    values.push(performance.now() - start)
    timings.set(name, values)
    return result
}
