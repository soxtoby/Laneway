import { isLikelyCloneSource } from "@laneway/git"
import { type AuthorIdentitySettings, type EntryDefaults, type EntryResult, FileListViewSchema, openFolderScriptId, type ScriptRunResult, type Workspace } from "@laneway/shared"
import { AISettingsSchema, AutoSnoozeDaysSchema, RepositoryActivitySchema } from "@laneway/shared"
import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from "electron"
import { readAIOptions } from "../ai-provider"
import { EntryQueue } from "../entry-queue"
import type { OpenRepositories } from "../repositories"
import { entryError } from "../repositories"
import { listRepositoryImages, readIconImage } from "../repository-icons"
import { isDirectory, runScript } from "../scripts"
import { applyNativeTheme } from "../window"
import { titleBarOverlay } from "../window-colors"
import type { WorkspaceManager } from "../workspace-manager"

export function registerRepositoryHandlers(repositories: OpenRepositories, workspace: WorkspaceManager) {
    let entryQueue = new EntryQueue<EntryResult>(cancelledEntry)
    registerEntryHandlers()
    registerWorkspaceHandlers()
    registerSettingsHandlers()
    registerScriptHandlers()

    function registerEntryHandlers() {
        ipcMain.handle("entry:defaults", async (_event, request: { form?: unknown }) => {
            let parent = workspace.repositoryOpenDefaultPath() ?? app.getPath("documents")
            if (request?.form != "clone")
                return { parent } satisfies EntryDefaults
            let text = (await clipboard.readText()).trim()
            return { parent, ...(isLikelyCloneSource(text) ? { source: text } : {}) } satisfies EntryDefaults
        })

        ipcMain.handle("entry:open", async event => {
            let selection = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender)!, {
                title: "Open repository root",
                defaultPath: workspace.repositoryOpenDefaultPath(),
                buttonLabel: "Open repository",
                properties: ["openDirectory", "dontAddToRecent"],
            })
            if (selection.canceled || !selection.filePaths[0])
                return { ok: false, error: { code: "git.cancelled", message: "Open cancelled." } } satisfies EntryResult

            return performEntry(() => workspace.open(selection.filePaths[0]))
        })

        ipcMain.handle("entry:choose-directory", async (event, request: { defaultPath?: unknown }) => {
            let selection = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender)!, {
                title: "Choose directory",
                defaultPath: typeof request?.defaultPath == "string" ? request.defaultPath : undefined,
                buttonLabel: "Choose directory",
                properties: ["openDirectory", "createDirectory", "dontAddToRecent"],
            })
            return selection.canceled ? undefined : selection.filePaths[0]
        })

        ipcMain.handle("entry:suggest-clone", (_event, request: { source?: unknown }) => {
            if (typeof request?.source != "string")
                return ""
            return repositories.suggestedCloneDirectoryName(request.source)
        })

        ipcMain.handle("entry:initialize", (_event, request: { parent?: unknown; name?: unknown; initialBranch?: unknown }) => {
            if (typeof request?.parent != "string" || request.parent.trim() == "")
                return { ok: false, error: { code: "git.command-failed", message: "Choose a parent directory for the repository." } } satisfies EntryResult
            if (typeof request.name != "string" || request.name.trim() == "")
                return { ok: false, error: { code: "git.command-failed", message: "Enter a directory name for the repository." } } satisfies EntryResult
            if (request.initialBranch != undefined && typeof request.initialBranch != "string")
                return { ok: false, error: { code: "git.command-failed", message: "The initial branch must be text." } } satisfies EntryResult

            let parent = request.parent.trim()
            let name = request.name.trim()
            let initialBranch = typeof request.initialBranch == "string" && request.initialBranch.trim() ? request.initialBranch.trim() : undefined
            return performEntry(async () => workspace.add(await repositories.initialize(parent, name, initialBranch)))
        })

        ipcMain.handle("entry:clone", async (event, request: { source?: unknown; parent?: unknown; name?: unknown }) => {
            if (typeof request?.source != "string" || request.source.trim() == "")
                return { ok: false, error: { code: "git.command-failed", message: "Enter a repository source to clone." } } satisfies EntryResult
            if (typeof request.parent != "string" || request.parent.trim() == "")
                return { ok: false, error: { code: "git.command-failed", message: "Choose a parent directory for the clone." } } satisfies EntryResult
            if (typeof request.name != "string" || request.name.trim() == "")
                return { ok: false, error: { code: "git.command-failed", message: "Enter a directory name for the clone." } } satisfies EntryResult

            let source = request.source
            let parent = request.parent.trim()
            let name = request.name.trim()
            return entryQueue.enqueue(async setCancel => {
                try {
                    let sender = event.sender
                    let clone = await repositories.startClone({
                        source,
                        parent,
                        name,
                        onProgress: message => {
                            if (!sender.isDestroyed())
                                sender.send("entry:progress", { message })
                        },
                    })
                    setCancel(clone.cancel)
                    return { ok: true, workspace: await workspace.add(await clone.result) } satisfies EntryResult
                } catch (error) {
                    return { ok: false, error: entryError(error) } satisfies EntryResult
                }
            })
        })

        ipcMain.handle("entry:cancel", () => entryQueue.cancel())
    }

    function registerWorkspaceHandlers() {
        ipcMain.handle(
            "workspace:select",
            (_event, request: { id?: unknown }) => typeof request?.id == "string" ? workspace.select(request.id) : workspace.snapshot(),
        )
        ipcMain.handle(
            "workspace:close",
            (_event, request: { id?: unknown }) => typeof request?.id == "string" ? workspace.close(request.id) : workspace.snapshot(),
        )
        ipcMain.handle("workspace:update", (_event, request: { workspace?: unknown }) => {
            return workspace.update(request?.workspace)
        })
        ipcMain.handle("workspace:seen-changes", async (_event, request: { id?: unknown; version?: unknown }) => {
            if (typeof request?.id == "string" && typeof request.version == "string" && request.version)
                await workspace.markChangesSeen(request.id, request.version)
        })

        ipcMain.handle("workspace:activity", (_event, id: unknown, activity: unknown) => {
            if (typeof id == "string")
                return workspace.setRepositoryActivity(id, RepositoryActivitySchema.parse(activity))
        })
        ipcMain.handle("workspace:reset", () => workspace.reset())
        ipcMain.handle("icon:read", (_event, request: { path?: unknown }) => typeof request?.path == "string" ? readIconImage(request.path) : undefined)
        ipcMain.handle("icon:list", (_event, request: { repositoryId?: unknown }) => {
            let info = repositories.list().find(repository => repository.id == request?.repositoryId)
            return info ? listRepositoryImages(repositories.worktreeRepository(info.id), info.mainWorktree) : []
        })
        ipcMain.handle("workspace:locate", async (event, request: { id?: unknown; useAnyway?: unknown }) => {
            if (typeof request?.id != "string")
                return workspace.snapshot()

            let selection = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender)!, {
                title: "Locate repository root",
                buttonLabel: "Use repository",
                properties: ["openDirectory", "dontAddToRecent"],
            })
            if (selection.canceled || !selection.filePaths[0])
                return workspace.snapshot()

            try {
                return await workspace.locate(request.id, selection.filePaths[0], request.useAnyway === true)
            } catch (error) {
                if (request.useAnyway === true)
                    throw error

                let confirmation = await dialog.showMessageBox(BrowserWindow.fromWebContents(event.sender)!, {
                    type: "warning",
                    title: "Repository identity differs",
                    message: "The selected repository does not match the saved Workspace State.",
                    detail: "Its object format or saved object anchors differ. Use it anyway only if this is the relocated repository.",
                    buttons: ["Cancel", "Use anyway"],
                    defaultId: 0,
                    cancelId: 0,
                })
                return confirmation.response == 1 ? workspace.locate(request.id, selection.filePaths[0], true) : workspace.snapshot()
            }
        })
    }

    function registerSettingsHandlers() {
        ipcMain.handle("settings:choose-git", async event => {
            let selection = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender)!, {
                title: "Choose Git executable",
                buttonLabel: "Use this Git",
                properties: ["openFile", "dontAddToRecent"],
                filters: process.platform == "win32" ? [{ name: "Git executable", extensions: ["exe"] }] : undefined,
            })
            if (selection.canceled || !selection.filePaths[0])
                return repositories.applicationSettings()

            try {
                return await repositories.setGitOverride(selection.filePaths[0])
            } catch (error) {
                return { path: "", error: entryError(error) }
            }
        })

        ipcMain.handle("settings:use-path", async () => {
            try {
                return await repositories.setGitOverride()
            } catch (error) {
                return { path: "", error: entryError(error) }
            }
        })

        ipcMain.handle("settings:reset", () => repositories.resetSettings())
        ipcMain.handle("settings:auto-snooze-days", (_event, days: unknown) => repositories.setAutoSnoozeDays(AutoSnoozeDaysSchema.parse(days)))
        ipcMain.handle("settings:ai-options", (_event, value: unknown) => readAIOptions(AISettingsSchema.pick({ provider: true, model: true }).parse(value)))
        ipcMain.handle("settings:ai", (_event, value: unknown) => repositories.setAISettings(AISettingsSchema.optional().parse(value)))
        ipcMain.handle("settings:author-identities", (_event, request: AuthorIdentitySettings) => {
            let primary = typeof request?.primary == "string" && request.primary.trim() ? request.primary.trim() : undefined
            let secondary = Array.isArray(request?.secondary)
                ? [...new Set(request.secondary.filter(email => typeof email == "string").map(email => email.trim()).filter(Boolean))]
                : []
            return repositories.setAuthorIdentities({ primary, secondary })
        })

        ipcMain.handle(
            "settings:appearance",
            async (_event, request: { appearance?: unknown }) => {
                let appearance = await repositories.setAppearance(request?.appearance == "dark" ? "dark" : "light")
                applyNativeTheme(appearance)
                for (let window of BrowserWindow.getAllWindows())
                    window.setTitleBarOverlay?.(titleBarOverlay(appearance))
                return appearance
            },
        )
        ipcMain.handle("settings:file-list-view", (_event, request: { view?: unknown }) => {
            let view = FileListViewSchema.safeParse(request?.view)
            if (!view.success)
                throw new Error("Invalid file list view.")
            return repositories.setFileListView(view.data)
        })
        ipcMain.handle("settings:show-commit-ages", (_event, request: { shown?: unknown }) => repositories.setShowCommitAges(request?.shown != false))
        ipcMain.handle("settings:graph-width", (_event, request: { width?: unknown }) => {
            let width = request?.width
            if (typeof width != "number" || !Number.isFinite(width) || width <= 0)
                throw new Error("Invalid Branch Graph width.")
            return repositories.setGraphWidth(width)
        })
        ipcMain.handle("settings:open-file", async () => {
            let state = await repositories.applicationSettings()
            return shell.openPath(state.path)
        })
    }

    function registerScriptHandlers() {
        type Request = { repositoryId?: unknown; path?: unknown; scriptId?: unknown; file?: { path?: unknown; line?: unknown } }
        ipcMain.handle("script:run", async (_event, request: Request): Promise<ScriptRunResult> => {
            if (typeof request?.repositoryId != "string" || typeof request.path != "string" || typeof request.scriptId != "string")
                return { ok: false, message: "The script request is invalid." }
            if (request.scriptId != openFolderScriptId) {
                let script = workspace.script(request.repositoryId, request.scriptId)
                let { path, line } = request.file ?? {}
                if (line !== undefined && typeof line != "number")
                    return { ok: false, message: "The script request is invalid." }
                // A File Script's file is checked against the worktree where it runs.
                let file = typeof path == "string" ? { path, ...(typeof line == "number" ? { line } : {}) } : undefined
                return script ? runScript(script, request.path, file) : { ok: false, message: "The script is no longer saved." }
            }
            // Opening a file would run it, so only a directory opens.
            if (!await isDirectory(request.path))
                return { ok: false, message: `${request.path} is no longer a directory.` }
            let error = await shell.openPath(request.path)
            return error ? { ok: false, message: error } : { ok: true }
        })
    }

    async function performEntry(action: () => Promise<Workspace>): Promise<EntryResult> {
        return entryQueue.enqueue(async () => {
            try {
                return { ok: true, workspace: await action() }
            } catch (error) {
                return { ok: false, error: entryError(error) }
            }
        })
    }
}
function cancelledEntry(): EntryResult {
    return { ok: false, error: { code: "git.cancelled", message: "Repository entry cancelled." } }
}
