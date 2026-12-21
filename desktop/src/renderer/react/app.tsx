import type { AvailableOpenRepository, FileListView } from "@laneway/shared"
import { BrandMark, GraphIcon, MoonIcon, PullRequestIcon, RedoIcon, SearchIcon, SettingsIcon, SunIcon, UndoIcon, UpdateIcon } from "@laneway/ui/icons"
import { Button } from "@laneway/ui/kit/Button"
import { ToggleButton } from "@laneway/ui/kit/ToggleButton"
import { Tooltip, TooltipTrigger } from "@laneway/ui/kit/Tooltip"
import { Activity, type ReactNode, useEffect } from "react"
import type { AppController, AppSnapshot } from "./app-controller"
import type { BackgroundFetch } from "./background-fetch"
import { BranchGraphPanel, defaultGraphWidth } from "./branch-graph"
import { CommandLensDialog } from "./command-lens-dialog"
import { CommitAgesShown } from "./commit-age"
import { ComparisonPickerDialog } from "./comparison-picker-dialog"
import { ContextMenuHost } from "./context-menu"
import { GitLockfileRemoval } from "./failure-text"
import { FileScriptsScope } from "./file-scripts"
import { GitHubOffer } from "./github-offer"
import { ReturnDialog } from "./historical-edit-banner"
import { LocalBranchDialog } from "./local-branch-dialog"
import { MissingRepository } from "./missing-repository"
import { Notices } from "./notices"
import { PublishConfirmation, PublishDialog } from "./publish-control"
import { FetchButton } from "./pull-control"
import { PullDialog } from "./pull-dialog"
import { defaultPullRequestsWidth, PullRequestsPanel } from "./pull-requests-panel"
import { RebaseDialog } from "./rebase-dialog"
import { EntryDialogs } from "./repository-entry-dialogs"
import type { IconImageApi } from "./repository-icon-images"
import { RepositoryIdentityDialog } from "./repository-identity-dialog"
import { RepositoryPanel } from "./repository-panel"
import { ScriptDialog } from "./script-dialog"
import { SettingsDialog } from "./settings-dialog"
import { Starting, StartupFailed, WorkspaceRecovery } from "./startup"
import { TourGenerations } from "./tour-generation"
import { RepositoryScope, useRepositorySnapshot, useSnapshot } from "./use-snapshot"
import { Welcome } from "./welcome"
import { CommitProvider } from "./working-changes"
import { ColumnTabs, WorkspaceColumns } from "./workspace-columns"
import { WorktreeDialog } from "./worktree-dialog"
import "./laneway.css"
import "@laneway/diff-view/diff-view.css"
import "@laneway/tour/viewer.css"

export function App({ api, controller }: { api: IconImageApi; controller: AppController }) {
    let snapshot = useSnapshot(controller)
    if (snapshot.status == "starting")
        return <Starting />
    if (snapshot.status == "failed")
        return <StartupFailed error={snapshot.error} onRetry={() => void controller.start()} />
    return (
        <FileScriptsScope value={controller}>
            <GitLockfileRemoval value={controller.removeGitLockfiles}>
                <ContextMenuHost>
                    <Shell api={api} controller={controller} snapshot={snapshot} />
                </ContextMenuHost>
            </GitLockfileRemoval>
        </FileScriptsScope>
    )
}

function Shell({ api, controller, snapshot }: { api: IconImageApi; controller: AppController; snapshot: Extract<AppSnapshot, { status: "ready" }> }) {
    let { workspace, appearance, notice } = snapshot
    let { entry, settingsController, identity, columns, worktrees, branches } = controller
    let entering = useSnapshot(entry).operation != "idle"
    // Repository operations wait for any other that is under way.
    let { busy: columnsBusy, graphView, graph } = useSnapshot(columns)
    let worktreesBusy = useSnapshot(worktrees).busy
    let branchesBusy = useSnapshot(branches).busy
    let operating = columnsBusy || worktreesBusy || branchesBusy
    let settings = useSnapshot(settingsController).settings
    let changes = useSnapshot(controller.changes)
    let pullRequests = useSnapshot(controller.pullRequests)
    let busy = snapshot.opening || entering
    useLensShortcut(controller.lens.open)
    let active = workspace.repositories.find(repository => repository.id == workspace.activeRepositoryId)
    return (
        <div className="shell">
            <Header
                onOpenLens={controller.lens.open}
                graph={active?.status == "available" ? { shown: graphView.shown, toggle: columns.toggleGraph } : undefined}
                pullRequests={active?.status == "available" && pullRequests.status == "ready"
                    ? { shown: pullRequests.panel.shown, toggle: controller.pullRequests.togglePanel }
                    : undefined}
                tabs={active?.status == "available" && <ColumnTabs columns={columns} tours={controller.tours} />}
                actions={active?.status == "available"
                    ? {
                        busy: operating,
                        fetch: { fetching: controller.fetching, repositoryId: active.id, remotes: graph && graph.availableRemotes.length > 0 },
                        undo: () => void worktrees.transition(active.id, "undo"),
                        redo: () => void worktrees.transition(active.id, "redo"),
                    }
                    : undefined}
                update={snapshot.readyUpdate ? { version: snapshot.readyUpdate, busy: busy || operating, install: controller.installUpdate } : undefined}
                appearance={appearance}
                busy={busy}
                onToggleAppearance={() => void controller.toggleAppearance()}
                onOpenSettings={settingsController.open}
            />
            {active
                ? (
                    <CommitProvider value={settings.ai?.provider}>
                        <div className="work-area">
                            <RepositoryPanel
                                repositories={workspace.repositories}
                                activeId={workspace.activeRepositoryId}
                                changes={changes}
                                api={api}
                                busy={busy}
                                onSelect={id => void controller.selectRepository(id)}
                                onReorder={ids => void controller.reorderRepositories(ids)}
                                onCustomize={identity.open}
                                onClose={id => void controller.closeRepository(id)}
                                onAdd={entry.openAdd}
                            />
                            {workspace.repositories.map(repository =>
                                repository.status == "available" && (
                                    <Activity key={repository.id} mode={repository.id == active.id ? "visible" : "hidden"}>
                                        <RepositoryWork
                                            controller={controller}
                                            repository={repository}
                                            graphWidth={snapshot.graphWidth ?? defaultGraphWidth}
                                            pullRequestsWidth={snapshot.pullRequestsWidth ?? defaultPullRequestsWidth}
                                            fileListView={snapshot.fileListView}
                                            showCommitAges={snapshot.showCommitAges}
                                        />
                                    </Activity>
                                )
                            )}
                            {active.status == "missing" && (
                                <main className="columns">
                                    <MissingRepository
                                        repository={active}
                                        onLocate={() => void controller.locateRepository(active.id)}
                                        onClose={() => void controller.closeRepository(active.id)}
                                    />
                                </main>
                            )}
                        </div>
                    </CommitProvider>
                )
                : (
                    <Welcome
                        settings={settings}
                        busy={busy}
                        onOpen={() => void controller.openRepository()}
                        onClone={() => void entry.openClone()}
                        onInitialize={() => void entry.openInitialize()}
                    />
                )}
            {workspace.persistenceError && workspace.persistenceError.code != "workspace.partial" && (
                <WorkspaceRecovery
                    error={workspace.persistenceError}
                    onReset={() => void controller.resetWorkspace()}
                />
            )}
            <EntryDialogs entry={entry} busy={snapshot.opening} />
            <SettingsDialog controller={settingsController} github={controller.github} />
            <LocalBranchDialog branches={branches} />
            <WorktreeDialog worktrees={worktrees} />
            <RebaseDialog rebase={controller.rebase} />
            <ReturnDialog edits={controller.edits} />
            <PublishConfirmation publish={controller.publish} />
            <PublishDialog publish={controller.publish} repositoryId={active?.id} />
            <PullDialog pull={controller.pull} onResolve={(_repositoryId, branch) => columns.open(`branch:refs/heads/${branch}`)} />
            <CommandLensDialog controller={controller} workspace={workspace} />
            <ComparisonPickerDialog picker={controller.comparisonPicker} />
            <RepositoryIdentityDialog editor={identity} repositories={workspace.repositories} api={api} />
            <ScriptDialog scripts={controller.scripts} workspace={workspace} />
            <TourGenerations tours={controller.tours} />
            <GitHubOffer
                github={controller.github}
                onSignIn={() => {
                    settingsController.openAccounts()
                    void controller.github.signIn()
                }}
            />
            <Notices controller={controller} notice={notice} />
        </div>
    )
}

/**
 * A repository's Branch Graph, Pull Requests Panel, and Workspace Columns. Every open repository keeps its own, hidden
 * while another shows, so switching back shows them as they were, scrolled where they were, without drawing them again.
 */
function RepositoryWork({ controller, repository, graphWidth, pullRequestsWidth, fileListView, showCommitAges }: {
    controller: AppController
    repository: AvailableOpenRepository
    graphWidth: number
    pullRequestsWidth: number
    fileListView: FileListView
    showCommitAges: boolean
}) {
    let snapshot = useRepositorySnapshot(controller.columns, repository.id)
    let pullRequests = useRepositorySnapshot(controller.pullRequests, repository.id)
    // A repository that hasn't shown yet has nothing to draw.
    if (!snapshot)
        return null
    return (
        <RepositoryScope value={repository.id}>
            {snapshot.graphView.shown && (
                <BranchGraphPanel
                    controller={controller}
                    repositoryId={repository.id}
                    snapshot={snapshot}
                    width={graphWidth}
                    onResize={width => void controller.setGraphWidth(width)}
                />
            )}
            {/* Signing out, or choosing a remote that isn't on GitHub, leaves nothing for the panel to show. */}
            {pullRequests?.status == "ready" && pullRequests.panel.shown && (
                <PullRequestsPanel
                    controller={controller}
                    snapshot={pullRequests}
                    width={pullRequestsWidth}
                    onResize={width => void controller.setPullRequestsWidth(width)}
                />
            )}
            <main className="columns">
                <CommitAgesShown value={showCommitAges}>
                    <WorkspaceColumns
                        controller={controller}
                        repositoryId={repository.id}
                        mainWorktree={repository.info.mainWorktree}
                        snapshot={snapshot}
                        fileListView={fileListView}
                    />
                </CommitAgesShown>
            </main>
        </RepositoryScope>
    )
}

interface HeaderProps {
    onOpenLens(): void
    /** The open repository's Branch Graph, which shows beside its columns. */
    graph?: { shown: boolean; toggle(): void }
    /** The open repository's Pull Requests Panel, which shows after its Branch Graph; absent unless its pull requests can be read. */
    pullRequests?: { shown: boolean; toggle(): void }
    tabs: ReactNode
    /** The open repository's operations; absent when none is open. */
    actions?: { busy: boolean; fetch: { fetching: BackgroundFetch; repositoryId: string; remotes?: boolean }; undo(): void; redo(): void }
    /** A newer Laneway, downloaded; it can't restart into it while an operation is under way. */
    update?: { version: string; busy: boolean; install(): void }
    appearance: "light" | "dark"
    busy: boolean
    onToggleAppearance(): void
    onOpenSettings(): void
}

function Header({ onOpenLens, graph, pullRequests, tabs, actions, update, appearance, busy, onToggleAppearance, onOpenSettings }: HeaderProps) {
    let appearanceLabel = appearance == "dark" ? "Switch to light appearance" : "Switch to dark appearance"
    return (
        <header className="header drag-region">
            {actions?.busy && <div className="columns-progress operation-progress" role="progressbar" aria-label="Git operation in progress" />}
            <span className="brand">
                <BrandMark />
                Laneway
            </span>
            {graph && (
                <TooltipTrigger>
                    <ToggleButton
                        variant="quiet"
                        aria-label={graph.shown ? "Hide Branch Graph" : "Show Branch Graph"}
                        isSelected={graph.shown}
                        onChange={graph.toggle}
                    >
                        <GraphIcon />
                    </ToggleButton>
                    <Tooltip>{graph.shown ? "Hide Branch Graph" : "Show Branch Graph"}</Tooltip>
                </TooltipTrigger>
            )}
            {pullRequests && (
                <TooltipTrigger>
                    <ToggleButton
                        variant="quiet"
                        aria-label={pullRequests.shown ? "Hide Pull Requests" : "Show Pull Requests"}
                        isSelected={pullRequests.shown}
                        onChange={pullRequests.toggle}
                    >
                        <PullRequestIcon />
                    </ToggleButton>
                    <Tooltip>{pullRequests.shown ? "Hide Pull Requests" : "Show Pull Requests"}</Tooltip>
                </TooltipTrigger>
            )}
            {tabs}
            <span className="spacer" />
            <HeaderButton label="Command Lens" tooltip="Command Lens (Ctrl+K)" onPress={onOpenLens}>
                <SearchIcon />
            </HeaderButton>
            {actions && (
                <>
                    <FetchButton {...actions.fetch} />
                    <span className="header-divider" />
                    <HeaderButton label="Undo last operation" tooltip="Undo (Ctrl+Z)" isDisabled={actions.busy} onPress={actions.undo}>
                        <UndoIcon />
                    </HeaderButton>
                    <HeaderButton label="Redo operation" tooltip="Redo (Ctrl+Shift+Z)" isDisabled={actions.busy} onPress={actions.redo}>
                        <RedoIcon />
                    </HeaderButton>
                </>
            )}
            <span className="header-divider" />
            {update && (
                <TooltipTrigger>
                    <Button variant="secondary" isDisabled={update.busy} onPress={update.install}>
                        <UpdateIcon />
                        Restart to update
                    </Button>
                    <Tooltip>Restart into Laneway {update.version}</Tooltip>
                </TooltipTrigger>
            )}
            <HeaderButton label={appearanceLabel} onPress={onToggleAppearance}>
                {appearance == "dark" ? <SunIcon /> : <MoonIcon />}
            </HeaderButton>
            <HeaderButton label="Settings" isDisabled={busy} onPress={onOpenSettings}>
                <SettingsIcon />
            </HeaderButton>
        </header>
    )
}

// Ctrl+K opens the Command Lens from anywhere.
function useLensShortcut(open: () => void) {
    useEffect(() => {
        let keyDown = (event: KeyboardEvent) => {
            if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() == "k") {
                event.preventDefault()
                open()
            }
        }
        window.addEventListener("keydown", keyDown)
        return () => window.removeEventListener("keydown", keyDown)
    }, [open])
}

function HeaderButton({ label, tooltip = label, children, isDisabled, onPress }: {
    label: string
    tooltip?: string
    children: ReactNode
    isDisabled?: boolean
    onPress?: () => void
}) {
    return (
        <TooltipTrigger>
            <Button variant="quiet" aria-label={label} isDisabled={isDisabled} onPress={onPress}>{children}</Button>
            <Tooltip>{tooltip}</Tooltip>
        </TooltipTrigger>
    )
}
