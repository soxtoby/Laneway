import { type BranchGraph, type BranchHistoryRequest, type BranchHistoryResult, type ChangedFile, type FileDiffPage, type GitHubState, patchLinesFromDiff, type Workspace } from "@laneway/shared"

/** A worktree column on a branch with one commit, whose Working Changes and commit both change the files at `paths`. */
export function inspectionScenario(paths = ["src/file.txt", "other.txt"]) {
    let repository = repositoryInfo("D:\\Source\\inspection")
    let graph: BranchGraph = branchGraph(repository.id)
    let branch = graph.branches[1]
    branch.checkedOut = [{ path: repository.root, name: "inspection", head: branch.tip, main: true }]
    let workspace: Workspace = {
        ...openedWorkspace(repository),
        repositories: [{
            ...openedWorkspace(repository).repositories[0],
            layoutInitialized: true,
            columns: [{ kind: "branch", id: branch.id, ref: branch.preferredRef, lastSeenObjectId: branch.tip, width: 380, worktreePath: repository.root }],
        }],
    }

    let files: ChangedFile[] = paths.map(path => ({
        path,
        status: "modified",
        staged: true,
        unstaged: true,
        untracked: false,
        ignored: false,
        conflicted: false,
    }))
    let page: FileDiffPage = {
        source: { kind: "working", worktreePath: repository.root },
        file: files[0],
        view: "combined",
        version: "one",
        summary: [],
        selectable: true,
        lines: [{ id: 0, kind: "hunk", text: "@@ -1 +1 @@", hunk: 0 }, { id: 1, kind: "deletion", text: "old", oldLine: 1, hunk: 0 }, {
            id: 2,
            kind: "addition",
            text: "new",
            newLine: 1,
            hunk: 0,
        }],
    }

    let api = fakeLaneway({
        getState: async () => ({ ...appState(), workspace }),
        updateWorkspace: async next => workspace = structuredClone(next),
        readBranchGraph: async () => ({ ok: true, graph }),
        readChanges: async (_id, _requestId, request) => ({
            ok: true,
            inventory: { source: request.source, files, version: "inventory", parents: request.source.kind == "commit" ? [graph.branches[0].tip] : [] },
        }),
        readFileDiff: async (_id, _requestId, request) => ({
            ok: true,
            page: {
                ...page,
                source: request.source,
                file: files.find(file => file.path == request.path)!,
                view: request.view ?? "combined",
                selectable: !request.view || ["combined", "staged", "unstaged"].includes(request.view),
            },
        }),
        readPatchLines: async () => ({ ok: true, patch: patchLinesFromDiff(page.lines) }),
        readBranchHistory: async () => ({
            ok: true,
            page: {
                branchRef: branch.preferredRef,
                tip: branch.tip,
                baseTips: [graph.branches[0].tip],
                commits: [{
                    objectId: branch.tip,
                    parentIds: [graph.branches[0].tip],
                    subject: "Inspect changes",
                    body: "Inspect every change.",
                    authorName: "Developer",
                    authorEmail: "developer@example.test",
                    authoredAt: 1788566400,
                }],
            },
        }),
    })
    return { api, page, graph, saved: () => workspace }
}

export function repositoryInfo(path: string) {
    return {
        id: `${path}\\.git`,
        root: path,
        mainWorktree: path,
        selectedWorktree: path,
        commonDirectory: `${path}\\.git`,
        gitDirectory: `${path}\\.git`,
        objectFormat: "sha1" as const,
        shallow: false,
        partial: false,
        sparse: false,
        git: { path: "C:\\Program Files\\Git\\cmd\\git.exe", version: "2.51.1" },
    }
}

export function openedWorkspace(info: ReturnType<typeof repositoryInfo>) {
    return {
        repositories: [{ status: "available" as const, id: info.id, path: info.mainWorktree, info, columns: [], layoutInitialized: false }],
        activeRepositoryId: info.id,
    }
}

export function branchGraph(repositoryId: string) {
    let main = {
        kind: "branch" as const,
        id: "branch:refs/heads/main",
        name: "main",
        preferredRef: "refs/heads/main",
        refs: ["refs/heads/main"],
        aliases: ["main"],
        localRefs: ["refs/heads/main"],
        remoteRefs: [],
        tip: "1".repeat(40),
        ahead: 0,
        behind: 0,
        upstreamIncoming: false,
        base: { status: "unknown" as const, candidates: [] },
        behindBase: false,
        baseAhead: 0,
        involvement: "uninvolved" as const,
        checkedOut: [],
        markers: [],
        tags: [],
        primary: true,
        remoteOnly: false,
        published: false,
        merged: false,
    }
    let branch = (name: string, involvement: "involved" | "uninvolved") => ({
        ...main,
        id: `branch:refs/heads/${name}`,
        name,
        preferredRef: `refs/heads/${name}`,
        refs: [`refs/heads/${name}`],
        aliases: [name],
        localRefs: [`refs/heads/${name}`],
        tip: involvement == "involved" ? "2".repeat(40) : "3".repeat(40),
        base: { status: "known" as const, branchId: main.id, name: "main", ref: main.preferredRef, tip: main.tip },
        involvement,
        primary: false,
    })
    return {
        repositoryId,
        primaryBranch: { status: "known" as const, remote: "origin", ref: main.preferredRef },
        availableRemotes: ["origin"],
        selectedRemote: "origin",
        remotePatterns: [],
        authorIdentities: { primary: "developer@example.test", secondary: [] },
        effectiveAuthorEmail: "developer@example.test",
        branches: [main, branch("feature/laneway", "involved"), branch("other/team", "uninvolved")],
        history: [{ objectId: "2".repeat(40), lineId: "branch:refs/heads/feature/laneway", parentIds: [main.tip] }, {
            objectId: "3".repeat(40),
            lineId: "branch:refs/heads/other/team",
            parentIds: [main.tip],
        }, { objectId: main.tip, lineId: main.id, parentIds: [] }],
        tags: [],
        virtualBranches: [],
        unassignedStashes: [],
        remoteTips: [] as string[],
        limited: [],
    }
}

export function fakeLaneway(overrides: Partial<Window["laneway"]> = {}): Window["laneway"] {
    return {
        recoverWorktree: async () => ({ ok: true }),
        pullLatest: async () => ({ ok: false, error: { message: "Pull latest unavailable" } }),
        cancelPull: async () => false,
        fetchLatest: async () => ({
            ok: true,
            result: { type: "result", command: "fetch", status: "fetched", message: "Fetched.", fetches: [], fastForwarded: [] },
        }),
        onPullProgress: () => () => undefined,
        publish: async (_id, request) => ({
            ok: true,
            result: request.action == "plans"
                ? {
                    type: "result",
                    command: "publish",
                    status: "planned",
                    message: "Planned.",
                    plans: request.branches.map(branch => ({
                        branch,
                        message: "Everything in this stack is already published.",
                        plan: { stack: ["main", branch.slice("refs/heads/".length)], updates: [], token: "fixture" },
                    })),
                }
                : {
                    type: "result",
                    command: "publish",
                    status: "nothing",
                    message: "Everything in this stack is already published.",
                    plan: { stack: ["main", "feature/laneway"], updates: [], token: "fixture" },
                },
        }),
        onPublishProgress: () => () => undefined,
        readConflictContent: async () => null,
        conflictOperation: async () => ({ ok: true, result: { type: "result", command: "conflict", conflicts: [], recovery: [] } }),
        historicalEdit: async () => ({ ok: false, error: { message: "Historical Edit unavailable" } }),
        localOperation: async () => ({
            ok: true,
            result: {
                type: "result",
                command: "local-preview",
                status: "preview",
                preview: {
                    token: "fixture",
                    affected: [],
                    uniqueCommits: false,
                    branch: "feature/laneway",
                    unborn: false,
                    suggestedBranch: "feature/laneway",
                    staged: true,
                    files: [],
                    stashes: [],
                    worktrees: [],
                },
            },
        }),
        discardChanges: async () => ({ ok: false, error: { message: "Discard unavailable" } }),
        undoDiscard: async () => ({ ok: false, error: { message: "Discard unavailable" } }),
        settleDiscard: async () => {},
        generateCommitMessage: async () => {
            throw new Error("Unexpected AI request")
        },
        readCommitDraft: async () => ({ title: "", message: "", branch: "" }),
        saveCommitDraft: async () => {},
        getState: async () => appState(),
        beginGitHubSignIn: async () => ({ ok: false, message: "GitHub unavailable" }),
        finishGitHubSignIn: async () => ({ ok: false, message: "GitHub unavailable" }),
        cancelGitHubSignIn: async () => undefined,
        signOutOfGitHub: async () => ({ status: "signed-out" }),
        readGitHubState: async () => ({ status: "signed-out" }),
        setPullRequestsWidth: async width => width,
        dismissGitHubSignInPrompt: async () => ({ ...appState().settings, github: { signInPromptDismissed: true } }),
        providerRepository: async () => undefined,
        listPullRequests: async () => ({ ok: false, error: { code: "signed-out", message: "Not signed in to GitHub" } }),
        readPullRequest: async () => ({ ok: false, error: { code: "signed-out", message: "Not signed in to GitHub" } }),
        postPullRequest: async () => ({ ok: false, error: { code: "signed-out", message: "Not signed in to GitHub" } }),
        branchPullRequests: async () => ({ ok: true, value: {} }),
        pullRequestCommits: async () => ({ ok: false, error: { code: "signed-out", message: "Not signed in to GitHub" } }),
        commitAuthors: async () => ({ ok: true, value: {} }),
        setFileListView: async view => view,
        setShowCommitAges: async shown => shown,
        setGraphWidth: async width => width,
        previewWorktree: async () => ({ ok: false, error: { message: "Worktree operations unavailable" } }),
        executeWorktree: async () => ({ ok: false, error: { message: "Worktree operations unavailable" } }),
        transitionOperation: async () => ({ ok: true }),
        removeGitLockfiles: async () => ({ ok: true }),
        readChanges: async () => ({ ok: false, error: { code: "git.command-failed", message: "Changes unavailable" } }),
        readChangedWorktrees: async () => ({ ok: true, changes: { count: 0, version: "clean" } }),
        setRepositoryActivity: async () => {},
        setAutoSnoozeDays: async autoSnoozeDays => ({ ...appState().settings, autoSnoozeDays }),
        markChangesSeen: async () => {},
        readFileDiff: async () => ({ ok: false, error: { code: "git.command-failed", message: "Diff unavailable" } }),
        readPatchLines: async () => ({ ok: false, error: { code: "git.command-failed", message: "Patch unavailable" } }),
        readFileImage: async () => ({ ok: false, error: { code: "git.command-failed", message: "Image unavailable" } }),
        readFileVersion: async () => ({ ok: false, error: { code: "git.command-failed", message: "File unavailable" } }),
        cancelInspection: async () => false,
        readRemoteImage: async () => ({ ok: false, reason: "Pictures from the web unavailable" }),
        openLink: async () => undefined,
        generateTour: async () => ({ ok: false, cancelled: true }),
        cancelTourGeneration: async () => undefined,
        onTourProgress: () => () => undefined,
        setTourSettings: async tours => ({ ...appState().settings, tours }),
        readTourImage: async () => ({ ok: false, reason: "No tour is open" }),
        checkTour: async () => ({ ok: true, check: { state: "checked" } }),
        closeTour: async () => undefined,
        readFileHistory: async () => ({ ok: true, page: { entries: [] } }),
        openRepository: async () => ({ ok: false, error: { code: "git.cancelled", message: "Cancelled" } }),
        chooseDirectory: async defaultPath => defaultPath,
        entryDefaults: async () => ({ parent: "C:\\Users\\developer\\Documents" }),
        suggestCloneDirectoryName: async () => "project",
        cloneRepository: async () => ({ ok: false, error: { code: "git.cancelled", message: "Cancelled" } }),
        initializeRepository: async () => ({ ok: false, error: { code: "git.cancelled", message: "Cancelled" } }),
        cancelEntry: async () => true,
        selectRepository: async () => ({ repositories: [] }),
        closeRepository: async () => ({ repositories: [] }),
        locateRepository: async () => ({ repositories: [] }),
        updateWorkspace: async workspace => workspace,
        resetWorkspace: async () => ({ repositories: [] }),
        readIconImage: async () => undefined,
        listRepositoryImages: async () => [],
        runScript: async () => ({ ok: true }),
        chooseGit: async () => appState().settings,
        useGitFromPath: async () => appState().settings,
        resetSettings: async () => appState().settings,
        readAIOptions: async () => ({ models: [], efforts: [] }),
        setAISettings: async ai => ({ ...appState().settings, ai }),
        setAuthorIdentities: async authorIdentities => ({ ...appState().settings, authorIdentities }),
        openSettingsFile: async () => "",
        setAppearance: async appearance => appearance,
        comparisonRefs: async () => ({ ok: true, refs: [] }),
        comparisonCommitDetails: async () => ({}),
        resolveComparisonCommit: async () => ({ ok: false, error: { code: "git.command-failed", message: "Unknown revision" } }),
        readBranchGraph: async () => ({ ok: false, error: { code: "git.command-failed", message: "Graph unavailable" } }),
        cancelBranchGraph: async () => false,
        readBranchHistory: async () => ({ ok: false, error: { code: "git.command-failed", message: "History unavailable" } }),
        cancelBranchHistory: async () => false,
        setRepositoryGraphSettings: async (_repositoryId, settings) => settings,
        onEntryProgress: () => () => undefined,
        onRepositoryChanged: () => () => undefined,
        installUpdate: async () => undefined,
        onUpdateReady: () => () => undefined,
        ...overrides,
    }
}

export function appState() {
    return {
        workspace: { repositories: [] },
        settings: {
            path: "C:\\Users\\developer\\settings.json",
            git: { path: "C:\\Program Files\\Git\\cmd\\git.exe", version: "2.51.1" },
            authorIdentities: { secondary: [] },
        },
        engine: { state: "ready" as const, path: "D:\\Laneway\\cli\\bin\\lane.exe", name: "lane" as const, version: "0.1.0" },
        appearance: "light" as const,
        fileListView: { layout: "flat" as const, grouping: "none" as const },
        showCommitAges: true,
        platform: "win32",
        github: { status: "signed-out" } as GitHubState,
    }
}

/**
 * Reads branch history as Git does from commits' parents: the first-parent line from `tip`, leaving out every commit a
 * base tip reaches. A ref that isn't `tip` or a branch at it fails, as the engine refuses a ref that has moved.
 */
export function historyOf(parents: Record<string, string[]>, refs: Record<string, string> = {}) {
    return async (_repositoryId: string, request: BranchHistoryRequest): Promise<BranchHistoryResult> => {
        let failed = (message: string): BranchHistoryResult => ({ ok: false, error: { code: "git.command-failed", message } })
        if (!parents[request.tip])
            return failed(`bad object ${request.tip}`)
        if (request.branchRef != request.tip && refs[request.branchRef] != request.tip)
            return failed("The branch moved before Laneway could expand its commits.")
        let reached = new Set<string>()
        let reach = (id: string) => {
            if (reached.has(id) || !parents[id])
                return
            reached.add(id)
            parents[id]!.forEach(reach)
        }
        request.baseTips.forEach(reach)
        let line: string[] = []
        for (let id: string | undefined = request.tip; id && !reached.has(id); id = parents[id]?.[0])
            line.push(id)
        let offset = request.offset ?? 0, limit = request.limit ?? 100
        let commits = line.slice(offset, offset + limit).map(objectId => ({
            objectId,
            parentIds: parents[objectId]!,
            subject: `Commit ${objectId.slice(0, 7)}`,
            authorName: "Developer",
            authorEmail: "developer@example.test",
            authoredAt: 1788566400,
        }))
        return {
            ok: true,
            page: {
                branchRef: request.branchRef,
                tip: request.tip,
                baseTips: request.baseTips,
                commits,
                ...line.length > offset + limit ? { nextOffset: offset + limit } : {},
            },
        }
    }
}
