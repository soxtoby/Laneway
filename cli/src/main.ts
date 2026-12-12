import { GitError, parseGitVersion } from "@laneway/git"
import { readSettings, SettingsError } from "@laneway/settings"
import { type EngineMessage, engineVersion, type ErrorEvent, ExitCode } from "@laneway/shared"
import { type WorktreeRequest, WorktreeRequestSchema } from "@laneway/shared"
import { type LocalRequest, LocalRequestSchema } from "@laneway/shared"
import { type ConflictRequest, ConflictRequestSchema } from "@laneway/shared"
import { type PublishRequest, PublishRequestSchema } from "@laneway/shared"
import { type FetchRequest, FetchRequestSchema, type PullRequest, PullRequestSchema } from "@laneway/shared"
import { type RecoveryRequest, RecoveryRequestSchema } from "@laneway/shared"
import { type HistoricalEditRequest, HistoricalEditRequestSchema } from "@laneway/shared"
import { readFileSync, statSync } from "node:fs"
import { createInterface } from "node:readline"
import { monitorCancellation } from "./command-cancellation"
import { runCommandLine } from "./command-line"
import { resultExitCode } from "./command-output"
import { compactWhenIdle, crashPhases, executeOperationCommand, type JournalPhase, OperationCancelledError, type OperationCommand, OperationRuntimeError } from "./operations/operation-runtime.ts"

let args = process.argv.slice(2)

type ParsedEchoArguments =
    | { ok: true; json: boolean; delayMs: number; message: string }
    | { ok: false; json: boolean; error: ErrorEvent }

type ParsedOperationArguments =
    | { ok: true; json: boolean; gitPath?: string; opened?: OpenedRepository; command: OperationCommand }
    | { ok: false; json: boolean; error: ErrorEvent }

type OpenedRepository = { version: string; commonDirectory: string }

let commandLineExitCode = args[0] == "--operation-stream"
    ? await operationStream(args.slice(1))
    : args[0] == "--compact-recovery" && args.length == 3
    ? await compactWhenIdle(process.cwd(), args[1]!, args[2]!).then(() => 0, () => 1)
    : await runCommandLine(args)
if (commandLineExitCode != undefined)
    process.exitCode = commandLineExitCode
else if (args.length == 1 && args[0] == "--version")
    console.log(`lane ${engineVersion}`)
else if (args[0] == "echo") {
    let parsed = parseEchoArguments(args.slice(1))
    if (!parsed.ok) {
        writeError(parsed.error, parsed.json)
        process.exitCode = ExitCode.usage
    } else {
        process.exitCode = await echo(parsed.message, parsed.delayMs, parsed.json)
    }
} else if (
    args[0] == "local" || args[0] == "local-preview" || args[0] == "local-transfer" || args[0] == "worktree" || args[0] == "undo" || args[0] == "redo"
    || args[0] == "history"
    || args[0] == "recover" || args[0] == "recovery-status" || args[0] == "conflict" || args[0] == "pull" || args[0] == "fetch" || args[0] == "publish"
    || args[0] == "edit"
) {
    process.exitCode = await runOperationCommand(args[0], args.slice(1))
} else if (args[0] == "test-mutation" && process.env.LANEWAY_ENABLE_TEST_COMMANDS == "1")
    process.exitCode = await runOperationCommand("test-mutation", args.slice(1))
else {
    let command = args[0] ?? ""
    writeError({
        type: "error",
        code: command ? "usage.unknown-command" : "usage.invalid-argument",
        message: command ? `Unknown command "${command}".` : "A command is required.",
        details: command ? { command } : undefined,
    }, args.includes("--json"))
    process.exitCode = ExitCode.usage
}

function parseEchoArguments(commandArguments: string[]): ParsedEchoArguments {
    let json = commandArguments.includes("--json")
    let delayMs = 50
    let message: string | undefined

    for (let index = 0; index < commandArguments.length; index += 1) {
        let argument = commandArguments[index]
        if (argument == "--json")
            continue

        if (argument == "--delay-ms") {
            let value = commandArguments[index + 1]
            let parsedValue = Number(value)
            if (value == undefined || !/^\d+$/.test(value) || !Number.isSafeInteger(parsedValue)) {
                let displayedValue = value ?? ""
                return {
                    ok: false,
                    json,
                    error: {
                        type: "error",
                        code: "usage.invalid-argument",
                        message: `Invalid value "${displayedValue}" for --delay-ms. Expected a non-negative integer.`,
                        details: { argument: "--delay-ms", value: displayedValue },
                    } satisfies ErrorEvent,
                }
            }

            delayMs = parsedValue
            index += 1
            continue
        }

        if (argument.startsWith("--")) {
            return {
                ok: false,
                json,
                error: {
                    type: "error",
                    code: "usage.invalid-argument",
                    message: `Unknown option "${argument}" for echo.`,
                    details: { argument },
                } satisfies ErrorEvent,
            }
        }

        if (message != undefined) {
            return {
                ok: false,
                json,
                error: {
                    type: "error",
                    code: "usage.invalid-argument",
                    message: `Unexpected argument "${argument}" for echo.`,
                    details: { argument },
                } satisfies ErrorEvent,
            }
        }

        message = argument
    }

    return {
        ok: true,
        json,
        delayMs,
        message: message ?? "Laneway Engine is running.",
    }
}

async function echo(message: string, delayMs: number, json: boolean) {
    let cancellation = monitorCancellation()

    try {
        write({
            type: "progress",
            command: "echo",
            completed: 0,
            total: 2,
            message: "Preparing echo",
        }, json)

        if (await cancellation.wait(delayMs)) {
            write({
                type: "cancelled",
                command: "echo",
                message: "Cancellation acknowledged.",
            }, json)
            return ExitCode.cancelled
        }

        write({
            type: "progress",
            command: "echo",
            completed: 1,
            total: 2,
            message: "Echoing message",
        }, json)

        if (await cancellation.wait(delayMs)) {
            write({
                type: "cancelled",
                command: "echo",
                message: "Cancellation acknowledged.",
            }, json)
            return ExitCode.cancelled
        }

        write({ type: "result", command: "echo", message }, json)
        return ExitCode.ok
    } finally {
        cancellation.dispose()
    }
}

// Only the process is shared. Each gesture reopens the repository, takes the lock and records its own operation.
async function operationStream(flags: string[]) {
    for await (let line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
        let message
        try {
            message = JSON.parse(line)
        } catch {
            message = undefined
        }
        let { request, token } = message ?? {}
        let action = request?.action
        let args = [...flags, "--json"]
        let command: "local" | "local-preview" | "undo" | "redo"
        if (action == "undo" || action == "redo")
            command = action
        else if (action == "commit-info" || action == "commit" || action == "stash-create" || action == "stage" && request.files?.length) {
            command = action == "stage" || token ? "local" : "local-preview"
            args.push("--request", JSON.stringify(request))
            if (typeof token == "string" && token)
                args.push("--expected", token)
        } else {
            writeError({ type: "error", code: "usage.invalid-argument", message: "Choose a supported desktop operation." }, true)
            return ExitCode.usage
        }
        let code = await runOperationCommand(command, args, true)
        if (code != ExitCode.ok)
            return code
    }
    return ExitCode.ok
}

async function runOperationCommand(command: Exclude<OperationCommand["command"], "git">, commandArguments: string[], streaming = false) {
    let parsed = parseOperationArguments(command, commandArguments)
    if (!parsed.ok) {
        writeError(parsed.error, parsed.json)
        return ExitCode.usage
    }

    let cancellation = streaming ? undefined : monitorCancellation()
    try {
        let settings = await readSettings(process.env.LANEWAY_SETTINGS_PATH)
        let command = parsed.command.command == "pull" || parsed.command.command == "fetch" || parsed.command.command == "publish"
            ? {
                ...parsed.command,
                graphOptions: (repositoryId: string) => ({
                    authorIdentities: settings.authorIdentities ?? { secondary: [] },
                    selectedRemote: settings.repositories?.[repositoryId]?.selectedRemote,
                    remotePatterns: settings.repositories?.[repositoryId]?.remotePatterns ?? [],
                }),
                progress: (message: string, completed: number, total: number) =>
                    write({ type: "progress", command: parsed.command.command, completed, total, message }, parsed.json),
            }
            : "request" in parsed.command
            ? { ...parsed.command, branchPrefix: settings.virtualBranchPrefix }
            : parsed.command
        let git = parsed.opened && parsed.gitPath ? { path: parsed.gitPath, version: parsed.opened.version } : parsed.gitPath ?? settings.gitPath
        let result = await executeOperationCommand(command, process.cwd(), cancellation, git, parsed.opened?.commonDirectory)
        write(result, parsed.json)
        return resultExitCode(result)
    } catch (error) {
        if (error instanceof OperationCancelledError) {
            write({ type: "cancelled", command, message: error.message }, parsed.json)
            return ExitCode.cancelled
        }
        if (error instanceof GitError || error instanceof SettingsError) {
            writeError({
                type: "error",
                code: error.code,
                message: error.message,
                details: error instanceof GitError ? error.details : { path: error.path },
            }, parsed.json)
            return ExitCode.failure
        }
        let runtimeError = error instanceof OperationRuntimeError
            ? error
            : new OperationRuntimeError("operation.internal", error instanceof Error ? error.message : String(error))
        writeError({ type: "error", code: runtimeError.code, message: runtimeError.message, details: runtimeError.details }, parsed.json)
        return ExitCode.failure
    } finally {
        cancellation?.dispose()
    }
}

function write(message: string | EngineMessage, json: boolean) {
    if (json)
        console.log(JSON.stringify(message))
    else if (typeof message == "string")
        console.log(message)
    else if (message.type == "result" && message.command == "pull") {
        console.log(message.message)
        for (let fetch of message.fetches)
            console.log(`fetch ${fetch.remote} ${fetch.status}${fetch.message ? ` ${fetch.message}` : ""}`)
        for (let stack of message.stacks)
            console.log(`${stack.status} ${stack.branches.join(" > ")}${stack.message ? ` ${stack.message}` : ""}`)
    } else if ("message" in message)
        console.log(message.message)
    else if (message.command == "history") {
        if (message.entries.length == 0)
            console.log("No Laneway Operations.")
        else {
            for (let entry of message.entries)
                console.log(`${entry.isNextUndo ? "undo" : entry.isNextRedo ? "redo" : entry.state} ${entry.id} ${entry.summary}`)
        }
    } else if (message.command == "undo" || message.command == "redo")
        console.log(message.status == "performed" ? message.operation?.summary : `Nothing to ${message.command}.`)
    else if (message.command == "test-mutation" || message.command == "worktree")
        console.log(message.operation.summary)
    else if (message.command == "local" || message.command == "local-preview") {
        console.log(
            message.preview
                ? JSON.stringify(message.preview)
                : message.status == "hook-review"
                ? `Hook changed files: ${message.changedFiles?.join(", ")}`
                : message.status,
        )
    } else if (message.command == "recover") {
        console.log(message.status == "clean" ? "No recovery is required." : `Recovered ${message.recovered.length} operation(s).`)
        if (message.backupPath)
            console.log(`Remaining files preserved at ${message.backupPath}`)
    } else if (message.command == "recovery-status") {
        for (let worktree of message.worktrees)
            console.log(`${worktree.path}: ${worktree.message}`)
    }
}

function writeError(error: ErrorEvent, json: boolean) {
    console.error(error.message)
    if (json)
        console.log(JSON.stringify(error))
}

function parseOperationArguments(command: Exclude<OperationCommand["command"], "git">, commandArguments: string[]): ParsedOperationArguments {
    let json = commandArguments.includes("--json")
    let noWait = commandArguments.includes("--no-wait")
    let value: string | undefined
    let gitPath: string | undefined
    let opened: OpenedRepository | undefined
    let crashAfter: JournalPhase | undefined
    let holdAfterIntentMs: number | undefined
    let request: WorktreeRequest | undefined
    let localRequest: LocalRequest | undefined
    let conflictRequest: ConflictRequest | undefined
    let pullRequest: PullRequest | undefined
    let fetchRequest: FetchRequest | undefined
    let publishRequest: PublishRequest | undefined
    let editRequest: HistoricalEditRequest | undefined
    let token: string | undefined
    let worktreeBasename: string | undefined
    let recoveryRequest: RecoveryRequest | undefined

    for (let index = 0; index < commandArguments.length; index += 1) {
        let argument = commandArguments[index]
        if (argument == "--json" || argument == "--no-wait")
            continue
        if (command == "recover" && argument == "--request") {
            try {
                recoveryRequest = RecoveryRequestSchema.parse(JSON.parse(commandArguments[++index]!))
            } catch {
                return invalidOperationArgument(command, json, "Provide a valid recovery request.", "--request")
            }
            continue
        }
        if (command == "conflict" && (argument == "--request" || argument == "--request-file")) {
            try {
                let value = commandArguments[++index]!
                if (argument == "--request-file" && statSync(value).size > 8_000_000)
                    throw new Error("Conflict request is too large.")
                conflictRequest = ConflictRequestSchema.parse(JSON.parse(argument == "--request-file" ? readFileSync(value, "utf8") : value))
            } catch {
                return invalidOperationArgument(command, json, "Provide a valid conflict request.", "--request")
            }
            continue
        }
        if (command == "pull" && argument == "--request") {
            try {
                pullRequest = PullRequestSchema.parse(JSON.parse(commandArguments[++index]!))
            } catch {
                return invalidOperationArgument(command, json, "Provide a valid pull request JSON object.", "--request")
            }
            continue
        }
        if (command == "fetch" && argument == "--request") {
            try {
                fetchRequest = FetchRequestSchema.parse(JSON.parse(commandArguments[++index]!))
            } catch {
                return invalidOperationArgument(command, json, "Provide a valid fetch request JSON object.", "--request")
            }
            continue
        }
        if (command == "publish" && argument == "--request") {
            try {
                publishRequest = PublishRequestSchema.parse(JSON.parse(commandArguments[++index]!))
            } catch {
                return invalidOperationArgument(command, json, "Provide a valid publish request JSON object.", "--request")
            }
            continue
        }
        if (command == "edit" && argument == "--request") {
            try {
                editRequest = HistoricalEditRequestSchema.parse(JSON.parse(commandArguments[++index]!))
            } catch {
                return invalidOperationArgument(command, json, "Provide a valid Historical Edit request JSON object.", "--request")
            }
            continue
        }
        if (command == "undo" && argument == "--worktree-basename") {
            worktreeBasename = commandArguments[++index]
            if (!worktreeBasename)
                return invalidOperationArgument(command, json, "Provide a new basename for the restored worktree.", "--worktree-basename")
            continue
        }
        if ((command == "local" || command == "local-preview" || command == "local-transfer") && (argument == "--request" || argument == "--request-file")) {
            try {
                let value = commandArguments[++index]!
                if (argument == "--request-file" && statSync(value).size > 8_000_000)
                    throw new Error("Local request is too large.")
                localRequest = LocalRequestSchema.parse(JSON.parse(argument == "--request-file" ? readFileSync(value, "utf8") : value))
            } catch {
                return invalidOperationArgument(command, json, "Provide a valid local operation request.", "--request")
            }
            continue
        }
        if (command == "worktree" && argument == "--request") {
            try {
                request = WorktreeRequestSchema.parse(JSON.parse(commandArguments[++index]!))
            } catch {
                return invalidOperationArgument(command, json, "Provide a valid worktree request JSON object.", "--request")
            }
            continue
        }
        if ((command == "worktree" || command == "local") && argument == "--expected") {
            token = commandArguments[++index]
            if (!token)
                return invalidOperationArgument(command, json, "Provide a preview token.", "--expected")
            continue
        }
        if (argument == "--opened-repository") {
            try {
                let { version, commonDirectory } = JSON.parse(commandArguments[++index]!)
                if (!commonDirectory || typeof commonDirectory != "string" || typeof version != "string")
                    throw new Error()
                opened = { version: parseGitVersion(`git version ${version}`), commonDirectory }
            } catch {
                return invalidOperationArgument(command, json, "Provide a valid open repository.", argument)
            }
            continue
        }
        if (argument == "--git-path") {
            gitPath = commandArguments[index + 1]
            if (!gitPath)
                return invalidOperationArgument(command, json, "A path is required for --git-path.", "--git-path")
            index += 1
            continue
        }
        if (command == "test-mutation" && argument == "--value") {
            value = commandArguments[index + 1]
            if (value == undefined)
                break
            index += 1
            continue
        }
        if (command == "test-mutation" && argument == "--hold-after-intent-ms" && process.env.LANEWAY_ENABLE_TEST_COMMANDS == "1") {
            let value = commandArguments[index + 1]
            let parsedValue = Number(value)
            if (value == undefined || !/^\d+$/.test(value) || !Number.isSafeInteger(parsedValue))
                return invalidOperationArgument(command, json, `Invalid hold duration "${value ?? ""}".`, "--hold-after-intent-ms")
            holdAfterIntentMs = parsedValue
            index += 1
            continue
        }
        if (
            (command == "test-mutation" || command == "worktree" || command == "local" || command == "local-transfer" || command == "conflict"
                || command == "pull" || command == "edit" || command == "undo"
                || command == "redo" || command == "recover")
            && argument == "--crash-after"
            && process.env.LANEWAY_ENABLE_TEST_COMMANDS == "1"
        ) {
            let phase = commandArguments[index + 1]
            let phases: readonly JournalPhase[] = crashPhases
            if (!phase || !phases.includes(phase as JournalPhase))
                return invalidOperationArgument(command, json, `Invalid journal phase "${phase ?? ""}".`, "--crash-after")
            crashAfter = phase as JournalPhase
            index += 1
            continue
        }

        return invalidOperationArgument(command, json, `Unknown option "${argument}" for ${command}.`, argument)
    }

    if (command == "test-mutation" && value == undefined)
        return invalidOperationArgument(command, json, "A value is required for --value.", "--value")
    if (command == "conflict" && !conflictRequest)
        return invalidOperationArgument(command, json, "A conflict request is required.", "--request")
    if (command == "pull" && !pullRequest)
        return invalidOperationArgument(command, json, "A pull request is required.", "--request")
    if (command == "fetch" && !fetchRequest)
        return invalidOperationArgument(command, json, "A fetch request is required.", "--request")
    if (command == "publish" && !publishRequest)
        return invalidOperationArgument(command, json, "A publish request is required.", "--request")
    if (command == "edit" && !editRequest)
        return invalidOperationArgument(command, json, "A Historical Edit request is required.", "--request")
    if (command == "worktree" && !request)
        return invalidOperationArgument(command, json, "A worktree request is required.", "--request")
    if ((command == "local" || command == "local-preview" || command == "local-transfer") && !localRequest)
        return invalidOperationArgument(command, json, "A local operation request is required.", "--request")
    if (command == "local-transfer" && localRequest?.action != "compose" && localRequest?.action != "reword")
        return invalidOperationArgument(command, json, "Choose a change transfer.", "--request")

    return {
        ok: true,
        json,
        gitPath,
        opened,
        command: command == "conflict"
            ? { command, request: conflictRequest!, noWait, crashAfter }
            : command == "edit"
            ? { command, request: editRequest!, noWait, crashAfter }
            : command == "pull"
            ? { command, request: pullRequest!, noWait, crashAfter, graphOptions: () => ({ authorIdentities: { secondary: [] }, remotePatterns: [] }) }
            : command == "fetch"
            ? { command, request: fetchRequest!, noWait, graphOptions: () => ({ authorIdentities: { secondary: [] }, remotePatterns: [] }) }
            : command == "publish"
            ? { command, request: publishRequest!, noWait, graphOptions: () => ({ authorIdentities: { secondary: [] }, remotePatterns: [] }) }
            : command == "local" || command == "local-preview" || command == "local-transfer"
            ? { command, request: localRequest!, token, noWait, crashAfter }
            : command == "worktree"
            ? { command, request: request!, token, noWait, crashAfter }
            : command == "test-mutation"
            ? { command, value: value!, noWait, crashAfter, holdAfterIntentMs }
            : command == "undo" || command == "redo"
            ? { command, noWait, crashAfter, ...(command == "undo" ? { worktreeBasename } : {}) }
            : command == "recover"
            ? { command, noWait, request: recoveryRequest, crashAfter }
            : { command, noWait },
    }
}

function invalidOperationArgument(command: string, json: boolean, message: string, argument: string): ParsedOperationArguments {
    return {
        ok: false,
        json,
        error: {
            type: "error",
            code: "usage.invalid-argument",
            message,
            details: { command, argument },
        },
    }
}
