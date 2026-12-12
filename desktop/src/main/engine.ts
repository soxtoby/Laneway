import type { RepositoryDescriptor } from "@laneway/git"
import { type EngineMessage, EngineMessageSchema, engineVersion, type LocalRequest } from "@laneway/shared"
import { execFile, spawn } from "node:child_process"
import { access } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { promisify } from "node:util"

let execFileAsync = promisify(execFile)

export interface EnginePathOptions {
    override?: string
    isPackaged: boolean
    applicationPath: string
    workspacePath: string
}

export interface EngineCommandOptions {
    enginePath: string
    cwd: string
    args: string[]
    /** Added to the environment the engine, and the Git it runs, inherit. */
    env?: Record<string, string>
    onMessage?: (message: EngineMessage) => void
}

export interface EngineCommandResult {
    exitCode: number
    diagnostics: string
    messages: EngineMessage[]
}

export function resolveEnginePath(options: EnginePathOptions) {
    if (options.override)
        return resolve(options.override)

    if (options.isPackaged)
        return join(dirname(options.applicationPath), "lane.exe")

    return join(options.workspacePath, "cli", "bin", "lane.exe")
}

export async function inspectEngine(enginePath: string) {
    let { stdout } = await execFileAsync(enginePath, ["--version"], {
        encoding: "utf8",
        windowsHide: true,
    })

    return { path: enginePath, ...parseEngineIdentity(stdout) }
}

export function parseEngineIdentity(output: string) {
    let match = /^lane (\d+\.\d+\.\d+)\r?\n?$/.exec(output)

    if (!match)
        throw new Error("The selected Laneway Engine returned an invalid --version response.")

    let version = match[1]
    if (version != engineVersion)
        throw new Error(`Incompatible Laneway Engine version ${version}; expected ${engineVersion}.`)

    return { name: "lane" as const, version }
}

let maintenance = new Map<string, ReturnType<typeof setTimeout>>()

function scheduleMaintenance(enginePath: string, repository: RepositoryDescriptor) {
    let { commonDirectory, mainWorktree, git } = repository
    clearTimeout(maintenance.get(commonDirectory))
    maintenance.set(
        commonDirectory,
        setTimeout(async () => {
            maintenance.delete(commonDirectory)
            try {
                await access(join(commonDirectory, "laneway", "compact-request"))
                await execFileAsync(enginePath, ["--compact-recovery", git.path, commonDirectory], { cwd: mainWorktree, windowsHide: true })
            } catch {
                // No request, or the repository was busy. Pending requests survive a restart.
            }
        }, 5000).unref(),
    )
}

/** Reuse the Git installation selected at open. The Engine checks the Main Worktree against the common directory. */
export function runRepositoryCommand(repository: RepositoryDescriptor, options: Omit<EngineCommandOptions, "cwd">) {
    let { commonDirectory, mainWorktree, git } = repository
    let run = runEngineCommand({
        ...options,
        cwd: mainWorktree,
        args: [...options.args, "--git-path", git.path, "--opened-repository", JSON.stringify({ commonDirectory, version: git.version })],
    })
    if (options.args[0] != "recovery-status")
        void run.result.then(() => scheduleMaintenance(options.enginePath, repository), () => {})
    return run
}

let idleSessions = new Map<string, ReturnType<typeof startSession>>()

type DesktopOperation = Extract<LocalRequest, { action: "stage" | "commit-info" | "commit" | "stash-create" }> | { action: "undo" | "redo" }

/** Only idle processes can be reused. Concurrent commands have independent replies. Never retry an ambiguous write. */
export function runDesktopOperation(enginePath: string, repository: RepositoryDescriptor, request: DesktopOperation, token?: string) {
    let key = JSON.stringify([enginePath, repository.mainWorktree, repository.commonDirectory, repository.git])
    let session = idleSessions.get(key) ?? startSession(enginePath, repository, key)
    idleSessions.delete(key)
    return { pid: session.pid, closed: session.closed, result: session.send(request, token) }
}

function startSession(enginePath: string, repository: RepositoryDescriptor, key: string) {
    let { mainWorktree, commonDirectory, git } = repository
    let child = spawn(
        enginePath,
        ["--operation-stream", "--git-path", git.path, "--opened-repository", JSON.stringify({ commonDirectory, version: git.version })],
        {
            cwd: mainWorktree,
            stdio: ["pipe", "pipe", "ignore"],
            windowsHide: true,
        },
    )
    let lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
    let idle: ReturnType<typeof setTimeout> | undefined
    let failure: Error | undefined
    function close(error?: Error) {
        clearTimeout(idle)
        if (idleSessions.get(key) == session)
            idleSessions.delete(key)
        failure ??= error
        child.stdin.end()
    }
    child.once("error", close)
    child.stdin.on("error", close)
    child.once("close", () => close(new Error("The Laneway Engine closed unexpectedly.")))
    let session = {
        pid: child.pid,
        closed: new Promise<void>(resolve => child.once("close", () => resolve())),
        async send(request: DesktopOperation, token?: string) {
            clearTimeout(idle)
            try {
                child.stdin.write(JSON.stringify({ request, token }) + "\n")
                let line = await lines.next()
                if (line.done)
                    throw failure ?? new Error("The Laneway Engine closed without a reply.")
                let message = parseEngineMessage(line.value)
                let failed = message.type == "error" || "status" in message && message.status == "failed"
                if (!failed && message.type == "result" && !failure && !idleSessions.has(key)) {
                    idleSessions.set(key, session)
                    idle = setTimeout(close, 1000).unref()
                } else {
                    close()
                }
                scheduleMaintenance(enginePath, repository)
                return { messages: [message], diagnostics: "", exitCode: failed ? 1 : 0 }
            } catch (error) {
                close()
                throw error
            }
        },
    }
    return session
}

export function runEngineCommand(options: EngineCommandOptions) {
    let args = options.args.includes("--json")
        ? options.args
        : [...options.args, "--json"]

    let child = spawn(options.enginePath, args, {
        cwd: options.cwd,
        env: options.env && { ...process.env, ...options.env },
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
    })
    let messages: EngineMessage[] = []
    let diagnostics = ""

    child.stderr.setEncoding("utf8")
    child.stderr.on("data", (chunk: string) => {
        diagnostics += chunk
    })

    let completion = new Promise<number>((resolveCompletion, rejectCompletion) => {
        child.once("error", rejectCompletion)
        child.once("close", code => resolveCompletion(code ?? 1))
    })

    let result = (async (): Promise<EngineCommandResult> => {
        let lines = createInterface({ input: child.stdout })
        let protocolError: Error | undefined

        for await (let line of lines) {
            if (!protocolError && line.length > 0) {
                try {
                    let message = parseEngineMessage(line)
                    messages.push(message)
                    options.onMessage?.(message)
                } catch {
                    protocolError = new Error(`Laneway Engine returned malformed NDJSON: ${line}`)
                }
            }
        }

        let exitCode = await completion
        if (protocolError)
            throw protocolError

        return { exitCode, diagnostics, messages }
    })()

    return {
        result,
        cancel() {
            child.stdin.end("cancel\n")
        },
    }
}

export function parseEngineMessage(line: string) {
    try {
        return EngineMessageSchema.parse(JSON.parse(line))
    } catch {
        throw new Error(`Laneway Engine returned malformed NDJSON: ${line}`)
    }
}
