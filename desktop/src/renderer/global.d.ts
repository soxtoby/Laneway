import type { RepositoryActivity } from "@laneway/shared"
import type { Appearance, AuthorIdentitySettings, BranchGraphResult, BranchHistoryRequest, BranchHistoryResult, EntryDefaults, EntryProgress, EntryResult, RepositoryGraphSettings, RepositoryImageFile, ScriptFile, ScriptRunResult, SettingsState, Workspace } from "@laneway/shared"
import type { ChangedWorktreesResult, ChangesRequest, ChangesResult, CommitDetails, ComparisonCommitResult, ComparisonRefsResult, FileDiffRequest, FileDiffResult, FileImageRequest, FileImageResult, FileListView, FileVersionRequest, FileVersionResult, PatchLinesRequest, PatchLinesResult, RemoteImageResult } from "@laneway/shared"
import type { WorktreeActionResult, WorktreePreviewResult, WorktreeRequest } from "@laneway/shared"
import type { GenerateTour, TourCheckResult, TourImageResult, TourOpenResult, TourProgress, TourSettings } from "@laneway/shared"
import type { AIOptions, AISettings, CommitDraft, LocalActionResult, LocalRequest } from "@laneway/shared"
import type { DiscardRequest, DiscardResult, DiscardUndoResult } from "@laneway/shared"
import type { ConflictActionResult, ConflictRequest } from "@laneway/shared"
import type { FetchActionResult, FetchRequest, PullActionResult, PullProgress, PullRequest } from "@laneway/shared"
import type { PublishActionResult, PublishProgress, PublishRequest } from "@laneway/shared"
import type { RecoveryActionResult, RecoveryRequest } from "@laneway/shared"
import type { HistoricalEditActionResult, HistoricalEditRequest } from "@laneway/shared"
import type { GitLockfileRemovalResult } from "@laneway/shared"
import type { BranchPullRequestsRequest, CommitAuthors, CommitAuthorsRequest, GitHubSignInResult, GitHubSignInStart, GitHubState, ProviderRepository, ProviderResult, PullRequestCommits, PullRequestCommitsRequest, PullRequestDetails, PullRequestListRequest, PullRequestPage, PullRequestPost, PullRequestSummary } from "@laneway/shared"

interface EngineStatusReady {
    state: "ready"
    path: string
    name: "lane"
    version: string
}

interface EngineStatusError {
    state: "error"
    path: string
    error: string
}

interface AppState {
    workspace: Workspace
    settings: SettingsState
    /** Whether Laneway is signed in to GitHub, and as whom. */
    github: GitHubState
    engine: EngineStatusReady | EngineStatusError
    appearance: Appearance
    fileListView: FileListView
    showCommitAges: boolean
    /** The Branch Graph's width, once resized. */
    graphWidth?: number
    /** The Pull Requests Panel's width, once resized; its default otherwise. */
    pullRequestsWidth?: number
    /** Node's name for the operating system, which names its file manager. */
    platform: string
    /** The version of a newer Laneway, downloaded and waiting to install. */
    update?: string
}

declare global {
    // Chromium scrolls only the nearest scroll container with `container: "nearest"`; TypeScript's DOM types lack it.
    interface ScrollIntoViewOptions {
        container?: "all" | "nearest"
    }

    // The window's controls draw over the page's title bar with `titleBarOverlay`; TypeScript's DOM types lack the API.
    interface Navigator {
        readonly windowControlsOverlay?: { readonly visible: boolean; getTitlebarAreaRect(): DOMRect }
    }

    interface Window {
        laneway: {
            recoverWorktree(repositoryId: string, request: RecoveryRequest): Promise<RecoveryActionResult>
            pullLatest(repositoryId: string, request: PullRequest): Promise<PullActionResult>
            cancelPull(repositoryId: string): Promise<boolean>
            /** Fetches without prompting for credentials and fast-forwards branches outside the requested stacks. */
            fetchLatest(repositoryId: string, request: FetchRequest): Promise<FetchActionResult>
            onPullProgress(listener: (progress: PullProgress) => void): () => void
            /** Plans, publishes, resumes, or restores a stack's publication; plans run alongside a publish. */
            publish(repositoryId: string, request: PublishRequest): Promise<PublishActionResult>
            onPublishProgress(listener: (progress: PublishProgress) => void): () => void
            readConflictContent(repositoryId: string, object: string): Promise<string | null>
            conflictOperation(repositoryId: string, request: ConflictRequest): Promise<ConflictActionResult>
            /** Enters, returns from, or restarts a worktree's Historical Edit; applying is a compose request. */
            historicalEdit(repositoryId: string, request: HistoricalEditRequest): Promise<HistoricalEditActionResult>
            previewWorktree(repositoryId: string, request: WorktreeRequest): Promise<WorktreePreviewResult>
            localOperation(repositoryId: string, request: LocalRequest, token?: string): Promise<LocalActionResult>
            /** Applies a Working Changes Discard immediately, setting the originals aside for a short undo window. */
            discardChanges(repositoryId: string, request: DiscardRequest): Promise<DiscardResult>
            undoDiscard(repositoryId: string, id: string): Promise<DiscardUndoResult>
            /** Releases a discard's originals, making it final. */
            settleDiscard(repositoryId: string, id: string): Promise<void>
            generateCommitMessage(
                repositoryId: string,
                path: string,
                token: string,
                amend: boolean,
                provider: AISettings["provider"],
            ): Promise<{ title: string; message: string; tree: string }>
            readCommitDraft(repositoryId: string, path: string): Promise<CommitDraft>
            saveCommitDraft(repositoryId: string, path: string, draft: CommitDraft): Promise<void>
            /** A checkout may go without a review's token, as the engine reviews it as it starts. */
            executeWorktree(repositoryId: string, request: WorktreeRequest, token?: string): Promise<WorktreeActionResult>
            transitionOperation(repositoryId: string, action: "undo" | "redo", basename?: string): Promise<WorktreeActionResult>
            /** Removes lockfiles a failure named from an open repository's Git directory, once the user judges them left behind. */
            removeGitLockfiles(gitDirectory: string, lockfiles: string[]): Promise<GitLockfileRemovalResult>
            readChanges(repositoryId: string, requestId: string, request: ChangesRequest): Promise<ChangesResult>
            /** How many of a repository's worktrees have Working Changes, read without holding up Git elsewhere. */
            readChangedWorktrees(repositoryId: string, heads?: string[]): Promise<ChangedWorktreesResult>
            readFileHistory(repositoryId: string, requestId: string, request: FileHistoryRequest): Promise<FileHistoryResult>
            readFileDiff(repositoryId: string, requestId: string, request: FileDiffRequest): Promise<FileDiffResult>
            /** Line-number ranges in a comparison file's standard `--unified=3` patch. */
            readPatchLines(repositoryId: string, requestId: string, request: PatchLinesRequest): Promise<PatchLinesResult>
            readFileImage(repositoryId: string, requestId: string, request: FileImageRequest): Promise<FileImageResult>
            /** One version of any file as a side of a comparison has it, changed or not. */
            readFileVersion(repositoryId: string, requestId: string, request: FileVersionRequest): Promise<FileVersionResult>
            cancelInspection(repositoryId: string, requestId: string): Promise<boolean>
            /** Downloads a picture from the web that rendered Markdown shows. */
            readRemoteImage(url: string): Promise<RemoteImageResult>
            /** Opens a web or email link from rendered Markdown in the system's browser or mail app. */
            openLink(url: string): Promise<void>
            /** Opens a diff's saved tour or generates one, which `generationId` then names to follow and cancel. */
            generateTour(repositoryId: string, request: GenerateTour, generationId: string): Promise<TourOpenResult>
            /** Stops a generation's agent; its `generateTour` then answers as cancelled. */
            cancelTourGeneration(generationId: string): Promise<void>
            onTourProgress(listener: (progress: TourProgress) => void): () => void
            setTourSettings(settings: TourSettings): Promise<SettingsState>
            readTourImage(tourId: string, image: string): Promise<TourImageResult>
            checkTour(tourId: string, repositoryId: string): Promise<TourCheckResult>
            closeTour(tourId: string): Promise<void>
            getState(): Promise<AppState>
            openRepository(): Promise<EntryResult>
            chooseDirectory(defaultPath?: string): Promise<string | undefined>
            entryDefaults(form: "clone" | "init"): Promise<EntryDefaults>
            suggestCloneDirectoryName(source: string): Promise<string>
            cloneRepository(source: string, parent: string, name: string): Promise<EntryResult>
            initializeRepository(parent: string, name: string, initialBranch?: string): Promise<EntryResult>
            cancelEntry(): Promise<boolean>
            selectRepository(id: string): Promise<Workspace>
            closeRepository(id: string): Promise<Workspace>
            locateRepository(id: string, useAnyway?: boolean): Promise<Workspace>
            updateWorkspace(workspace: Workspace): Promise<Workspace>
            /** Keeps the version of a repository's Working Changes when it was left, for the next start to show as seen. */
            setRepositoryActivity(id: string, activity: RepositoryActivity): Promise<void>
            setAutoSnoozeDays(days: number): Promise<SettingsState>
            markChangesSeen(repositoryId: string, version: string): Promise<void>
            resetWorkspace(): Promise<Workspace>
            /** The bytes of a favicon or chosen icon image, or nothing when it cannot be read as an icon. */
            readIconImage(path: string): Promise<{ bytes: Uint8Array; mime: string } | undefined>
            /** The image files in an open repository's Main Worktree, likely icons first; empty for a missing repository. */
            listRepositoryImages(repositoryId: string): Promise<RepositoryImageFile[]>
            /**
             * Runs a saved Repository Script, or opens the folder, in a worktree's directory, a File Script on `file`
             * there. A script without a terminal settles once it exits, and one in a terminal once its window opens.
             */
            runScript(repositoryId: string, path: string, scriptId: string, file?: ScriptFile): Promise<ScriptRunResult>
            chooseGit(): Promise<SettingsState>
            useGitFromPath(): Promise<SettingsState>
            resetSettings(): Promise<SettingsState>
            readAIOptions(selection: Pick<AISettings, "provider" | "model">): Promise<AIOptions>
            setAISettings(ai?: AISettings): Promise<SettingsState>
            setAuthorIdentities(settings: AuthorIdentitySettings): Promise<SettingsState>
            openSettingsFile(): Promise<string>
            setAppearance(appearance: Appearance): Promise<Appearance>
            setFileListView(view: FileListView): Promise<FileListView>
            setShowCommitAges(shown: boolean): Promise<boolean>
            setGraphWidth(width: number): Promise<number>
            readBranchGraph(repositoryId: string, refreshRemote?: boolean, allBranches?: boolean): Promise<BranchGraphResult>
            comparisonRefs(repositoryId: string): Promise<ComparisonRefsResult>
            comparisonCommitDetails(repositoryId: string, ids: string[]): Promise<Record<string, CommitDetails>>
            resolveComparisonCommit(repositoryId: string, revision: string): Promise<ComparisonCommitResult>
            cancelBranchGraph(repositoryId: string): Promise<boolean>
            readBranchHistory(repositoryId: string, history: BranchHistoryRequest): Promise<BranchHistoryResult>
            cancelBranchHistory(repositoryId: string): Promise<boolean>
            setRepositoryGraphSettings(repositoryId: string, settings: RepositoryGraphSettings): Promise<RepositoryGraphSettings>
            onEntryProgress(listener: (progress: EntryProgress) => void): () => void
            /** Fires after HEAD, refs, or worktree registrations change on disk, from any tool. */
            onRepositoryChanged(listener: (change: { repositoryId: string }) => void): () => void
            /** Asks GitHub for the code that signs Laneway in once its user enters it on GitHub's page. */
            beginGitHubSignIn(): Promise<GitHubSignInStart>
            /** Settles once the code was entered, turned down, expired, or the sign-in was cancelled. */
            finishGitHubSignIn(): Promise<GitHubSignInResult>
            cancelGitHubSignIn(): Promise<void>
            /** Forgets the sign-in on this computer. */
            signOutOfGitHub(): Promise<GitHubState>
            readGitHubState(): Promise<GitHubState>
            /** Never offers to sign in to GitHub again. */
            dismissGitHubSignInPrompt(): Promise<SettingsState>
            setPullRequestsWidth(width: number): Promise<number>
            /** The repository on GitHub that a remote names, or else `origin`; nothing for a remote elsewhere. */
            providerRepository(repositoryId: string, remote?: string): Promise<ProviderRepository | undefined>
            listPullRequests(repositoryId: string, request: PullRequestListRequest): Promise<ProviderResult<PullRequestPage>>
            readPullRequest(repositoryId: string, remote: string | undefined, number: number): Promise<ProviderResult<PullRequestDetails>>
            postPullRequest(repositoryId: string, request: PullRequestPost): Promise<ProviderResult<void>>
            /** The pull request of each branch that has one, by the branch's name on GitHub. */
            branchPullRequests(repositoryId: string, request: BranchPullRequestsRequest): Promise<ProviderResult<Record<string, PullRequestSummary>>>
            /** The commits a pull request's diff runs between, fetched from the remote when the repository lacks them. */
            pullRequestCommits(repositoryId: string, request: PullRequestCommitsRequest): Promise<ProviderResult<PullRequestCommits>>
            /** Who on GitHub wrote commits its remote holds, which GitHub tells from their authors' emails. */
            commitAuthors(repositoryId: string, request: CommitAuthorsRequest): Promise<ProviderResult<CommitAuthors>>
            /** Quits, installs the downloaded update, and starts the new version. */
            installUpdate(): Promise<void>
            /** Fires once a newer Laneway has downloaded. */
            onUpdateReady(listener: (update: { version: string }) => void): () => void
        }
    }
}

export {}
import type { FileHistoryRequest, FileHistoryResult } from "@laneway/shared"
