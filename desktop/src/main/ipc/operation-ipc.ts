import { isText, normalize, previewWorktree, readRegisteredWorktrees } from "@laneway/git"
import { isImmediateLocal, isRewriteRequest } from "@laneway/shared"
import { CommitDraftSchema, type ConflictActionResult, ConflictRequestSchema, DiscardRequestSchema, type DiscardResult, type DiscardUndoResult, type FetchActionResult, FetchRequestSchema, type FetchResult, type GitLockfileRemovalResult, type HistoricalEditActionResult, HistoricalEditRequestSchema, type LocalActionResult, LocalRequestSchema, type PublishActionResult, type PublishProgress, type PublishRequest, PublishRequestSchema, type PullActionResult, type PullProgress, PullRequestSchema, type RecoveryActionResult, RecoveryRequestSchema, type WorktreeActionResult, type WorktreePreviewResult, WorktreeRequestSchema } from "@laneway/shared"
import { ipcMain, type WebContents } from "electron"
import { mkdtemp, rm, rmdir, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { CommitDrafts } from "../commit-drafts"
import { generateCommitMessage } from "../commit-message"
import { WorkingDiscards } from "../discard"
import { type EngineCommandResult, runDesktopOperation, runRepositoryCommand } from "../engine"
import { removeGitLockfiles } from "../git-lockfiles"
import { runPublish } from "../publish"
import type { OpenRepositories } from "../repositories"

export function registerOperationHandlers(repositories: OpenRepositories, enginePath: string, commitDrafts: CommitDrafts) {
    let draftWorktrees = new Map<string, string>()
    let conflictInspections = new Map<string, ConflictActionResult>()
    // One Pull latest per repository; cancellation stops at the next safe boundary.
    let activePulls = new Map<string, { cancel(): void }>()
    // One background fetch per repository. Pull latest fetches the same remotes, so it waits for one under way.
    let activeFetches = new Map<string, Promise<FetchActionResult>>()
    // One Publish per repository; reading plans goes on alongside.
    let activePublishes = new Set<string>()
    let discards = new WorkingDiscards(repositoryId => repositories.worktreeRepository(repositoryId))
    registerConflictHandlers()
    registerPullHandlers()
    registerFetchHandlers()
    registerPublishHandlers()
    registerLocalHandlers()
    registerDiscardHandlers()
    registerWorktreeHandlers()
    registerHistoricalEditHandlers()
    registerLockfileHandlers()

    // Discards bypass the engine: they are renames plus one Git call, and stay outside the Operation History.
    function registerDiscardHandlers() {
        ipcMain.handle("discard:apply", async (_event, repositoryId: unknown, value: unknown): Promise<DiscardResult> => {
            try {
                if (typeof repositoryId != "string")
                    throw new Error("Choose a repository.")
                return await discards.apply(repositoryId, DiscardRequestSchema.parse(value))
            } catch (error) {
                return { ok: false, error: { message: error instanceof Error ? error.message : String(error) } }
            }
        })

        ipcMain.handle("discard:undo", async (_event, repositoryId: unknown, id: unknown): Promise<DiscardUndoResult> => {
            if (typeof repositoryId != "string" || typeof id != "string")
                return { ok: false, error: { message: "Choose a discard to undo." } }
            return discards.undo(repositoryId, id)
        })

        ipcMain.handle("discard:settle", async (_event, repositoryId: unknown, id: unknown) => {
            if (typeof repositoryId == "string" && typeof id == "string")
                await discards.settle(repositoryId, id)
        })
    }

    function registerConflictHandlers() {
        ipcMain.handle("conflict:content", async (_event, repositoryId: unknown, object: unknown): Promise<string | null> => {
            if (typeof repositoryId != "string" || typeof object != "string" || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(object))
                throw new Error("Choose a valid conflict file object.")

            let repository = repositories.worktreeRepository(repositoryId)
            let bytes = await repository.command(repository.descriptor.mainWorktree, ["cat-file", "blob", object])
            return bytes.length <= 2_000_000 && isText(bytes) ? bytes.toString() : null
        })

        ipcMain.handle("conflict:operation", async (_event, repositoryId: unknown, value: unknown): Promise<ConflictActionResult> => {
            let requestDirectory: string | undefined
            try {
                if (typeof repositoryId != "string")
                    throw new Error("Choose a repository.")

                let request = ConflictRequestSchema.parse(value)
                let repository = repositories.worktreeRepository(repositoryId)
                let inspectionVersion = async () =>
                    (await repository.command(repository.descriptor.mainWorktree, [
                        "for-each-ref",
                        "--format=%(refname) %(objectname)",
                        "refs/laneway/conflicts/current",
                        ...(request.action == "inspect" ? [`refs/laneway/conflict-candidates/${request.subject}/`] : []),
                    ])).toString()
                let version = request.action == "inspect" ? await inspectionVersion() : undefined
                let cacheKey = JSON.stringify([repository.descriptor.commonDirectory, request, version])

                let cached = version != undefined ? conflictInspections.get(cacheKey) : undefined
                if (cached)
                    return cached
                else {
                    let requestArgs = ["--request", JSON.stringify(request)]
                    if (request.action == "edit") {
                        requestDirectory = await mkdtemp(join(tmpdir(), "laneway-conflict-request-"))
                        let requestPath = join(requestDirectory, "request.json")
                        await writeFile(requestPath, JSON.stringify(request))
                        requestArgs = ["--request-file", requestPath]
                    }

                    let output = await runRepositoryCommand(repository.descriptor, {
                        enginePath,
                        args: ["conflict", ...requestArgs],
                    }).result
                    let result = output.messages.find(message => message.type == "result" && message.command == "conflict")
                    if (output.exitCode || !result || result.type != "result" || result.command != "conflict")
                        throw new Error(output.messages.find(message => message.type == "error")?.message ?? output.diagnostics ?? "Conflict operation failed.")

                    let response: ConflictActionResult = { ok: true, result }
                    if (version != undefined && version == await inspectionVersion()) {
                        conflictInspections.set(cacheKey, response)
                        if (conflictInspections.size > 16)
                            conflictInspections.delete(conflictInspections.keys().next().value!)
                    }

                    return response
                }
            } catch (error) {
                return { ok: false, error: { message: error instanceof Error ? error.message : String(error) } }
            } finally {
                if (requestDirectory) {
                    await rm(join(requestDirectory, "request.json"), { force: true })
                    await rmdir(requestDirectory)
                }
            }
        })
    }

    function registerPullHandlers() {
        ipcMain.handle("pull:latest", async (event, repositoryId: unknown, value: unknown): Promise<PullActionResult> => {
            try {
                if (typeof repositoryId != "string")
                    throw new Error("Choose a repository.")
                if (activePulls.has(repositoryId))
                    throw new Error("Pull latest is already running for this repository.")

                let request = PullRequestSchema.parse(value)
                let repository = repositories.worktreeRepository(repositoryId)
                let sender = event.sender
                let cancelled = false
                activePulls.set(repositoryId, { cancel: () => cancelled = true })

                try {
                    await activeFetches.get(repositoryId)
                    if (cancelled) {
                        return {
                            ok: true,
                            result: {
                                type: "result",
                                command: "pull",
                                status: "cancelled",
                                message: "Pull cancelled before any local changes.",
                                fetches: [],
                                stacks: [],
                            },
                        }
                    }
                    let engine = runRepositoryCommand(repository.descriptor, {
                        enginePath,
                        args: ["pull", "--request", JSON.stringify(request)],
                        onMessage: message => {
                            if (message.type == "progress" && !sender.isDestroyed()) {
                                let progress: PullProgress = { repositoryId, message: message.message, completed: message.completed, total: message.total }
                                sender.send("pull:progress", progress)
                            }
                        },
                    })
                    activePulls.set(repositoryId, engine)
                    return pullResponse(await engine.result)
                } finally {
                    activePulls.delete(repositoryId)
                }
            } catch (error) {
                return { ok: false, error: { message: error instanceof Error ? error.message : String(error) } }
            }
        })

        ipcMain.handle("pull:cancel", (_event, repositoryId: unknown) => {
            let active = typeof repositoryId == "string" ? activePulls.get(repositoryId) : undefined
            active?.cancel()
            return Boolean(active)
        })
    }

    function registerFetchHandlers() {
        ipcMain.handle("fetch:latest", (_event, repositoryId: unknown, value: unknown): Promise<FetchActionResult> => {
            if (typeof repositoryId != "string")
                return Promise.resolve({ ok: false, error: { message: "Choose a repository." } })
            // A pull fetches for itself.
            if (activePulls.has(repositoryId)) {
                let result: FetchResult = {
                    type: "result",
                    command: "fetch",
                    status: "cancelled",
                    message: "Pull latest is fetching.",
                    fetches: [],
                    fastForwarded: [],
                }
                return Promise.resolve({ ok: true, result })
            }
            let fetching = activeFetches.get(repositoryId)
            if (!fetching) {
                fetching = fetchLatest(repositoryId, value).finally(() => activeFetches.delete(repositoryId))
                activeFetches.set(repositoryId, fetching)
            }
            return fetching
        })
    }

    async function fetchLatest(repositoryId: string, value: unknown): Promise<FetchActionResult> {
        try {
            let request = FetchRequestSchema.parse(value)
            let repository = repositories.worktreeRepository(repositoryId)
            let main = repository.descriptor.mainWorktree
            // Nobody is there to answer a prompt, so Git, its credential manager, and ssh fail instead of asking, unless
            // the user chose how ssh runs.
            let ownSsh = process.env.GIT_SSH_COMMAND || process.env.GIT_SSH || (await repository.run(main, ["config", "core.sshCommand"])).exitCode == 0
            let output = await runRepositoryCommand(repository.descriptor, {
                enginePath,
                args: ["fetch", "--request", JSON.stringify(request)],
                env: { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", ...(ownSsh ? {} : { GIT_SSH_COMMAND: "ssh -o BatchMode=yes" }) },
            }).result
            let result = output.messages.find(message => message.type == "result" && message.command == "fetch")
            if (result?.type == "result" && result.command == "fetch")
                return { ok: true, result }
            throw new Error(output.messages.find(message => message.type == "error")?.message ?? (output.diagnostics || "Fetching failed."))
        } catch (error) {
            return { ok: false, error: { message: error instanceof Error ? error.message : String(error) } }
        }
    }

    function pullResponse(output: EngineCommandResult): PullActionResult {
        let result = output.messages.find(message => message.type == "result" && message.command == "pull")
        let cancelled = output.messages.find(message => message.type == "cancelled")

        if (result?.type == "result" && result.command == "pull")
            return { ok: true, result }
        else if (cancelled) {
            return {
                ok: true,
                result: { type: "result", command: "pull", status: "cancelled", message: cancelled.message, fetches: [], stacks: [] },
            }
        } else {
            throw new Error(output.messages.find(message => message.type == "error")?.message ?? output.diagnostics ?? "Pull latest failed.")
        }
    }

    // Publish stays outside Operation History and takes the mutation lock only briefly, to retain its receipt's
    // commits, so it never blocks local operations for long.
    function registerPublishHandlers() {
        ipcMain.handle("publish:run", async (event, repositoryId: unknown, value: unknown): Promise<PublishActionResult> => {
            try {
                if (typeof repositoryId != "string")
                    throw new Error("Choose a repository.")
                let request = PublishRequestSchema.parse(value)
                if (request.action == "plan" || request.action == "plans")
                    return await publish(event.sender, repositoryId, request)
                if (activePublishes.has(repositoryId))
                    throw new Error("A publish is already running for this repository.")

                activePublishes.add(repositoryId)
                try {
                    return await publish(event.sender, repositoryId, request)
                } finally {
                    activePublishes.delete(repositoryId)
                }
            } catch (error) {
                return { ok: false, error: { message: error instanceof Error ? error.message : String(error) } }
            }
        })
    }

    function publish(sender: WebContents, repositoryId: string, request: PublishRequest) {
        return runPublish(enginePath, repositories.worktreeRepository(repositoryId).descriptor, request, progress => {
            if (!sender.isDestroyed())
                sender.send("publish:progress", { repositoryId, ...progress } satisfies PublishProgress)
        })
    }

    function registerLocalHandlers() {
        ipcMain.handle("local:operation", async (_event, repositoryId: unknown, value: unknown, token: unknown): Promise<LocalActionResult> => {
            let requestDirectory: string | undefined
            try {
                if (typeof repositoryId != "string" || (token !== undefined && typeof token != "string"))
                    throw new Error("Choose a repository operation.")

                let request = LocalRequestSchema.parse(value)
                let repository = repositories.worktreeRepository(repositoryId)
                let requestArgs = ["--request", JSON.stringify(request)]
                if (isRewriteRequest(request)) {
                    requestDirectory = await mkdtemp(join(tmpdir(), "laneway-composition-request-"))
                    let requestPath = join(requestDirectory, "request.json")
                    await writeFile(requestPath, JSON.stringify(request))
                    requestArgs = ["--request-file", requestPath]
                }

                let output = request.action == "stage" && request.files?.length && !token || request.action == "commit" || request.action == "commit-info"
                        || request.action == "stash-create"
                    ? await runDesktopOperation(enginePath, repository.descriptor, request, token).result
                    : await runRepositoryCommand(repository.descriptor, {
                        enginePath,
                        args: [
                            token || isImmediateLocal(request)
                                ? "local"
                                : isRewriteRequest(request)
                                ? "local-transfer"
                                : "local-preview",
                            ...requestArgs,
                            ...(token ? ["--expected", token] : []),
                        ],
                    }).result
                let result = output.messages.find(message => message.type == "result" && (message.command == "local" || message.command == "local-preview"))
                let failure = output.messages.find(message => message.type == "error")
                if (failure)
                    return { ok: false, error: { code: failure.code, message: failure.message } }
                else if (!result || !("status" in result) || !(result.command == "local" || result.command == "local-preview"))
                    throw new Error(output.messages.find(message => message.type == "error")?.message ?? output.diagnostics ?? "Local operation failed.")
                else
                    return { ok: true, result }
            } catch (error) {
                return { ok: false, error: { message: error instanceof Error ? error.message : String(error) } }
            } finally {
                if (requestDirectory) {
                    await rm(join(requestDirectory, "request.json"), { force: true })
                    await rmdir(requestDirectory)
                }
            }
        })

        ipcMain.handle("commit:generate", async (_event, repositoryId: unknown, path: unknown, token: unknown, amend: unknown, provider: unknown) => {
            if (typeof repositoryId != "string" || typeof path != "string" || !path || typeof token != "string" || !token || typeof amend != "boolean")
                throw new Error("Review Working Changes before generating a message.")
            let { ai } = await repositories.applicationSettings()
            if (!ai || provider != ai.provider)
                throw new Error("Check your AI provider in Settings.")
            return generateCommitMessage(enginePath, repositories.worktreeRepository(repositoryId), path, token, amend, ai)
        })

        ipcMain.handle("commit:draft", async (_event, repositoryId: unknown, path: unknown, value: unknown) => {
            if (typeof repositoryId != "string" || typeof path != "string")
                throw new Error("Choose a worktree.")

            let repository = repositories.worktreeRepository(repositoryId)
            let key = JSON.stringify([repositoryId, normalize(path)])
            if (value === undefined || !draftWorktrees.has(key)) {
                let worktree = (await readRegisteredWorktrees(repository)).find(item => normalize(item.path) == normalize(path))
                if (!worktree)
                    throw new Error("The worktree is no longer registered.")
                draftWorktrees.set(key, worktree.id)
            }

            if (value === undefined)
                return commitDrafts.read(repositoryId, draftWorktrees.get(key)!)
            else
                await commitDrafts.write(repositoryId, draftWorktrees.get(key)!, CommitDraftSchema.parse(value))
        })
    }

    // Apply is an ordinary compose request through local:operation; this carries entering, returning, and restarting.
    function registerHistoricalEditHandlers() {
        ipcMain.handle("edit:operation", async (_event, repositoryId: unknown, value: unknown): Promise<HistoricalEditActionResult> => {
            try {
                if (typeof repositoryId != "string")
                    throw new Error("Choose a repository.")

                let request = HistoricalEditRequestSchema.parse(value)
                let repository = repositories.worktreeRepository(repositoryId)
                let output = await runRepositoryCommand(repository.descriptor, {
                    enginePath,
                    args: ["edit", "--request", JSON.stringify(request)],
                }).result
                let result = output.messages.find(message => message.type == "result" && message.command == "edit")
                if (output.exitCode || !result || result.type != "result" || result.command != "edit")
                    throw new Error(output.messages.find(message => message.type == "error")?.message ?? (output.diagnostics || "Historical Edit failed."))

                return { ok: true, result }
            } catch (error) {
                return { ok: false, error: { message: error instanceof Error ? error.message : String(error) } }
            }
        })
    }

    function registerWorktreeHandlers() {
        ipcMain.handle("worktree:recover", async (_event, repositoryId: unknown, value: unknown): Promise<RecoveryActionResult> => {
            try {
                if (typeof repositoryId != "string")
                    throw new Error("Choose a repository.")

                let request = RecoveryRequestSchema.parse(value)
                let repository = repositories.worktreeRepository(repositoryId)
                let output = await runRepositoryCommand(repository.descriptor, {
                    enginePath,
                    args: ["recover", "--request", JSON.stringify(request)],
                }).result
                let result = output.messages.find(message => message.type == "result" && message.command == "recover")
                if (output.exitCode || !result || result.command != "recover")
                    throw new Error(output.messages.find(message => message.type == "error")?.message ?? "Worktree recovery failed.")

                return { ok: true, backupPath: result.backupPath }
            } catch (error) {
                return { ok: false, error: { message: error instanceof Error ? error.message : String(error) } }
            }
        })

        ipcMain.handle("worktree:preview", async (_event, repositoryId: unknown, value: unknown): Promise<WorktreePreviewResult> => {
            try {
                if (typeof repositoryId != "string")
                    throw new Error("Choose a repository.")
                return { ok: true, preview: await previewWorktree(repositories.worktreeRepository(repositoryId), WorktreeRequestSchema.parse(value)) }
            } catch (error) {
                return { ok: false, error: { message: error instanceof Error ? error.message : String(error) } }
            }
        })

        ipcMain.handle("worktree:execute", async (_event, repositoryId: unknown, value: unknown, token: unknown): Promise<WorktreeActionResult> => {
            try {
                let request = WorktreeRequestSchema.parse(value)
                // A checkout runs without asking, so the engine reviews it as it starts; anything else runs as reviewed.
                let unreviewed = token == undefined && (request.action == "switch" || request.action == "create")
                if (typeof repositoryId != "string" || typeof token != "string" && !unreviewed)
                    throw new Error("Review this worktree operation first.")

                let repository = repositories.worktreeRepository(repositoryId)
                let result = await runRepositoryCommand(repository.descriptor, {
                    enginePath,
                    args: ["worktree", "--request", JSON.stringify(request), ...typeof token == "string" ? ["--expected", token] : []],
                }).result
                if (result.exitCode)
                    throw new Error(result.messages.find(message => message.type == "error")?.message ?? result.diagnostics)

                let worktree = result.messages.find(message => message.type == "result" && message.command == "worktree")
                return { ok: true, createdPath: worktree?.createdPath }
            } catch (error) {
                return { ok: false, error: { message: error instanceof Error ? error.message : String(error) } }
            }
        })

        ipcMain.handle("worktree:history", async (_event, repositoryId: unknown, action: unknown, basename: unknown): Promise<WorktreeActionResult> => {
            try {
                if (typeof repositoryId != "string" || typeof action != "string" || (action != "undo" && action != "redo"))
                    throw new Error("Choose undo or redo.")

                let repository = repositories.worktreeRepository(repositoryId)
                let result = action == "undo" && typeof basename == "string"
                    ? await runRepositoryCommand(repository.descriptor, { enginePath, args: [action, "--worktree-basename", basename] }).result
                    : await runDesktopOperation(enginePath, repository.descriptor, { action }).result
                if (result.exitCode)
                    throw new Error(result.messages.find(message => message.type == "error")?.message ?? result.diagnostics)

                let transition = result.messages.find(message => message.type == "result" && message.command == action)
                if (transition?.type == "result" && (transition.command == "undo" || transition.command == "redo"))
                    return { ok: true, indexWorktree: transition.indexWorktree, indexPaths: transition.indexPaths, operationId: transition.operation?.id }
                return { ok: true }
            } catch (error) {
                return { ok: false, error: { message: error instanceof Error ? error.message : String(error) } }
            }
        })
    }

    // A failure Git lockfiles caused names them, and the user removes those they judge left behind.
    function registerLockfileHandlers() {
        ipcMain.handle("git:remove-lockfiles", async (_event, gitDirectory: unknown, lockfiles: unknown): Promise<GitLockfileRemovalResult> => {
            try {
                if (typeof gitDirectory != "string" || !Array.isArray(lockfiles) || !lockfiles.every(path => typeof path == "string"))
                    throw new Error("Choose the lockfiles to remove.")
                await removeGitLockfiles(repositories.list().map(repository => repository.commonDirectory), gitDirectory, lockfiles)
                return { ok: true }
            } catch (error) {
                return { ok: false, error: { message: error instanceof Error ? error.message : String(error) } }
            }
        })
    }
}
