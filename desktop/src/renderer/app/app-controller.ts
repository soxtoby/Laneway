import type { Appearance, BranchHistoryCommit, FileListView, GitLockfileFailure, OpenRepository, RepositoryIdentity, Workspace, WorkspaceColumn } from "@laneway/shared"
import { defaultFileListView, findGitLockfileFailure } from "@laneway/shared"
import { createLocalBranches, type LocalBranches } from "../branch-graph/local-branches"
import { createWorktreeActions, type WorktreeActions } from "../branch-graph/worktree-actions"
import { type Composition, createComposition } from "../changes/composition"
import { undoWindowMs } from "../changes/discard"
import { createHistoricalEdits, type HistoricalEdits } from "../changes/historical-edit"
import { type ComparisonPicker, createComparisonPicker } from "../columns/comparison-picker"
import { type CommitComposer, createCommitComposer } from "../commits/commit-composer"
import { createReword, type Reword } from "../commits/reword"
import { orderedFiles } from "../inspection/file-list-view"
import { createInspection, type Inspection } from "../inspection/inspection"
import { type CommitUsers, createCommitUsers } from "../pull-requests/commit-users"
import { createGitHub, type GitHub } from "../pull-requests/github"
import { createPullRequests, type PullRequests } from "../pull-requests/pull-requests"
import { createRepositoryChanges, type RepositoryChanges } from "../repositories/repository-changes"
import { createRepositoryEntry, type RepositoryEntry } from "../repositories/repository-entry"
import { createRepositoryIdentityEditor, type RepositoryIdentityEditor } from "../repositories/repository-identity"
import { createRepositoryScripts, type RepositoryScriptsController } from "../scripts/repository-scripts"
import { createStashes, type Stashes } from "../stashes/stashes"
import { GitActivity } from "../state/git-activity"
import { errorMessage, type Notice } from "../state/notice"
import { createStore, type Store } from "../state/store"
import { type BackgroundFetch, createBackgroundFetch } from "../sync/background-fetch"
import { type BranchRebase, createBranchRebase } from "../sync/branch-rebase"
import { type Conflicts, createConflicts } from "../sync/conflicts"
import { createPublish, type Publish } from "../sync/publish"
import { createPullLatest, type PullLatest } from "../sync/pull-latest"
import { createTours, type Tours } from "../tours/tours"
import { type Avatars, createAvatars } from "../ui/avatar"
import { copyText } from "../ui/file-paths"
import { type BranchWorkspace, createBranchWorkspace } from "../workspace/branch-workspace"
import { createHistoryFeedback } from "../workspace/history-feedback"
import { graphStashes } from "../workspace/stash-columns"
import { workspaceGraph } from "../workspace/worktree-columns"
import { type CommandLens, createCommandLens, type LensResult } from "./command-lens"
import { createSettings, type SettingsController } from "./settings"

type Api = Window["laneway"]

export type AppSnapshot =
    | { status: "starting" }
    | { status: "failed"; error: string }
    | {
        status: "ready"
        appearance: Appearance
        workspace: Workspace
        /** Opening or selecting a repository is under way. */
        opening: boolean
        /** How every file list lays out and groups its files. */
        fileListView: FileListView
        /** Whether commit rows show when each commit was authored. */
        showCommitAges: boolean
        /** The Branch Graph's width, once resized; its default otherwise. */
        graphWidth?: number
        /** The Pull Requests Panel's width, once resized; its default otherwise. */
        pullRequestsWidth?: number
        /** Node's name for the operating system, which names its file manager. */
        platform: string
        /** The version of a newer Laneway, downloaded and waiting to install. */
        readyUpdate?: string
        notice?: Notice
    }

type Ready = Extract<AppSnapshot, { status: "ready" }>

export interface AppController extends Store<AppSnapshot> {
    readonly entry: RepositoryEntry
    readonly settingsController: SettingsController
    readonly identity: RepositoryIdentityEditor
    /** Each repository's scripts and those saved for every repository, run from worktree columns. */
    readonly scripts: RepositoryScriptsController
    /** The active repository's Workspace Columns. */
    readonly columns: BranchWorkspace
    /** The files and commits each column shows. */
    readonly inspection: Inspection
    /** Each open repository's Working Changes, and whether they changed since it last showed, for the repository panel. */
    readonly changes: RepositoryChanges
    /** Creating, renaming, and deleting local branches. */
    readonly branches: LocalBranches
    /** Worktree operations, and undoing and redoing the Operation History. */
    readonly worktrees: WorktreeActions
    /** Applying, moving, and dropping a stash from its Stash Column or its card. */
    readonly stashes: Stashes
    /** Rebasing branches from the Branch Graph. */
    readonly rebase: BranchRebase
    readonly comparisonPicker: ComparisonPicker
    readonly lens: CommandLens
    /** Each repository's Tour Columns. */
    readonly tours: Tours
    /** Laneway's sign-in to GitHub. */
    readonly github: GitHub
    /** Each repository's pull requests, read from GitHub once signed in. */
    readonly pullRequests: PullRequests
    /** Who on GitHub wrote the commits that show. */
    readonly commitUsers: CommitUsers
    /** The pictures of people on GitHub. */
    readonly avatars: Avatars
    /** Resolving conflicts that rewrites deferred. */
    readonly conflicts: Conflicts
    readonly pull: PullLatest
    /** Fetching the active repository in the background, outside its open stacks. */
    readonly fetching: BackgroundFetch
    /** Publishing a branch's stack from its header, which stays outside Operation History. */
    readonly publish: Publish
    /** Moving and copying files, commits, and branches between columns. */
    readonly composition: Composition
    /** Entering, returning from, and restarting each worktree's Historical Edit. */
    readonly edits: HistoricalEdits
    /** Loads the app state; also retries after a failed start. */
    start(): Promise<void>
    toggleAppearance(): Promise<void>
    /** Shows every file list in the new view at once; a failed save only loses it for the next start. */
    setFileListView(view: FileListView): Promise<void>
    /** Shows or hides every commit row's age at once; a failed save only loses it for the next start. */
    setShowCommitAges(shown: boolean): Promise<void>
    /** Sizes the Branch Graph in every repository at once; a failed save only loses it for the next start. */
    setGraphWidth(width: number): Promise<void>
    /** Sizes the Pull Requests Panel in every repository at once; a failed save only loses it for the next start. */
    setPullRequestsWidth(width: number): Promise<void>
    /** Commits and stashes a column's worktree; an operation refreshes the column, and the Branch Graph when it changed. */
    composer(repositoryId: string, columnId: string, path: string, blocked: boolean): CommitComposer
    /** Rewords a commit on a local branch; `close` runs once it is rewritten. */
    reword(repositoryId: string, branchRef: string, commit: BranchHistoryCommit, close: () => void): Reword
    openRepository(): Promise<void>
    selectRepository(id: string): Promise<void>
    /** Goes where a Command Lens result points: a repository, a branch in its Branch Graph, or a column command. */
    activateLensResult(result: LensResult): Promise<void>
    closeRepository(id: string): Promise<void>
    /** Asks for a directory, starting from `path`. */
    chooseDirectory(path?: string): Promise<string | undefined>
    /** Asks for a missing repository's new location. */
    locateRepository(id: string): Promise<void>
    /** Shows a repository's new name and icon at once, and saves them once changes pause. */
    customizeRepository(id: string, identity: RepositoryIdentity): void
    /** Takes every open repository's id in the new order. */
    reorderRepositories(ids: string[]): Promise<void>
    /** Replaces a Workspace State that can't be read with an empty one. */
    resetWorkspace(): Promise<void>
    /** Quits, installs the downloaded update, and starts the new version. */
    installUpdate(): void
    /** Removes the lockfiles a failure named, which the user judged left behind. */
    removeGitLockfiles(failure: GitLockfileFailure): Promise<void>
    /** Shows a notice in place of the current one; the returned function withdraws it if it is still showing. */
    notify(notice: Notice): () => void
    dismissNotice(notice: Notice): void
    dispose(): void
}

export function createAppController(api: Api): AppController {
    let store = createStore<AppSnapshot>({ status: "starting" })
    let identitySave: ReturnType<typeof setTimeout> | undefined
    let unsubscribe = [
        api.onRepositoryChanged(change => {
            if (ready()?.workspace.activeRepositoryId == change.repositoryId)
                void columns.refresh()
            else
                void changes.check(change.repositoryId)
        }),
        api.onEntryProgress(progress => entry.updateProgress(progress)),
        api.onUpdateReady(({ version }) => update({ readyUpdate: version })),
    ]

    function ready() {
        let snapshot = store.snapshot()
        return snapshot.status == "ready" ? snapshot : undefined
    }

    function update(change: Partial<Ready>) {
        let current = ready()
        if (current)
            store.publish({ ...current, ...change })
    }

    function activeRepository(workspace: Workspace): OpenRepository | undefined {
        return workspace.repositories.find(repository => repository.id == workspace.activeRepositoryId)
    }

    // Each workspace change that can move the active repository shows that repository's columns.
    function showWorkspace(workspace: Workspace) {
        if (comparisonPicker.snapshot() && comparisonPicker.snapshot()?.repositoryId != workspace.activeRepositoryId)
            comparisonPicker.close()
        update({ workspace })
        publish.retain(workspace.repositories.map(repository => repository.id))
        changes.retain(workspace.repositories, workspace.activeRepositoryId)
        let active = activeRepository(workspace)
        if (active?.status == "available")
            columns.activate(active.id)
        else
            columns.deactivate()
    }

    async function whileOpening(action: () => Promise<void>) {
        update({ opening: true })
        try {
            await action()
        } finally {
            update({ opening: false })
        }
    }

    function notify(notice: Notice) {
        let shown = offeringLockfileRemoval(notice)
        let replaced = ready()?.notice
        update({ notice: shown })
        replaced?.closed?.()
        return () => controller.dismissNotice(shown)
    }

    // Any failure Git lockfiles caused offers to remove them, unless it offers something else.
    function offeringLockfileRemoval(notice: Notice): Notice {
        let failure = notice.action ? undefined : findGitLockfileFailure(notice.message)
        return failure
            ? {
                ...notice,
                action: { label: failure.lockfiles.length == 1 ? "Remove lockfile" : "Remove lockfiles", run: () => void removeNoticedLockfiles(failure) },
            }
            : notice
    }

    async function removeNoticedLockfiles(failure: GitLockfileFailure) {
        let lockfiles = failure.lockfiles.length == 1 ? "the lockfile" : "the lockfiles"
        try {
            await removeGitLockfiles(failure)
            notify({ code: "git.lockfiles-removed", message: `Removed ${lockfiles}. Try again.`, transient: true })
        } catch (error) {
            notify({ code: "git.lockfiles-remove-failed", message: `Couldn't remove ${lockfiles}: ${errorMessage(error)}` })
        }
    }

    async function removeGitLockfiles(failure: GitLockfileFailure) {
        let result = await api.removeGitLockfiles(failure.gitDirectory, failure.lockfiles)
        if (!result.ok)
            throw new Error(result.error.message)
    }

    let entry = createRepositoryEntry({ api, notify, workspaceOpened: showWorkspace, openRepository: () => controller.openRepository() })
    let settingsController = createSettings({ api, notify })
    let identity = createRepositoryIdentityEditor({
        api,
        workspace: () => ready()?.workspace,
        commit: (id, chosen) => controller.customizeRepository(id, chosen),
    })
    let scripts = createRepositoryScripts({
        api,
        notify,
        workspace: () => ready()?.workspace,
        subscribe: listener => store.subscribe(listener),
        platform: () => ready()?.platform ?? "",
        change: workspace => void changeWorkspace(workspace),
        copy: copyText,
    })

    let activity = new GitActivity()
    let inspection = createInspection({
        activity,
        api,
        notify,
        displayOrder: files => orderedFiles(files, ready()?.fileListView ?? defaultFileListView).map(entry => entry.file),
    })
    let changes = createRepositoryChanges({
        api,
        inspection,
        activity,
        saveActivity(id, record) {
            void api.setRepositoryActivity(id, record).catch(error => notify({ code: "workspace.write-failed", message: errorMessage(error) }))
        },
    })
    unsubscribe.push(settingsController.subscribe(() => changes.snoozing.setDays(settingsController.snapshot().settings.autoSnoozeDays)))
    let worked = changes.snoozing.worked
    let columns = createBranchWorkspace({
        api,
        notify,
        inspection,
        workspace: () => ready()?.workspace,
        saveColumns: (repositoryId, layout) => saveRepository(repositoryId, layout),
        checkMissing: async repositoryId => {
            let { workspace } = await api.getState()
            if (workspace.repositories.some(repository => repository.id == repositoryId && repository.status == "missing"))
                showWorkspace(workspace)
        },
    })

    // A column maximizes only with its diff column, so closing that diff column restores it.
    unsubscribe.push(inspection.subscribe(() => {
        let { repositoryId, maximizedId } = columns.snapshot()
        let inspected = inspection.snapshot()
        if (maximizedId && inspected.repositoryId == repositoryId && !inspected.auxiliary[maximizedId]?.some(view => view.kind == "diff"))
            columns.restore()
    }))

    // History rewrites leave chosen files stale and move commits that the graph and every worktree show.
    async function rewritten(repositoryId: string) {
        worked(repositoryId)
        inspection.rewritten()
        await columns.refresh(false)
        inspection.refreshWorking()
    }

    // An operation that goes without asking shows Undo for the undo window. Undo undoes the Operation History's
    // latest operation, so the notice goes as soon as another operation starts.
    let withdrawUndo = () => {}
    function offerUndo(repositoryId: string, code: string, message: string) {
        withdrawUndo = notify({
            code,
            message,
            transient: true,
            duration: undoWindowMs,
            action: { label: "Undo", run: () => void worktrees.transition(repositoryId, "undo") },
        })
    }

    let feedback = createHistoryFeedback(columns)
    function mutating(busy: boolean, keepFeedback = false) {
        if (busy) {
            withdrawUndo()
            if (!keepFeedback)
                feedback.clear()
        }
        activity.mutating(busy)
        columns.mutating(busy)
    }

    let branches = createLocalBranches({
        api,
        notify,
        mutating: busy => mutating(busy, true),
        graph: () => columns.snapshot().graph,
        checkOut: (repositoryId, request) => worktrees.checkOut(repositoryId, request),
        completed: async (repositoryId, request, result) => {
            worked(repositoryId)
            feedback.branch(repositoryId, result.operationId, request)
            if (request.action == "branch-rename") {
                columns.renamed(`refs/heads/${request.name}`, `refs/heads/${request.newName}`)
                inspection.renamed(`refs/heads/${request.name}`, `refs/heads/${request.newName}`)
            }
            await columns.reconcile(
                repositoryId,
                request.action == "branch-rename" ? request : request.action == "tag-create"
                    ? { action: "tag", commit: request.commit, name: request.name, remove: false }
                    : undefined,
            )
            if (request.action == "branch-create")
                columns.open(`branch:refs/heads/${request.name}`)
            if (request.action == "branch-delete")
                offerUndo(repositoryId, "branch.deleted", result.message ?? `Deleted branch ${request.name}.`)
            if (request.action == "move-into-base")
                offerUndo(repositoryId, "branch.moved-into-base", result.message ?? "Moved the commits.")
            if (request.action == "soft-reset") {
                // The commits it left are gone from the trail, and their changes are in Working Changes.
                inspection.rewritten()
                inspection.refreshWorking()
                offerUndo(repositoryId, "branch.soft-reset", result.message ?? "Reset the branch, keeping its changes.")
            }
            if (request.action == "tag-create")
                notify({ code: "tag.created", message: result.message ?? `Created tag ${request.name}.`, transient: true })
        },
    })

    let worktrees = createWorktreeActions({
        api,
        beginTransition: feedback.begin,
        mutating,
        completed: async (repositoryId, request, { columnId, checkoutLabel }, ref, createdPath) => {
            worked(repositoryId)
            // A remote-tracking branch's column becomes the column of the local branch its checkout made, in its place.
            if ((request.action == "switch" || request.action == "create") && request.branch?.startsWith("refs/remotes/") && ref) {
                columns.tracked(request.branch, ref)
                if (columnId == `branch:${request.branch}`)
                    columnId = `branch:${ref}`
            }
            if (request.action == "switch" && request.branch && columnId)
                columns.switched(columnId, request.path)
            await columns.refresh(false)
            inspection.refreshWorking()
            if (request.action == "remove")
                offerUndo(repositoryId, "worktree.removed", `Removed worktree ${request.path.split(/[\\/]/).pop()}.`)
            // A checkout brings the column of the worktree it went into forward.
            if ((request.action == "switch" || request.action == "create") && ref) {
                let graph = columns.snapshot().graph
                if (graph && workspaceGraph(graph).branches.some(branch => branch.id == `branch:${ref}`))
                    columns.open(`branch:${ref}`)
                let into = request.action == "switch" ? request.path.split(/[\\/]/).pop() : "a new worktree"
                let branch = `${request.newBranch ? "new branch " : ""}${ref.slice(11)}`
                offerUndo(repositoryId, "worktree.checked-out", `Checked out ${branch} in ${into}.`)
            } else if ((request.action == "switch" || request.action == "create") && request.commit) {
                let path = request.action == "switch" ? request.path : createdPath
                let column = columns.snapshot().graph?.virtualBranches.find(branch => branch.worktree.path == path)
                if (column)
                    columns.open(column.id)
                let into = request.action == "create" ? "a new worktree" : request.path.split(/[\\/]/).pop()
                let target = checkoutLabel ? `“${checkoutLabel}”` : "the commit"
                offerUndo(repositoryId, "worktree.checked-out", `Checked out ${target} in ${into} (detached).`)
            }
            // A script such as an install can run for minutes, so the checkout finishes, freeing other operations, without waiting.
            if (request.action == "create" && createdPath)
                void scripts.runInNewWorktree(repositoryId, createdPath)
        },
        transitioned: (repositoryId, path, paths) => {
            if (!path)
                return rewritten(repositoryId)
            worked(repositoryId)
            let pending = columns.snapshotFor(repositoryId)?.columns.find(column => column.worktree?.path == path)?.pendingIndex
            return inspection.refreshIndex(repositoryId, path, undefined, paths ?? (pending && [...pending.keys()]), pending)
        },
    })

    let conflicts = createConflicts({
        api,
        changed: async repositoryId => {
            withdrawUndo()
            await rewritten(repositoryId)
        },
    })

    // A transfer that chose to resolve now opens its first conflict where it shows: Working Changes a stash couldn't
    // restore in their column, or a conflicted commit in the column whose stack holds it.
    async function resolveFirstConflict(repositoryId: string) {
        let response = await api.conflictOperation(repositoryId, { action: "list" })
        let first = response.ok ? response.result.conflicts.find(conflict => !conflict.suspended) : undefined
        if (first?.kind == "working")
            conflicts.open(repositoryId, first.id)
        else if (first)
            inspection.resolveConflict(first.id)
    }

    let composition = createComposition({
        api,
        notify,
        offerUndo,
        mutating,
        changed: rewritten,
        resolve: repositoryId => void resolveFirstConflict(repositoryId),
    })

    let edits = createHistoricalEdits({
        api,
        notify,
        mutating,
        changed: rewritten,
        offerUndo: (repositoryId, message) => offerUndo(repositoryId, "edit.returned", message),
    })

    let rebase = createBranchRebase({
        api,
        notify,
        mutating,
        completed: rewritten,
        offerUndo: (repositoryId, message) => offerUndo(repositoryId, "rebase.restacked", message),
        // The lowest unresolved branch's column shows every conflict above it.
        resolve(_repositoryId, names) {
            let branches = columns.snapshot().graph ? workspaceGraph(columns.snapshot().graph!).branches : []
            let name = names.find(candidate => branches.some(branch => branch.name == candidate && branch.unresolved)) ?? names[0]
            if (name)
                columns.open(`branch:refs/heads/${name}`)
        },
    })

    let comparisonPicker = createComparisonPicker(api, columns, inspection)
    let tours = createTours({
        api,
        columns,
        notify,
        provider: () => settingsController.snapshot().settings.tours?.ai?.provider,
        openSettings: () => settingsController.openTours(),
    })
    let lens = createCommandLens({ api, workspace: () => ready()?.workspace })
    let github = createGitHub({ api, settingsChanged: settings => settingsController.load(settings) })
    let pullRequests = createPullRequests({ api, columns, github, notify })
    let commitUsers = createCommitUsers({ api, github, pullRequests })
    let avatars = createAvatars(url => api.readRemoteImage(url))

    // The active repository's open columns' local branches; a column showing a remote branch has no stack to update.
    let openBranches = () =>
        columns.snapshot().columns.flatMap(column =>
            column.kind == "branch" && column.branch.preferredRef.startsWith("refs/heads/") ? [column.branch.preferredRef] : []
        )

    // A pull starts from a column of the active repository, carrying the open stacks that overlap its stack.
    let pull = createPullLatest({
        api,
        notify,
        mutating,
        open: openBranches,
        graph: () => columns.snapshot().graph,
        completed: async () => {
            await columns.refresh(false)
            inspection.refreshWorking()
        },
    })

    let fetching = createBackgroundFetch({
        api,
        active() {
            let { repositoryId, graph } = columns.snapshot()
            if (!repositoryId || !graph?.availableRemotes.length)
                return undefined
            return { repositoryId, branches: openBranches(), remote: graph.selectedRemote }
        },
    })
    // Its open columns are known once a repository's Branch Graph loads, so that is when it first fetches.
    unsubscribe.push(columns.subscribe(() => void fetching.refresh()))

    // A publish changes no local commits, so it leaves the Undo notice for the latest operation in place: its
    // confirmation waits for a notice offering Undo to close rather than replacing it, which would withdraw the Undo
    // and settle pending discards.
    let waitingConfirmation: Notice | undefined
    let publish = createPublish({
        api,
        notify(notice) {
            if (ready()?.notice?.action)
                waitingConfirmation = notice
            else
                notify(notice)
        },
        remote: () => columns.snapshot().graph?.selectedRemote,
        pull: (repositoryId, branch) => void pull.start(repositoryId, branch),
        completed: () => columns.refresh(false),
    })

    let stashes = createStashes({
        api,
        notify,
        mutating,
        offerUndo,
        completed: async (repositoryId, request) => {
            worked(repositoryId)
            await columns.refresh(false)
            inspection.refreshWorking()
            let { graph, columns: open } = columns.snapshot()
            // The worktree a stash went into shows what it brought, or the conflict it left.
            let destination = request.action == "stash-apply" ? open.find(column => column.worktree?.path == request.path) : undefined
            if (destination)
                columns.open(destination.id)
            return "objectId" in request && graph != undefined && graphStashes(graph).some(stash => stash.objectId == request.objectId)
        },
    })

    async function saveRepository(repositoryId: string, layout: { columns: WorkspaceColumn[]; focusedColumnId?: string; layoutInitialized: boolean }) {
        let current = ready()
        if (!current)
            return
        let repositories = current.workspace.repositories.map(repository => repository.id == repositoryId ? { ...repository, ...layout } : repository)
        let workspace = { ...current.workspace, repositories }
        update({ workspace })
        try {
            update({ workspace: await api.updateWorkspace(workspace) })
        } catch (error) {
            notify({ code: "workspace.write-failed", message: errorMessage(error) })
        }
    }

    async function saveWorkspace() {
        let current = ready()
        if (!current)
            return
        try {
            update({ workspace: await api.updateWorkspace(current.workspace) })
        } catch (error) {
            notify({ code: "workspace.save.failed", message: errorMessage(error) })
        }
    }

    // Shows a changed workspace at once, such as its scripts or the order of its repositories, and saves it.
    async function changeWorkspace(workspace: Workspace) {
        if (!ready())
            return
        update({ workspace })
        await saveWorkspace()
    }

    let controller: AppController = {
        subscribe: store.subscribe,
        snapshot: store.snapshot,
        entry,
        settingsController,
        identity,
        scripts,
        columns,
        inspection,
        changes,
        branches,
        worktrees,
        stashes,
        rebase,
        lens,
        comparisonPicker,
        tours,
        github,
        pullRequests,
        commitUsers,
        avatars,
        conflicts,
        pull,
        fetching,
        publish,
        composition,
        edits,

        async start() {
            store.publish({ status: "starting" })
            try {
                let state = await api.getState()
                settingsController.load(state.settings)
                github.load(state.github, state.settings.github?.signInPromptDismissed == true)
                store.publish({
                    status: "ready",
                    appearance: state.appearance,
                    workspace: state.workspace,
                    opening: false,
                    fileListView: state.fileListView,
                    showCommitAges: state.showCommitAges,
                    graphWidth: state.graphWidth,
                    pullRequestsWidth: state.pullRequestsWidth,
                    platform: state.platform,
                    readyUpdate: state.update,
                })
                if (state.workspace.persistenceError?.code == "workspace.partial")
                    notify({ code: state.workspace.persistenceError.code, message: state.workspace.persistenceError.message })
                showWorkspace(state.workspace)
            } catch (error) {
                store.publish({ status: "failed", error: errorMessage(error) })
            }
        },

        // The main process applies the appearance to Electron's native theme, which the kit's
        // prefers-color-scheme rules follow, so the page changes once the setting is saved.
        async toggleAppearance() {
            let current = ready()
            if (!current)
                return
            try {
                update({ appearance: await api.setAppearance(current.appearance == "dark" ? "light" : "dark") })
            } catch (error) {
                notify({ code: "settings.appearance.failed", message: errorMessage(error) })
            }
        },

        async setFileListView(view) {
            update({ fileListView: view })
            try {
                await api.setFileListView(view)
            } catch (error) {
                notify({ code: "settings.file-list-view.failed", message: errorMessage(error) })
            }
        },

        async setShowCommitAges(shown) {
            update({ showCommitAges: shown })
            try {
                await api.setShowCommitAges(shown)
            } catch (error) {
                notify({ code: "settings.commit-ages.failed", message: errorMessage(error) })
            }
        },

        async setGraphWidth(width) {
            update({ graphWidth: width })
            try {
                await api.setGraphWidth(width)
            } catch (error) {
                notify({ code: "settings.graph-width.failed", message: errorMessage(error) })
            }
        },

        async setPullRequestsWidth(width) {
            update({ pullRequestsWidth: width })
            try {
                await api.setPullRequestsWidth(width)
            } catch (error) {
                notify({ code: "settings.pull-requests-width.failed", message: errorMessage(error) })
            }
        },

        composer: (repositoryId, columnId, path, blocked) =>
            createCommitComposer({
                api,
                repositoryId,
                path,
                blocked,
                notify,
                mutating,
                staged: feedback.staged,
                performed: () => worked(repositoryId),
                changed: async (refreshGraph, stagedToken, committed, paths, destinations) => {
                    if (refreshGraph)
                        await Promise.all([inspection.readWorking(columnId, true), columns.reconcile(repositoryId, committed)])
                    else {
                        await inspection.refreshIndex(
                            repositoryId,
                            path,
                            stagedToken,
                            paths,
                            destinations && new Map([...destinations].map(([file, staged]) => [file, { staged, unstaged: !staged, untracked: false }])),
                        )
                    }
                },
            }),

        reword: (repositoryId, branchRef, commit, close) =>
            createReword({
                api,
                repositoryId,
                branch: branchRef,
                commit,
                selectedRemote: columns.snapshot().graph?.selectedRemote,
                notify,
                mutating,
                changed: () => rewritten(repositoryId),
                close,
            }),

        chooseDirectory: path => api.chooseDirectory(path),

        openRepository: () =>
            whileOpening(async () => {
                try {
                    let result = await api.openRepository()
                    if (result.ok) {
                        showWorkspace(result.workspace)
                        notify({ code: "repository.opened", message: "Repository opened.", transient: true })
                    } else if (result.error.code != "git.cancelled") {
                        notify({ code: result.error.code, message: result.error.message })
                    }
                } catch (error) {
                    notify({ code: "repository.open.failed", message: errorMessage(error) })
                }
            }),

        selectRepository: id =>
            whileOpening(async () => {
                // Choosing the repository already shown shows or hides its Branch Graph instead.
                if (id == ready()?.workspace.activeRepositoryId)
                    return columns.toggleGraph()
                try {
                    showWorkspace(await api.selectRepository(id))
                } catch (error) {
                    notify({ code: "repository.select.failed", message: errorMessage(error) })
                }
            }),

        async activateLensResult(result) {
            lens.close()
            if (result.kind == "compare")
                return comparisonPicker.open()
            if (result.kind == "command")
                return columns.move(result.nodeId, result.delta)
            if (result.repositoryId != ready()?.workspace.activeRepositoryId)
                await controller.selectRepository(result.repositoryId)
            if (result.kind == "branch")
                columns.reveal(result.repositoryId, result.nodeId)
        },

        async closeRepository(id) {
            try {
                showWorkspace(await api.closeRepository(id))
                tours.closeRepository(id)
            } catch (error) {
                notify({ code: "repository.close.failed", message: errorMessage(error) })
            }
        },

        async locateRepository(id) {
            try {
                showWorkspace(await api.locateRepository(id))
            } catch (error) {
                notify({ code: "repository.locate.failed", message: errorMessage(error) })
            }
        },

        // Typing a name coalesces into one save shortly after it pauses.
        customizeRepository(id, chosen) {
            let current = ready()
            if (!current)
                return
            let repositories = current.workspace.repositories.map(repository => {
                if (repository.id != id)
                    return repository
                let customized = { ...repository, ...chosen }
                if (!chosen.label)
                    delete customized.label
                if (!chosen.icon)
                    delete customized.icon
                return customized
            })
            update({ workspace: { ...current.workspace, repositories } })
            clearTimeout(identitySave)
            identitySave = setTimeout(() => void saveWorkspace(), 200)
        },

        // The new order shows at once; a dropped repository already appears in its slot while the workspace saves.
        async reorderRepositories(ids) {
            let current = ready()
            if (!current)
                return
            await changeWorkspace({
                ...current.workspace,
                repositories: [...current.workspace.repositories].sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)),
            })
        },

        async resetWorkspace() {
            try {
                showWorkspace(await api.resetWorkspace())
            } catch (error) {
                notify({ code: "workspace.reset.failed", message: errorMessage(error) })
            }
        },

        installUpdate() {
            void api.installUpdate()
        },

        removeGitLockfiles,

        notify,

        dismissNotice(notice) {
            if (ready()?.notice != notice)
                return
            update({ notice: undefined })
            notice.closed?.()
            // A publish's confirmation that waited for this notice shows now, unless closing it showed another.
            if (waitingConfirmation && !ready()?.notice) {
                notify(waitingConfirmation)
                waitingConfirmation = undefined
            }
        },

        dispose() {
            clearTimeout(identitySave)
            composition.dispose()
            pull.dispose()
            fetching.dispose()
            changes.dispose()
            publish.dispose()
            tours.dispose()
            commitUsers.dispose()
            avatars.dispose()
            pullRequests.dispose()
            for (let stop of unsubscribe)
                stop()
            store.clear()
        },
    }
    return controller
}
