import { defaultWorkspacePath } from "@laneway/settings"
import { app, BrowserWindow, ipcMain, Menu, net, safeStorage } from "electron"
import { resolve } from "node:path"
import { closeAgents } from "./ai-provider"
import { CommitDrafts } from "./commit-drafts"
import { inspectEngine, resolveEnginePath } from "./engine"
import { GitHub, githubEndpoints } from "./github"
import { GitHubAccount } from "./github-account"
import type { GitHubFetch } from "./github-api"
import { registerGitHubHandlers } from "./ipc/github-ipc"
import { registerInspectionHandlers } from "./ipc/inspection-ipc"
import { registerMarkdownHandlers } from "./ipc/markdown-ipc"
import { registerOperationHandlers } from "./ipc/operation-ipc"
import { registerRepositoryHandlers } from "./ipc/repository-ipc"
import { registerTourHandlers } from "./ipc/tour-ipc"
import { OpenRepositories } from "./repositories"
import { OpenedTours } from "./tours"
import { readyUpdate, registerUpdates } from "./updates"
import { createWindow, resource } from "./window"
import { WorkspaceManager } from "./workspace-manager"

let workspacePath = resolve(app.getAppPath(), "..")

let enginePath = resolveEnginePath({
    override: process.env.LANEWAY_ENGINE_PATH,
    isPackaged: app.isPackaged,
    applicationPath: process.execPath,
    workspacePath,
})

let repositories = new OpenRepositories(process.env.LANEWAY_SETTINGS_PATH)

repositories.changed = repositoryId => {
    for (let window of BrowserWindow.getAllWindows()) {
        if (!window.webContents.isDestroyed())
            window.webContents.send("repository:changed", { repositoryId })
    }
}

let workspace = new WorkspaceManager(repositories, process.env.LANEWAY_WORKSPACE_PATH ?? defaultWorkspacePath())

let commitDrafts = new CommitDrafts(resolve(app.getPath("userData"), "commit-drafts.json"))

// Requests to GitHub carry only the sign-in's token, never the window's cookies.
let githubFetch: GitHubFetch = (url, init) => net.fetch(url, { ...init, credentials: "omit" })

let github = new GitHub(
    new GitHubAccount({
        path: resolve(app.getPath("userData"), "github.json"),
        endpoints: githubEndpoints(app.isPackaged, process.env),
        fetch: githubFetch,
        vault: {
            // Without a keyring, Linux only obscures what it's given, which keeps nothing secret.
            available: () => safeStorage.isEncryptionAvailable() && !(process.platform == "linux" && safeStorage.getSelectedStorageBackend() == "basic_text"),
            encrypt: token => safeStorage.encryptString(token),
            decrypt: kept => safeStorage.decryptString(Buffer.from(kept)),
        },
    }),
    repositories,
    githubFetch,
)

let engineStatus:
    | { state: "ready"; path: string; name: "lane"; version: string }
    | { state: "error"; path: string; error: string }

// Overlay scrollbars leave rows flush with the column edge; disabling their fade keeps the thumbs easy to grab.
app.commandLine.appendSwitch("enable-features", "OverlayScrollbar:mode/overlay")

app.commandLine.appendSwitch("disable-features", "ScrollbarAnimations")

// The installer's shortcuts carry the app's id, so the taskbar groups and pins the window with them.
if (app.isPackaged)
    app.setAppUserModelId("com.soxtoby.laneway")

let singleInstance = app.requestSingleInstanceLock()

if (!singleInstance)
    app.quit()

void app.whenReady().then(async () => {
    await inspectEngineAtStartup()
    await workspace.load()
    registerHandlers()
    Menu.setApplicationMenu(null)
    app.dock?.setIcon(resource("icon.png"))
    createWindow(await repositories.appearance())
})

app.on("second-instance", () => {
    let window = BrowserWindow.getAllWindows()[0]
    if (window?.isMinimized())
        window.restore()
    window?.focus()
})

let workspaceFlushed = false

app.on("before-quit", event => {
    if (workspaceFlushed)
        return
    event.preventDefault()
    void Promise.all([workspace.flush(), closeAgents()]).finally(() => {
        workspaceFlushed = true
        app.quit()
    })
})

app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length == 0)
        void repositories.appearance().then(createWindow)
})

app.on("window-all-closed", () => {
    if (process.platform != "darwin")
        app.quit()
})

async function inspectEngineAtStartup() {
    try {
        engineStatus = { state: "ready", ...await inspectEngine(enginePath) }
    } catch (error) {
        engineStatus = {
            state: "error",
            path: enginePath,
            error: error instanceof Error ? error.message : String(error),
        }
    }
}

function registerHandlers() {
    registerOperationHandlers(repositories, enginePath, commitDrafts)
    registerInspectionHandlers(repositories, enginePath)
    registerMarkdownHandlers()
    registerTourHandlers(
        new OpenedTours(repositoryId => {
            let { mainWorktree, git } = repositories.worktreeRepository(repositoryId).descriptor
            return { root: mainWorktree, git: git.path }
        }),
        workspace,
        repositories,
    )
    ipcMain.handle("app:state", async () => ({
        workspace: await workspace.refreshAvailability(),
        settings: await repositories.applicationSettings(),
        github: await github.account.state(),
        appearance: await repositories.appearance(),
        fileListView: await repositories.fileListView(),
        showCommitAges: await repositories.showCommitAges(),
        graphWidth: await repositories.graphWidth(),
        pullRequestsWidth: await repositories.pullRequestsWidth(),
        engine: engineStatus,
        platform: process.platform,
        update: readyUpdate(),
    }))

    registerRepositoryHandlers(repositories, workspace)
    registerGitHubHandlers(github, repositories)
    registerUpdates()
}
