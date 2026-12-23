import type { BranchGraph, FileListView, WorktreeRecovery, WorktreeRequest } from "@laneway/shared"
import clsx from "clsx"
import { type DragEvent, type KeyboardEvent, memo, type MouseEvent, type ReactNode, type RefObject, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { Button as AriaButton, ToggleButton, useDrop } from "react-aria-components"
import type { AppController } from "../app/app-controller"
import { branchDragType } from "../branch-graph/branch-graph"
import { MissingWorktree, WorktreeMenu, WorktreeTitle } from "../branch-graph/worktree-controls"
import { DiffColumn, minimumDiffColumnWidth } from "../inspection/diff-column"
import { CommitDiffColumn, FileHistoryColumn, HostedDiffScope } from "../inspection/file-history"
import { FileListViewMenu } from "../inspection/file-list"
import { type AuxiliaryView, type ColumnInspection, type CommitDiffView, type FileHistoryView, hostedView, type Inspection, type InspectionSnapshot } from "../inspection/inspection"
import { usePullRequestNotes } from "../pull-requests/pull-request-column"
import { branchPullRequest } from "../pull-requests/pull-requests"
import { PullRequestStateIcon } from "../pull-requests/pull-requests-panel"
import { ScriptButton } from "../scripts/script-button"
import { useRepositorySnapshot, useScopedSnapshotValue, useSnapshot } from "../state/use-snapshot"
import { type Publish, publishBranches } from "../sync/publish"
import { GenerateTourButton, TourColumn } from "../tours/tour-column"
import { minimumTourColumnWidth, rowOrder, type TourColumnView, tourColumnWidth, type Tours, type ToursSnapshot } from "../tours/tours"
import { ColumnDivider } from "../ui/column-divider"
import { Hint, IconButton } from "../ui/controls"
import { FailureText } from "../ui/failure-text"
import { ArchiveIcon, BranchIcon, ChevronDownIcon, CloseIcon, CollapseColumnIcon, CompareIcon, ExpandColumnIcon, FolderIcon, GitHubIcon, MaximizeIcon, OpenColumnIcon, PullRequestIcon, RestoreIcon, SearchIcon, SwapIcon, TourIcon, WarningIcon } from "../ui/icons"
import { Button } from "../ui/kit/Button"
import { Menu, MenuItem, MenuTrigger, Text } from "../ui/kit/Menu"
import { Tab, TabList, Tabs } from "../ui/kit/Tabs"
import { Tooltip, TooltipTrigger } from "../ui/kit/Tooltip"
import { defaultAuxiliaryColumnWidth } from "../workspace/auxiliary-columns"
import { type BranchWorkspace, type ColumnsSnapshot, type ColumnView, defaultColumnWidth, minimumColumnWidth } from "../workspace/branch-workspace"
import { workspaceGraph } from "../workspace/worktree-columns"
import { ColumnBody, columnRoot, ColumnScopes } from "./column-body"
import { columnDropTarget, columnSpans } from "./column-drag"
import { ColumnFilter } from "./column-filter"
import { navigationKeyDown } from "./column-navigation"
import { ComparisonWorkingChanges } from "./comparison-working-changes"

// Polls together with window focus: a hidden or unfocused window waits.
let pollInterval = 5_000

/**
 * A repository's Workspace Columns, side by side, each resizable, collapsible, and movable. They follow their own
 * controllers, so the app's snapshot, which changes with each Workspace State update such as a repository's new icon,
 * doesn't re-render every row. `snapshot` is the repository's own, which stays put while another repository shows.
 */
export const WorkspaceColumns = memo(function WorkspaceColumns({ controller, repositoryId, mainWorktree, snapshot, fileListView }: {
    controller: AppController
    repositoryId: string
    /** Where a tour's File Scripts run when none of its branches is checked out. */
    mainWorktree: string
    snapshot: ColumnsSnapshot
    fileListView: FileListView
}) {
    let { columns, inspection, tours } = controller
    let current = useRepositorySnapshot(inspection, repositoryId)
    let opened = useSyncExternalStore(tours.subscribe, () => tours.snapshotFor(repositoryId))
    let dragging = useRef<{ id: string; dropped: boolean }>(undefined)
    let graph = useMemo(() => snapshot.graph && workspaceGraph(snapshot.graph), [snapshot.graph])
    useRefreshes(columns)
    useUndo(controller, repositoryId)
    useReveal(repositoryId, snapshot.revealed)
    useMaximized(repositoryId, snapshot.maximizedId)
    useAuxiliaryFocus(repositoryId, current?.focused)
    useAuxiliaryFocus(repositoryId, current?.revealed, false)
    useTourFocus(repositoryId, opened)
    usePublishReviews(controller.publish, snapshot, graph, current)

    // Escape restores a maximized column's width.
    useEffect(() => {
        if (!snapshot.maximizedId)
            return
        let restore = (event: globalThis.KeyboardEvent) => {
            if (event.key == "Escape" && !event.defaultPrevented)
                columns.restore()
        }
        window.addEventListener("keydown", restore)
        return () => window.removeEventListener("keydown", restore)
    }, [columns, snapshot.maximizedId])

    if (snapshot.loading && !snapshot.graph)
        return <div className="columns-progress" role="progressbar" aria-label="Loading repository" />
    if (snapshot.error && !snapshot.graph) {
        return (
            <section className="columns-message" role="alert">
                <p>{snapshot.error}</p>
                <Button variant="secondary" onPress={() => void columns.refresh(false)}>Retry</Button>
            </section>
        )
    }
    if (snapshot.columns.length == 0 && opened.columns.length == 0) {
        return (
            <section className="columns-message">
                <strong>Open a branch</strong>
                <p>Select a Branch Node, then use Open or Enter.</p>
            </section>
        )
    }

    let header = {
        start(column: ColumnView, event: DragEvent) {
            dragging.current = { id: column.id, dropped: false }
            event.dataTransfer.effectAllowed = "move"
            event.dataTransfer.setData("text/plain", column.id)
        },
        end() {
            if (dragging.current && !dragging.current.dropped)
                columns.cancelDrag()
            dragging.current = undefined
        },
    }
    // A dragged column moves as the pointer crosses the row, and drops anywhere on it. The row takes the drag
    // before anything inside it, so drop targets within the columns, such as a header's branch drop, never see it.
    let rowDrag = (event: DragEvent<HTMLElement>) => {
        if (!dragging.current)
            return
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = "move"
        let target = event.type == "dragover" && columnDropTarget(columnSpans(event.currentTarget), dragging.current.id, event.clientX)
        if (target)
            columns.dragOver(dragging.current.id, target)
    }
    let rowDrop = (event: DragEvent) => {
        if (!dragging.current)
            return
        event.preventDefault()
        event.stopPropagation()
        dragging.current.dropped = true
        columns.drop(dragging.current.id)
    }
    return (
        <section className="column-row" data-repository-id={repositoryId} onDragEnterCapture={rowDrag} onDragOverCapture={rowDrag} onDropCapture={rowDrop}>
            {rowOrder(snapshot.columns, opened.columns).map(item => {
                if (item.kind == "tour") {
                    let { view } = item
                    return <TourGroup key={view.id} view={view} root={mainWorktree} controller={controller} maximized={opened.maximizedId == view.id} />
                }
                let { column } = item
                // A collapsed column hides its auxiliary columns, and a column without its files has none to show.
                let auxiliary = column.collapsed || column.kind == "recovery" || column.worktree?.missing ? [] : current?.auxiliary[column.id] ?? []
                let attached = auxiliary.length > 0
                // Only a column showing a diff column maximizes, sharing the row's view with its auxiliary columns at
                // its own width.
                let maximizable = auxiliary.some(view => view.kind == "diff")
                let maximized = maximizable && snapshot.maximizedId == column.id
                // Every column has its group, so maximizing one changes only its class and nothing in it mounts again.
                return (
                    <div key={column.id} className={clsx("column-group", maximized && "maximized")}>
                        <ColumnFrame
                            column={column}
                            snapshot={snapshot}
                            inspected={current}
                            graph={graph!}
                            controller={controller}
                            fileListView={fileListView}
                            header={header}
                            attached={attached}
                            maximizable={maximizable}
                            maximized={maximized}
                        />
                        {!column.collapsed && (
                            <ColumnDivider
                                label="Resize branch column"
                                width={column.width}
                                minimum={minimumColumnWidth}
                                defaultWidth={defaultColumnWidth}
                                attached={attached}
                                onResize={width => columns.resize(column.id, width)}
                            />
                        )}
                        {auxiliary.flatMap((view, index) => {
                            // The last one beside a maximized column takes the space the others leave.
                            let last = index == auxiliary.length - 1
                            return [
                                <AuxiliaryFrame
                                    key={view.id}
                                    repositoryId={repositoryId}
                                    view={view}
                                    column={column}
                                    inspected={current}
                                    graph={graph!}
                                    controller={controller}
                                    fileListView={fileListView}
                                    maximized={maximized}
                                />,
                                !(maximized && last) && (
                                    <ColumnDivider
                                        key={`${view.id}:divider`}
                                        label="Resize auxiliary column"
                                        width={view.width}
                                        minimum={view.kind == "diff" ? minimumDiffColumnWidth : minimumColumnWidth}
                                        defaultWidth={defaultAuxiliaryColumnWidth}
                                        attached={!last}
                                        onResize={width => controller.inspection.resizeAuxiliary(view.id, width)}
                                    />
                                ),
                            ]
                        })}
                    </div>
                )
            })}
        </section>
    )
})

/** A Tour Column with the divider that resizes it; maximized, it fills the row's view. */
function TourGroup({ view, root, controller, maximized }: { view: TourColumnView; root: string; controller: AppController; maximized: boolean }) {
    return (
        <div className={clsx("column-group tour-group", maximized && "maximized")}>
            <TourColumn view={view} root={root} tours={controller.tours} maximized={maximized} />
            {!maximized && (
                <ColumnDivider
                    label="Resize tour column"
                    width={view.width}
                    minimum={minimumTourColumnWidth}
                    defaultWidth={tourColumnWidth}
                    onResize={width => controller.tours.resize(view.id, width)}
                />
            )}
        </div>
    )
}

interface HeaderDrag {
    start(column: ColumnView, event: DragEvent): void
    end(): void
}

function ColumnFrame({ column, snapshot, inspected, graph, controller, fileListView, header, attached, maximizable, maximized }: {
    column: ColumnView
    snapshot: ColumnsSnapshot
    /** The active repository's files, once the inspection has them. */
    inspected?: InspectionSnapshot
    /** The Branch Graph with each local branch as its own node, as the columns show them. */
    graph: BranchGraph
    controller: AppController
    fileListView: FileListView
    header: HeaderDrag
    /** Whether auxiliary columns join onto its card. */
    attached: boolean
    /** Whether it shows a diff column, which it can maximize with. */
    maximizable: boolean
    /** Whether it is maximized beside its auxiliary columns, keeping its own width. */
    maximized: boolean
}) {
    let { columns } = controller
    let worktreeBusy = useSnapshot(controller.worktrees).busy
    let busy = snapshot.busy || worktreeBusy
    let prepare = (request: WorktreeRequest) => void controller.worktrees.prepare(snapshot.repositoryId!, request, { columnId: column.id })
    let files = inspected?.columns[column.id]
    let headerRef = useRef<HTMLElement>(null)
    // A branch dragged from the Branch Graph onto a worktree column's header switches that worktree to it, unless
    // it is in a Historical Edit.
    let switchable = column.kind != "recovery" && column.kind != "comparison" && column.worktree != undefined && !column.worktree.missing
        && !column.worktree.historicalEdit
    let { dropProps, isDropTarget } = useDrop({
        ref: headerRef,
        isDisabled: !switchable,
        getDropOperation: types => types.has(branchDragType) ? "move" : "cancel",
        async onDrop(event) {
            let item = event.items.find(candidate => candidate.kind == "text" && candidate.types.has(branchDragType))
            if (item?.kind == "text" && column.worktree)
                prepare({ action: "switch", path: column.worktree.path, branch: await item.getText(branchDragType), move: true })
        },
    })
    let filterButton = useRef<HTMLButtonElement>(null)
    let filterInput = useRef<HTMLInputElement>(null)
    let filterable = column.kind != "recovery"
    // A comparison's, a pull request's, or a stash's one list, which only reads, opens in the diff column from the header.
    let readOnlyList = column.kind == "comparison" || column.kind == "pull-request" ? "comparison" : column.kind == "stash" ? "stash" : undefined
    let branchPullRequests = useScopedSnapshotValue(controller.pullRequests, pullRequests => pullRequests.branches)
    let provider = useScopedSnapshotValue(controller.pullRequests, pullRequests => pullRequests.provider)
    let pullRequest = column.kind == "branch" ? branchPullRequest(branchPullRequests, graph, column.branch) : undefined
    // A filter that is already open takes focus again; a new one focuses its field as it shows.
    let openFilter = () => {
        controller.inspection.openFilter(column.id)
        filterInput.current?.focus()
    }
    let closeFilter = () => {
        controller.inspection.closeFilter(column.id)
        filterButton.current?.focus({ preventScroll: true })
    }
    // F2 renames a branch column's branch and Delete deletes it, from anywhere in the column but a field.
    // Ctrl+Shift+< and > move the column; it keeps focus in its new place. Ctrl+F filters its files and Escape
    // closes the filter.
    let keyDown = (event: KeyboardEvent) => {
        let editing = event.target instanceof HTMLElement && event.target.closest("input, textarea, select")
        if (filterable && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() == "f") {
            event.preventDefault()
            event.stopPropagation()
            openFilter()
            return
        }
        if (event.key == "Escape" && files?.filter && !event.defaultPrevented) {
            event.preventDefault()
            event.stopPropagation()
            closeFilter()
            return
        }
        if (column.kind == "branch" && (event.key == "F2" || event.key == "Delete") && !editing && !event.defaultPrevented) {
            event.preventDefault()
            if (event.key == "F2" && column.branch.localRefs.length > 0)
                controller.branches.rename(snapshot.repositoryId!, column.branch)
            else if (event.key == "Delete" && column.branch.localRefs.length > 0)
                void controller.branches.delete(snapshot.repositoryId!, column.branch)
            return
        }
        if (!event.ctrlKey || !event.shiftKey || (event.key != "<" && event.key != ">"))
            return
        event.preventDefault()
        columns.move(column.id, event.key == "<" ? -1 : 1)
        requestAnimationFrame(() => {
            let element = columnElement(snapshot.repositoryId!, column.id)
            element?.focus({ preventScroll: true })
            element?.scrollIntoView({ block: "nearest", inline: "nearest" })
        })
    }
    // An expanded column scrolls into view once it has its width.
    let expand = () => {
        columns.toggleCollapsed(column.id)
        requestAnimationFrame(() =>
            columnElement(snapshot.repositoryId!, column.id)?.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" })
        )
    }
    // Like a window's title bar, a double-click maximizes; the header's own controls keep theirs.
    let toggleMaximized = (event: MouseEvent) => {
        if (maximizable && !(event.target instanceof Element && event.target.closest("button, input, select, textarea, a, [role=menu]")))
            columns.toggleMaximized(column.id)
    }
    return (
        <article
            className={clsx("column", column.collapsed && "collapsed", column.worktree?.missing && "missing", attached && "attached")}
            data-column-id={column.id}
            aria-label={column.name}
            tabIndex={-1}
            style={column.collapsed ? undefined : { width: column.width }}
            onFocus={() => {
                columns.focus(column.id)
                controller.tours.deselect(snapshot.repositoryId!)
            }}
            onKeyDown={keyDown}
            onKeyDownCapture={event => filterable && navigationKeyDown(event, files?.diffColumn != undefined)}
        >
            {column.collapsed
                ? (
                    <Hint text={column.worktree?.path ?? column.name} placement="end">
                        <button type="button" className="expand-column" aria-label={`Expand ${column.name}`} onClick={expand}>
                            <ExpandColumnIcon className="expand-column-icon" />
                            <span className="expand-column-name">{column.name}</span>
                            <span className="expand-column-summary">{workingSummary(column, files)}</span>
                        </button>
                    </Hint>
                )
                : (
                    <>
                        <Hint text="Drag to reorder · Ctrl+Shift+< / >">
                            <header
                                {...dropProps}
                                ref={headerRef}
                                className="column-header"
                                data-drop-target={isDropTarget || undefined}
                                draggable
                                onDoubleClick={toggleMaximized}
                                onDragStart={event => header.start(column, event)}
                                onDragEnd={header.end}
                            >
                                <IconButton className="column-collapse" label={`Collapse ${column.name}`} onPress={() => columns.toggleCollapsed(column.id)}>
                                    <CollapseColumnIcon />
                                </IconButton>
                                <ColumnKind column={column} />
                                {column.worktree && column.kind != "recovery"
                                    ? <WorktreeTitle name={column.name} worktree={column.worktree} />
                                    : (
                                        <div className="column-title">
                                            <h2 className="column-name">{column.name}</h2>
                                        </div>
                                    )}
                                <div className="column-actions" data-controls>
                                    {column.worktree && !column.worktree.missing && column.kind != "recovery" && (
                                        <ScriptButton scripts={controller.scripts} repositoryId={snapshot.repositoryId!} path={column.worktree.path} />
                                    )}
                                    {column.kind == "branch" && (column.branch.unresolved || files?.conflictsOnly) && (
                                        <TooltipTrigger>
                                            <ToggleButton
                                                className="icon-button conflicts-only"
                                                aria-label="Show only conflicted commits"
                                                isSelected={files?.conflictsOnly == true}
                                                onChange={selected => controller.inspection.setConflictsOnly(column.id, selected)}
                                            >
                                                <WarningIcon />
                                            </ToggleButton>
                                            <Tooltip>Show only conflicted commits</Tooltip>
                                        </TooltipTrigger>
                                    )}
                                    {filterable && (
                                        <TooltipTrigger>
                                            <AriaButton
                                                ref={filterButton}
                                                className="icon-button"
                                                aria-label="Filter files"
                                                aria-expanded={files?.filter != undefined}
                                                onPress={openFilter}
                                            >
                                                <SearchIcon />
                                            </AriaButton>
                                            <Tooltip>Filter files (Ctrl+F)</Tooltip>
                                        </TooltipTrigger>
                                    )}
                                    {(column.kind == "branch" || column.kind == "virtual") && (
                                        <WorktreeMenu
                                            column={column}
                                            graph={graph}
                                            busy={busy}
                                            onPrepare={prepare}
                                            chooseDirectory={controller.chooseDirectory}
                                            onShowCommitAges={shown => void controller.setShowCommitAges(shown)}
                                        />
                                    )}
                                    {pullRequest && (
                                        <IconButton
                                            label={`Open pull request #${pullRequest.number}`}
                                            onPress={() => controller.pullRequests.open(pullRequest, column.id)}
                                        >
                                            <PullRequestStateIcon pullRequest={pullRequest} decorative />
                                        </IconButton>
                                    )}
                                    {column.kind == "pull-request" && (
                                        <IconButton
                                            label="Open on GitHub"
                                            isDisabled={!provider}
                                            onPress={() => {
                                                if (provider)
                                                    controller.inspection.openLink(`${provider.url}/pull/${column.number}`)
                                            }}
                                        >
                                            <GitHubIcon />
                                        </IconButton>
                                    )}
                                    {column.kind == "comparison" && (
                                        <>
                                            <IconButton label="Swap sides" onPress={() => columns.swapComparison(column.id)}>
                                                <SwapIcon />
                                            </IconButton>
                                            <ComparisonWorkingChanges
                                                comparison={column.comparison}
                                                onChange={(side, include) => columns.setIncludeWorking(column.id, side, include)}
                                            />
                                        </>
                                    )}
                                    {readOnlyList && (
                                        <>
                                            <FileListViewMenu
                                                label={`File list view for ${column.name}`}
                                                view={fileListView}
                                                onChange={view => void controller.setFileListView(view)}
                                            />
                                            <TooltipTrigger>
                                                <ToggleButton
                                                    className="icon-button"
                                                    aria-label="Open diff column"
                                                    isSelected={files?.diffColumn != undefined}
                                                    isDisabled={!files?.files[readOnlyList]?.inventory?.files.some(file => !file.ignored)}
                                                    onChange={() => controller.inspection.openDiffColumn(column.id, readOnlyList)}
                                                >
                                                    <OpenColumnIcon />
                                                </ToggleButton>
                                                <Tooltip>Open diff column</Tooltip>
                                            </TooltipTrigger>
                                        </>
                                    )}
                                    {maximizable && (
                                        <IconButton
                                            label={maximized ? "Restore column" : "Maximize column"}
                                            onPress={() => columns.toggleMaximized(column.id)}
                                        >
                                            {maximized ? <RestoreIcon /> : <MaximizeIcon />}
                                        </IconButton>
                                    )}
                                    {!column.worktree && column.kind != "recovery" && (
                                        <IconButton label="Close column" onPress={() => columns.close(column.id)}>
                                            <CloseIcon />
                                        </IconButton>
                                    )}
                                </div>
                            </header>
                        </Hint>
                        {filterable && files?.filter && (
                            <ColumnFilter
                                filter={files.filter}
                                inputRef={filterInput}
                                onChange={filter => controller.inspection.setFilter(column.id, filter)}
                                onClose={closeFilter}
                            />
                        )}
                        {column.worktree?.missing && column.kind != "recovery" && (
                            <MissingWorktree worktree={column.worktree} busy={busy} onPrepare={prepare} chooseDirectory={controller.chooseDirectory} />
                        )}
                        {column.kind == "recovery"
                            ? (
                                <RecoveryPanel
                                    recovery={column.recovery}
                                    busy={snapshot.recoveryBusy != undefined}
                                    error={snapshot.recoveryErrors[column.recovery.operationId]}
                                    onResolve={action => void columns.recover(column.recovery, action)}
                                />
                            )
                            : (
                                <ColumnBody
                                    controller={controller}
                                    repositoryId={snapshot.repositoryId!}
                                    graph={graph}
                                    column={column}
                                    inspected={files}
                                    blocked={snapshot.blocked}
                                    busy={busy}
                                    view={fileListView}
                                    onViewChange={view => void controller.setFileListView(view)}
                                />
                            )}
                    </>
                )}
        </article>
    )
}

/** The column's kind as an icon: a worktree's folder, a branch, a recovery, a comparison, a stash, or a pull request. */
export function ColumnKind({ column, plain }: { column: ColumnView; plain?: boolean }) {
    let Icon = column.identity == "branch"
        ? BranchIcon
        : column.identity == "recovery"
        ? WarningIcon
        : column.identity == "comparison"
        ? CompareIcon
        : column.identity == "stash"
        ? ArchiveIcon
        : column.identity == "pull-request"
        ? PullRequestIcon
        : FolderIcon
    let icon = (
        <span className="column-kind" data-identity={column.identity}>
            <Icon />
        </span>
    )
    return plain ? icon : <Hint text={column.description}>{icon}</Hint>
}

/**
 * The header's tabs: one per open column, Tour Columns among them in the row's order, the focused one selected;
 * choosing one brings its column into view. Tabs that don't fit scroll, with the wheel or to the focused one, and a
 * menu beside them lists every column.
 */
export function ColumnTabs({ columns, tours }: { columns: BranchWorkspace; tours: Tours }) {
    let snapshot = useSnapshot(columns)
    let repositoryId = snapshot.repositoryId
    let opened = useSyncExternalStore(tours.subscribe, () => repositoryId ? tours.snapshotFor(repositoryId) : undefined)
    let items = useMemo(() => rowOrder(snapshot.columns, opened?.columns ?? []), [snapshot.columns, opened])
    let selected = opened?.selectedId ?? snapshot.focusedId ?? (items[0]?.kind == "tour" ? items[0].view.id : items[0]?.column.id)
    let list = useRef<HTMLDivElement>(null)
    let overflowing = useTabScrolling(list, items, selected)
    if (items.length == 0 || !selected || !repositoryId)
        return null
    let show = (id: string, focus: boolean) => {
        if (opened?.columns.some(view => view.id == id))
            return tours.select(id, true, focus)
        tours.deselect(repositoryId)
        columns.focus(id)
        let element = columnElement(snapshot.repositoryId!, id)
        if (id == snapshot.maximizedId)
            showMaximized(snapshot.repositoryId!, id)
        else
            element?.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" })
        if (focus)
            (element?.querySelector<HTMLElement>(".expand-column") ?? element)?.focus({ preventScroll: true })
    }
    // Arrow keys move between tabs, and Enter shows the column, which takes focus. A click shows it and leaves focus
    // on its tab: the browser focuses the tab after the press, and React Aria would take that focus, following one
    // moved during the press, as programmatic, re-rendering every list that shows focus, twice per click.
    return (
        <>
            <Tabs aria-label="Open columns" keyboardActivation="manual" selectedKey={selected}>
                <TabList ref={list} aria-label="Open columns" className="react-aria-TabList column-tabs">
                    {items.map(item =>
                        item.kind == "tour"
                            ? (
                                <Tab
                                    key={item.view.id}
                                    id={item.view.id}
                                    className="react-aria-Tab column-tab"
                                    onPressStart={event => show(item.view.id, event.pointerType == "keyboard" || event.pointerType == "virtual")}
                                >
                                    <TourKind />
                                    <span className="column-tab-name">{item.view.session.tour.title}</span>
                                </Tab>
                            )
                            : (
                                <Tab
                                    key={item.column.id}
                                    id={item.column.id}
                                    className={clsx("react-aria-Tab column-tab", item.column.collapsed && "collapsed")}
                                    onPressStart={event => show(item.column.id, event.pointerType == "keyboard" || event.pointerType == "virtual")}
                                >
                                    <ColumnKind column={item.column} />
                                    <span className="column-tab-name">{item.column.name}</span>
                                </Tab>
                            )
                    )}
                </TabList>
            </Tabs>
            {overflowing && (
                <MenuTrigger>
                    <TooltipTrigger>
                        <Button variant="quiet" aria-label="All open columns">
                            <ChevronDownIcon />
                        </Button>
                        <Tooltip>All open columns</Tooltip>
                    </TooltipTrigger>
                    <Menu aria-label="All open columns" selectionMode="single" selectedKeys={[selected]} onAction={id => show(String(id), false)}>
                        {items.map(item =>
                            item.kind == "tour"
                                ? (
                                    <MenuItem key={item.view.id} id={item.view.id} textValue={item.view.session.tour.title}>
                                        <TourKind plain />
                                        <Text slot="label">{item.view.session.tour.title}</Text>
                                    </MenuItem>
                                )
                                : (
                                    <MenuItem key={item.column.id} id={item.column.id} textValue={item.column.name}>
                                        <ColumnKind column={item.column} plain />
                                        <Text slot="label">{item.column.name}</Text>
                                    </MenuItem>
                                )
                        )}
                    </Menu>
                </MenuTrigger>
            )}
        </>
    )
}

/** A Tour Column's tab icon. */
function TourKind({ plain }: { plain?: boolean }) {
    let icon = (
        <span className="column-kind" data-identity="tour">
            <TourIcon />
        </span>
    )
    return plain ? icon : <Hint text="Tour">{icon}</Hint>
}

/**
 * Scrolls the header's tabs when they don't all fit: the wheel moves along them, and the focused column's tab comes
 * into view. Returns whether they overflow, which is when the menu of every column shows.
 */
function useTabScrolling(list: RefObject<HTMLDivElement | null>, columns: readonly unknown[], focusedId?: string) {
    let [overflowing, setOverflowing] = useState(false)
    useEffect(() => {
        let element = list.current
        if (!element)
            return
        // Measured on the next frame, since showing the menu's button narrows the tabs. Once shown, the button stays
        // until the tabs fit beside it, so it can't flicker at the width where they only fit without it.
        let frame = 0
        let measure = () => {
            cancelAnimationFrame(frame)
            frame = requestAnimationFrame(() => setOverflowing(element.scrollWidth > element.clientWidth))
        }
        let resize = new ResizeObserver(measure)
        resize.observe(element)
        measure()
        // A mouse's wheel turns vertically, and the tabs have nowhere to go but sideways.
        let wheel = (event: WheelEvent) => {
            if (!event.deltaX && !event.shiftKey)
                element.scrollLeft += event.deltaY
        }
        element.addEventListener("wheel", wheel, { passive: true })
        return () => {
            cancelAnimationFrame(frame)
            resize.disconnect()
            element.removeEventListener("wheel", wheel)
        }
    }, [list, columns])
    // The tabs scroll themselves rather than through scrollIntoView, which would scroll the columns' row too.
    useEffect(() => {
        let element = list.current
        let tab = element?.querySelector("[role=tab][aria-selected=true]")
        if (!element || !tab)
            return
        let [view, box] = [element.getBoundingClientRect(), tab.getBoundingClientRect()]
        let left = box.left < view.left ? box.left - view.left : Math.max(0, box.right - view.right)
        if (left)
            element.scrollBy({ left, behavior: "smooth" })
    }, [list, focusedId, overflowing])
    return overflowing
}

/** An auxiliary column beside the Workspace Column it descends from, sharing that column's scopes. */
function AuxiliaryFrame({ repositoryId, view, column, inspected, graph, controller, fileListView, maximized }: {
    repositoryId: string
    view: AuxiliaryView
    column: ColumnView
    inspected?: InspectionSnapshot
    graph: BranchGraph
    controller: AppController
    fileListView: FileListView
    maximized: boolean
}) {
    let stacked = column.worktree != undefined && column.kind != "recovery"
    let root = columnRoot(column)
    let { inspection } = controller
    // A diff column opened from a Commit Diff column shows that column's files, laid out as it lays them out.
    let host = view.kind == "diff" ? hostedView(inspected?.auxiliary[column.id] ?? [], view.ownerId) : undefined
    // A Pull Request Column's diff column shows its review threads among its files' lines.
    let notes = usePullRequestNotes(controller.pullRequests, inspection, repositoryId, column, inspected?.columns[column.id])
    let owner = view.kind == "commit" ? view.host : host?.host ?? inspected?.columns[column.id]
    let tourButton = view.kind != "history"
        && <GenerateTourButton
            tours={controller.tours}
            repositoryId={repositoryId}
            afterId={column.id}
            inspected={owner}
            group={view.kind == "commit" ? view.entry.objectId : view.group}
        />
    // Closing it returns focus to the column it was opened from.
    let returnFocus = () =>
        requestAnimationFrame(() => {
            let source = auxiliaryElement(repositoryId, view.sourceId) ?? columnElement(repositoryId, view.sourceId)
            source?.focus({ preventScroll: true })
        })
    return (
        <ColumnScopes controller={controller} repositoryId={repositoryId} graph={graph} column={column}>
            {view.kind == "diff"
                ? (
                    <MaybeHostedDiffScope host={host} inspection={inspection}>
                        <DiffColumn
                            view={view}
                            sourceName={host?.kind == "commit" ? host.entry.subject : column.name}
                            stacked={stacked}
                            inspected={owner}
                            eligible={host ? host.eligible.includes(view.group) : view.group != "comparison" && view.group != "stash"}
                            tourButton={tourButton}
                            notes={host ? undefined : notes}
                            listView={fileListView}
                            inspection={inspection}
                            root={root}
                            maximized={maximized}
                            onMaximize={() => controller.columns.toggleMaximized(column.id)}
                            onClose={returnFocus}
                        />
                    </MaybeHostedDiffScope>
                )
                : view.kind == "history"
                ? (
                    <FileHistoryColumn
                        compareWith={ref => controller.comparisonPicker.open(ref, column.id)}
                        history={view}
                        inspection={inspection}
                        view={fileListView}
                        root={view.source.kind == "worktree" ? view.source.worktreePath : root}
                        stacked={stacked}
                        onClose={returnFocus}
                    />
                )
                : (
                    <CommitDiffColumn
                        tourButton={tourButton}
                        commit={view}
                        inspection={inspection}
                        view={fileListView}
                        root={root}
                        stacked={stacked}
                        onClose={returnFocus}
                    />
                )}
        </ColumnScopes>
    )
}

function MaybeHostedDiffScope({ host, inspection, children }: { host?: FileHistoryView | CommitDiffView; inspection: Inspection; children: ReactNode }) {
    return host ? <HostedDiffScope column={host} inspection={inspection}>{children}</HostedDiffScope> : children
}

function RecoveryPanel({ recovery, busy, error, onResolve }: {
    recovery: WorktreeRecovery
    busy: boolean
    error?: string
    onResolve(action: "restore" | "remove"): void
}) {
    return (
        <section className="worktree-recovery" aria-label="Worktree recovery">
            <h3>Worktree removal interrupted</h3>
            <p>{recovery.message}</p>
            <p className="recovery-path">{recovery.path}</p>
            <div className="recovery-actions">
                <Button variant="accent" isDisabled={busy} onPress={() => onResolve("restore")}>Recover</Button>
                <Button variant="secondary" isDisabled={busy} onPress={() => onResolve("remove")}>Remove</Button>
            </div>
            <p className="recovery-help">Recover restores the saved worktree and backs up leftover files.</p>
            <p className="recovery-help">Remove deletes leftover files and keeps only the saved Git state for Undo.</p>
            {busy && <p role="status">Resolving worktree removal…</p>}
            {error && (
                <p className="recovery-error" role="alert">
                    <FailureText message={error} />
                </p>
            )}
            <details>
                <summary>Details</summary>
                <p>Operation: {recovery.operationId}</p>
                {recovery.backupPath && <p>Files preserved at: {recovery.backupPath}</p>}
            </details>
        </section>
    )
}

// A column an operation opened, such as a newly created branch's, comes into view with focus once it shows,
// after any dialog that opened it has returned focus.
function useReveal(repositoryId: string, revealed?: { id: string; serial: number }) {
    useEffect(() => {
        if (!revealed)
            return
        let frame = requestAnimationFrame(() => {
            let element = columnElement(repositoryId, revealed.id)
            element?.focus({ preventScroll: true })
            element?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" })
        })
        return () => cancelAnimationFrame(frame)
    }, [repositoryId, revealed])
}

// A column that is maximized comes into view once it has grown to fill it.
function useMaximized(repositoryId: string, id?: string) {
    useEffect(() => {
        if (!id)
            return
        let frame = requestAnimationFrame(() => showMaximized(repositoryId, id))
        return () => cancelAnimationFrame(frame)
    }, [repositoryId, id])
}

/** Scrolls a maximized column into view with its auxiliary columns, which together fill the row's view. */
function showMaximized(repositoryId: string, id: string) {
    columnElement(repositoryId, id)?.closest(".column-group")?.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" })
}

// A Tour Column that opens, or is asked for again, comes into view with focus once it shows; maximized, it fills the
// row's view from its start.
function useTourFocus(repositoryId: string, opened: ToursSnapshot) {
    let { focused, maximizedId } = opened
    useEffect(() => {
        if (!focused)
            return
        let frame = requestAnimationFrame(() => {
            let element = tourElement(repositoryId, focused.id)
            if (focused.focus)
                element?.focus({ preventScroll: true })
            element?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" })
        })
        return () => cancelAnimationFrame(frame)
    }, [repositoryId, focused])
    useEffect(() => {
        if (!maximizedId)
            return
        let frame = requestAnimationFrame(() =>
            tourElement(repositoryId, maximizedId)?.closest(".column-group")?.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" })
        )
        return () => cancelAnimationFrame(frame)
    }, [repositoryId, maximizedId])
}

function tourElement(repositoryId: string, id: string) {
    return repositoryRow(repositoryId)?.querySelector<HTMLElement>(`[data-tour-column-id="${id}"]`) ?? undefined
}

// An auxiliary column that opens, or is asked for again, comes into view once it shows, and takes focus when it is to,
// after any menu that opened it has returned focus to its trigger.
function useAuxiliaryFocus(repositoryId: string, shown?: { id: string; serial: number }, focus = true) {
    useEffect(() => {
        if (!shown)
            return
        let frame = requestAnimationFrame(() => {
            let element = auxiliaryElement(repositoryId, shown.id)
            if (focus)
                element?.focus({ preventScroll: true })
            if (element)
                showBesideSource(element)
        })
        return () => cancelAnimationFrame(frame)
    }, [repositoryId, shown, focus])
}

/**
 * Scrolls the row as little as shows an auxiliary column with the column it was opened from. When the two are wider
 * than the view, the source column starts the view and the auxiliary column shows as much as fits after it.
 */
function showBesideSource(element: HTMLElement) {
    let row = element.closest<HTMLElement>(".column-row")
    let sourceId = element.dataset.sourceColumnId
    if (!row)
        return
    let source = sourceId ? row.querySelector<HTMLElement>(`[data-auxiliary-id="${sourceId}"]`) ?? columnIn(row, sourceId) : undefined
    // The row's scroll padding keeps its padding beside a column scrolled to its edge.
    let style = getComputedStyle(row)
    let view = row.getBoundingClientRect()
    let left = view.left + (parseFloat(style.scrollPaddingLeft) || 0)
    let right = view.right - (parseFloat(style.scrollPaddingRight) || 0)
    let start = (source ?? element).getBoundingClientRect().left
    let end = element.getBoundingClientRect().right
    let distance = start < left || end - start > right - left ? start - left : Math.max(0, end - right)
    if (distance)
        row.scrollTo({ left: row.scrollLeft + distance, behavior: "smooth" })
}

// Ctrl+Z undoes and Ctrl+Y or Ctrl+Shift+Z redoes the latest operation; a discard still showing its Undo notice
// takes Ctrl+Z first. Fields keep the keys for their own text.
function useUndo(controller: AppController, repositoryId?: string) {
    useEffect(() => {
        let undo = (event: globalThis.KeyboardEvent) => {
            let key = event.key.toLowerCase()
            if (!repositoryId || event.defaultPrevented || !event.ctrlKey || event.altKey || (key != "z" && key != "y"))
                return
            if (event.composedPath().some(node => node instanceof HTMLElement && node.matches("input, textarea, select, [contenteditable=true]")))
                return
            event.preventDefault()
            let redo = event.shiftKey || key == "y"
            if (!redo && controller.inspection.undoDiscard())
                return
            void controller.worktrees.transition(repositoryId, redo ? "redo" : "undo")
        }
        window.addEventListener("keydown", undo)
        return () => window.removeEventListener("keydown", undo)
    }, [controller, repositoryId])
}

// Every branch header offering Publish has its plan, for its tooltip, before it is pressed. One Engine call plans
// them all whenever the Branch Graph or the branches change.
function usePublishReviews(publish: Publish, snapshot: ColumnsSnapshot, graph: BranchGraph | undefined, inspected?: InspectionSnapshot) {
    let { repositoryId, columns } = snapshot
    // Refs can't contain spaces, so the branches compare as one string.
    let branches = graph ? publishBranches(graph, columns, id => inspected?.columns[id]?.bases ?? {}).join(" ") : ""
    // A graph read again unchanged is a new object, which mustn't plan again.
    let version = useMemo(() => JSON.stringify(snapshot.graph), [snapshot.graph])
    useEffect(() => {
        if (repositoryId)
            void publish.review(repositoryId, branches ? branches.split(" ") : [])
    }, [publish, repositoryId, branches, version])
}

function useRefreshes(columns: BranchWorkspace) {
    useEffect(() => {
        let refresh = () => void columns.refresh()
        let poll = window.setInterval(() => {
            if (document.visibilityState == "visible" && document.hasFocus())
                refresh()
        }, pollInterval)
        window.addEventListener("focus", refresh)
        return () => {
            window.clearInterval(poll)
            window.removeEventListener("focus", refresh)
        }
    }, [columns])
}

// Every open repository keeps its columns, hidden while another shows, so elements are found in the repository's own row.
function columnElement(repositoryId: string, id: string) {
    let row = repositoryRow(repositoryId)
    return row && columnIn(row, id)
}

function columnIn(row: Element, id: string) {
    return [...row.querySelectorAll<HTMLElement>("[data-column-id]")].find(element => element.dataset.columnId == id)
}

function auxiliaryElement(repositoryId: string, id: string) {
    return repositoryRow(repositoryId)?.querySelector<HTMLElement>(`[data-auxiliary-id="${id}"]`) ?? undefined
}

function repositoryRow(repositoryId: string) {
    return [...document.querySelectorAll<HTMLElement>(".column-row")].find(row => row.dataset.repositoryId == repositoryId)
}

/** What a collapsed column says about its Working Changes. */
function workingSummary(column: ColumnView, inspected?: ColumnInspection) {
    if (column.kind == "recovery")
        return "Recovery required"
    if (column.kind == "comparison")
        return "Comparison"
    if (column.kind == "stash")
        return "Stash"
    if (column.kind == "pull-request")
        return "Pull request"
    if (!column.worktree)
        return "Branch"
    if (column.worktree.missing)
        return "Missing"
    let working = inspected?.files.working
    if (working?.error)
        return "Working Changes unavailable"
    if (!working?.inventory)
        return "Reading Working Changes…"
    let count = working.inventory.files.filter(file => !file.ignored).length
    return count ? `${count} changed ${count == 1 ? "file" : "files"}` : "Clean"
}
