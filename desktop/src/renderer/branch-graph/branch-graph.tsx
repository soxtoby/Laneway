import type { BranchGraph, BranchGraphBranchNode, BranchGraphMarker, PullRequestSummary } from "@laneway/shared"
import { type KeyboardEvent, type SyntheticEvent, useEffect, useEffectEvent, useMemo, useRef } from "react"
import { Button as AriaButton, GridList, GridListItem, ListLayout, useDragAndDrop, Virtualizer } from "react-aria-components"
import type { AppController } from "../app/app-controller"
import { branchPullRequest } from "../pull-requests/pull-requests"
import { PullRequestStateIcon, pullRequestStateName } from "../pull-requests/pull-requests-panel"
import { useScopedSnapshotValue, useSnapshot } from "../state/use-snapshot"
import { canRebaseOnto, rebaseable } from "../sync/branch-rebase"
import { AuthorAvatar, type CommitAuthorUsers } from "../ui/avatar"
import { ColumnDivider } from "../ui/column-divider"
import { Hint, IconButton } from "../ui/controls"
import { useRowMenu } from "../ui/dense-row"
import { copyText } from "../ui/file-paths"
import { ArchiveIcon, CloseIcon, FolderIcon, PrimaryBranchIcon, RemoteBranchIcon, TagIcon, WarningIcon } from "../ui/icons"
import { Button } from "../ui/kit/Button"
import { GripVertical } from "../ui/kit/icons"
import { MenuItem, Separator } from "../ui/kit/Menu"
import { ToggleButton } from "../ui/kit/ToggleButton"
import { Tooltip, TooltipTrigger } from "../ui/kit/Tooltip"
import type { ColumnsSnapshot, GraphView } from "../workspace/branch-workspace"
import { stashMessage } from "../workspace/stash-columns"
import { branchNodeFor, localIdentities, shortBranchRef, workspaceGraph } from "../workspace/worktree-columns"
import { graphRowHeight, type GraphRowLayout, layoutBranchGraph } from "./branch-graph-layout"
import { GraphSettings } from "./graph-settings"
import { movableBase, moveIntoBaseLabel } from "./local-branches"
import { GraphCheckout } from "./worktree-controls"

/** What a Branch Graph row carries when dragged: the branch's ref. */
export let branchDragType = "application/x-laneway-branch"

export let defaultGraphWidth = 380
let minimumGraphWidth = 260

interface GraphPanelProps {
    controller: AppController
    repositoryId: string
}

/**
 * A repository's Branch Graph: its branches, tags, and detached worktrees on the rails of their verified
 * history. Choosing a row selects it. A double-click or Enter opens its column. The row's menu offers checkout.
 * The divider after it resizes it, up to half the work area, so the columns always keep room beside it.
 */
export function BranchGraphPanel({ snapshot, width, onResize, ...props }: GraphPanelProps & {
    /** The repository's own snapshot, which stays put while another repository shows. */
    snapshot: ColumnsSnapshot
    width: number
    onResize(width: number): void
}) {
    return (
        <>
            <GraphPanel {...props} snapshot={snapshot} width={width} />
            <ColumnDivider
                className="graph-divider"
                label="Resize Branch Graph"
                width={width}
                minimum={minimumGraphWidth}
                maximum={row => row.clientWidth / 2}
                defaultWidth={defaultGraphWidth}
                onResize={onResize}
            />
        </>
    )
}

function GraphPanel({ controller, repositoryId, snapshot, width }: GraphPanelProps & { snapshot: ColumnsSnapshot; width: number }) {
    let { columns } = controller
    let { graph, graphView: view } = snapshot
    let rows = useMemo(() => graph && graphRows(graph, view.foldedIds), [graph, view.foldedIds])
    return (
        <aside className="graph-panel" aria-label="Branch Graph" style={{ width }}>
            <header className="graph-toolbar">
                {/* The repository is named by the panel and its main worktree column, so the title stays generic. */}
                <h1 className="graph-title">Branch Graph</h1>
                {/* The engine reads the default set or every branch, so the toggle reads again rather than filtering rows. */}
                <span className="graph-actions">
                    <ToggleButton variant="quiet" isSelected={view.showAll} onChange={() => columns.toggleAll()}>
                        {view.showAll ? "Show relevant" : "Show all"}
                    </ToggleButton>
                    {graph && <GraphSettings graph={graph} onApply={columns.applyGraphSettings} />}
                    <IconButton label="Close Branch Graph" onPress={columns.toggleGraph}>
                        <CloseIcon />
                    </IconButton>
                </span>
            </header>
            {graph?.limited.length ? <p className="graph-limit">Limited evidence: {graph.limited.join(", ")}. No implicit fetch performed.</p> : null}
            {!graph && snapshot.loading && (
                <div className="graph-message" role="status">
                    <p>Reading verified Branch Graph…</p>
                    <small>Local refs and worktrees first.</small>
                </div>
            )}
            {!graph && snapshot.error && (
                <div className="graph-message" role="alert">
                    <small>Graph unavailable</small>
                    <p>{snapshot.error}</p>
                    <Button variant="secondary" onPress={() => void columns.refresh(false)}>Retry</Button>
                </div>
            )}
            {graph && rows && (
                <>
                    <p className="graph-summary">
                        <span>{rows.count} branches</span>
                        <span>{graph.primaryBranch.status == "known" ? `Primary · ${graphName(graph.primaryBranch.ref!)}` : "Primary unresolved"}</span>
                        <span>{graph.selectedRemote ? `Remote · ${graph.selectedRemote}` : "Remote unresolved"}</span>
                    </p>
                    <GraphRows controller={controller} repositoryId={repositoryId} graph={graph} rows={rows.rows} view={view} />
                    {/* Stashes on no branch, or on one the graph leaves out; each opens its Stash Column. */}
                    {graph.unassignedStashes.length > 0 && (
                        <details className="unassigned-stashes">
                            <summary>
                                {graph.unassignedStashes.length == 1 ? "1 unassigned stash" : `${graph.unassignedStashes.length} unassigned stashes`}
                            </summary>
                            {graph.unassignedStashes.map(marker => (
                                <AriaButton
                                    key={marker.id}
                                    className="unassigned-stash"
                                    onPress={() => columns.openStash(marker.objectId)}
                                >
                                    <Hint text={marker.tooltip}>
                                        <span>{stashMessage(marker)}</span>
                                    </Hint>
                                </AriaButton>
                            ))}
                        </details>
                    )}
                </>
            )}
        </aside>
    )
}

function GraphRows(
    { controller, repositoryId, graph, rows, view }: GraphPanelProps & { graph: BranchGraph; rows: GraphRowLayout[]; view: GraphView },
) {
    let { columns, branches, rebase, worktrees } = controller
    let pullRequests = useScopedSnapshotValue(controller.pullRequests, snapshot => snapshot.branches)
    let identities = useMemo(() => workspaceGraph(graph), [graph])
    let items = useMemo(() => rows.map(row => ({ id: row.node.id, row })), [rows])
    let selected = identities.branches.find(branch => branch.id == view.selectedId)
    let rebasing = useSnapshot(rebase)
    let choosing = rebasing.choosing?.repositoryId == repositoryId ? identities.branches.find(branch => branch.id == rebasing.choosing?.sourceId) : undefined
    // While a rebase chooses its destination, a row chosen with the pointer is the destination; arrows only select.
    let pointer = useRef(false)
    // The rows the last two presses began on. React Aria takes a double-click anywhere in a row, its buttons and open
    // menu included, as the row's. Both clicks must land on the row itself to activate it.
    let presses = useRef<(Element | null)[]>([])
    let list = useRef<HTMLDivElement>(null)
    // A revealed node scrolls to the top of the rows when it is out of view, and its row takes focus once it shows.
    let rowIndex = useEffectEvent((id: string) => rows.findIndex(row => row.node.id == id))
    useEffect(() => {
        let element = list.current
        let index = view.revealed ? rowIndex(view.revealed.id) : -1
        if (!view.revealed || !element || index < 0)
            return
        let top = index * graphRowHeight
        if (top < element.scrollTop || top + graphRowHeight > element.scrollTop + element.clientHeight)
            element.scrollTop = top
        let id = view.revealed.id
        // The virtualizer draws the row once it has seen the scroll, which can take a frame or two.
        let frame = 0
        let focus = (attempts: number) => {
            let row = [...element.querySelectorAll<HTMLElement>("[data-node-id]")].find(candidate => candidate.dataset.nodeId == id)
            if (row || attempts == 0)
                (row ?? element).focus({ preventScroll: true })
            else
                frame = requestAnimationFrame(() => focus(attempts - 1))
        }
        frame = requestAnimationFrame(() => focus(3))
        return () => cancelAnimationFrame(frame)
    }, [view.revealed])
    let dragged = useRef<string>(undefined)
    useEffect(() => {
        if (!choosing)
            return
        let escape = (event: globalThis.KeyboardEvent) => {
            if (event.key == "Escape") {
                event.preventDefault()
                rebase.stopChoosing()
            }
        }
        window.addEventListener("keydown", escape)
        return () => window.removeEventListener("keydown", escape)
    }, [choosing, rebase])
    // A branch dropped on another row rebases onto it; dropped on a worktree column's header, it switches that worktree.
    let { dragAndDropHooks } = useDragAndDrop({
        getItems: keys =>
            [...keys].map(key => {
                let branch = identities.branches.find(candidate => candidate.id == key)
                return branch && !branch.remoteOnly ? { [branchDragType]: branch.preferredRef, "text/plain": branch.name } : { "text/plain": String(key) }
            }),
        onDragStart: event => {
            dragged.current = String([...event.keys][0])
        },
        onDragEnd: () => {
            dragged.current = undefined
        },
        acceptedDragTypes: [branchDragType],
        getDropOperation: target => {
            let source = identities.branches.find(branch => branch.id == dragged.current)
            let destination = target.type == "item" && target.dropPosition == "on" ? identities.branches.find(branch => branch.id == target.key) : undefined
            return source && destination && canRebaseOnto(identities, source, destination) ? "move" : "cancel"
        },
        onItemDrop: event => {
            if (dragged.current && event.target.dropPosition == "on")
                void rebase.start(repositoryId, identities, dragged.current, String(event.target.key))
        },
    })
    // Left folds the selected branch's stack and Right unfolds it; F2 renames, Delete deletes, and M rebases it.
    // Keys pressed in a row's open menu reach here through React's portal bubbling, and are the menu's.
    let keyDown = (event: KeyboardEvent) => {
        if (!event.currentTarget.contains(event.target as Node))
            return
        pointer.current = false
        if (!selected || event.altKey || event.ctrlKey || event.metaKey || event.target instanceof HTMLElement && event.target.closest("button"))
            return
        if (event.key.toLowerCase() == "m" && !event.shiftKey) {
            if (rebaseable(selected)) {
                event.preventDefault()
                event.stopPropagation()
                rebase.choose(repositoryId, selected)
            }
        } else if (event.key == "ArrowLeft" || event.key == "ArrowRight") {
            event.preventDefault()
            event.stopPropagation()
            // Branches stack on a whole Branch Node, so folding any identity at its tip folds them all.
            columns.fold(branchNodeFor(graph, selected.id)!.id, event.key == "ArrowLeft")
        } else if ((event.key == "F2" || event.key == "Delete") && selected.localRefs.length > 0) {
            event.preventDefault()
            event.stopPropagation()
            if (event.key == "F2")
                branches.rename(repositoryId, selected)
            else
                void branches.delete(repositoryId, selected)
        }
    }
    return (
        <div
            className="graph-rows-area"
            onKeyDownCapture={keyDown}
            onPointerDownCapture={event => {
                pointer.current = event.currentTarget.contains(event.target as Node)
                presses.current = [presses.current.at(-1) ?? null, pressedRow(event)]
            }}
            onDoubleClickCapture={event => {
                let row = pressedRow(event)
                if (!row || presses.current.some(pressed => pressed != row))
                    event.stopPropagation()
            }}
        >
            <Virtualizer layout={ListLayout} layoutOptions={{ rowHeight: graphRowHeight }}>
                <GridList
                    ref={list}
                    aria-label="Branches and graph nodes"
                    className="graph-rows"
                    items={items}
                    selectionMode="single"
                    selectionBehavior="replace"
                    // Choosing the selected row again keeps it selected, as Graph Selection only moves.
                    disallowEmptySelection
                    keyboardNavigationBehavior="tab"
                    dragAndDropHooks={dragAndDropHooks}
                    selectedKeys={view.selectedId ? [view.selectedId] : []}
                    onSelectionChange={keys => {
                        if (keys == "all")
                            return
                        let key = keys.size ? String([...keys][0]) : undefined
                        columns.select(key)
                        if (choosing && pointer.current && key && key != choosing.id)
                            rebase.chooseDestination(repositoryId, identities, key)
                        pointer.current = false
                    }}
                    // While choosing a rebase destination, activating a row chooses that branch.
                    onAction={key => {
                        let branch = identities.branches.find(candidate => candidate.id == key)
                        if (choosing)
                            rebase.chooseDestination(repositoryId, identities, String(key))
                        else if (branch)
                            columns.open(branch.id)
                    }}
                    dependencies={[identities, choosing, view.selectedId, pullRequests]}
                >
                    {({ row }) => {
                        let branch = row.node.kind == "branch" ? identities.branches.find(candidate => candidate.id == row.node.id) : undefined
                        let base = branch && movableBase(branch)
                        return branch
                            ? (
                                <BranchRow
                                    row={row}
                                    branch={branch}
                                    users={controller.commitUsers}
                                    graph={graph}
                                    rebase={choosing?.id == branch.id
                                        ? "source"
                                        : choosing && view.selectedId == branch.id && canRebaseOnto(identities, choosing, branch)
                                        ? "target"
                                        : undefined}
                                    onMarker={marker => {
                                        columns.select(branch.id)
                                        columns.openStash(marker.objectId, branch.id)
                                    }}
                                    pullRequest={branchPullRequest(pullRequests, identities, branch)}
                                    onPullRequest={pullRequest => {
                                        columns.select(branch.id)
                                        controller.pullRequests.open(pullRequest, branch.id)
                                    }}
                                    menu={() => (
                                        <>
                                            <GraphCheckout
                                                graph={graph}
                                                branch={branch}
                                                onPrepare={request => void worktrees.prepare(repositoryId, request, { checkoutLabel: branch.name })}
                                            />
                                            <MenuItem onAction={() => columns.open(branch.id)}>Open column</MenuItem>
                                            <MenuItem onAction={() => controller.comparisonPicker.open({ kind: "branch", ref: branch.preferredRef })}>
                                                Compare with…
                                            </MenuItem>
                                            <Separator />
                                            {rebaseable(branch) && (
                                                <MenuItem
                                                    onAction={() => {
                                                        columns.select(branch.id)
                                                        rebase.choose(repositoryId, branch)
                                                    }}
                                                >
                                                    Rebase onto…
                                                </MenuItem>
                                            )}
                                            {base && (
                                                <MenuItem onAction={() => void branches.moveIntoBase(repositoryId, branch)}>
                                                    {moveIntoBaseLabel(base)}
                                                </MenuItem>
                                            )}
                                            <MenuItem onAction={() => branches.createAt(repositoryId, branch.tip)}>
                                                Create branch here…
                                            </MenuItem>
                                            <MenuItem onAction={() => branches.tagAt(repositoryId, branch.tip)}>
                                                Create tag here…
                                            </MenuItem>
                                            {branch.localRefs.length > 0 && (
                                                <MenuItem onAction={() => branches.rename(repositoryId, branch)}>Rename branch…</MenuItem>
                                            )}
                                            {branch.localRefs.length > 0 && (
                                                <MenuItem onAction={() => void branches.delete(repositoryId, branch)}>
                                                    {branch.remoteRefs.length ? "Delete local branch" : "Delete branch"}
                                                </MenuItem>
                                            )}
                                            {branch.remoteRefs.map(ref =>
                                                branch.remoteDetails?.[ref] && (
                                                    <MenuItem
                                                        key={ref}
                                                        onAction={() => controller.publish.confirmDeletion(graph, branch, ref)}
                                                    >
                                                        {branch.remoteRefs.length == 1
                                                            ? "Delete remote branch…"
                                                            : `Delete remote branch ${shortBranchRef(ref)}…`}
                                                    </MenuItem>
                                                )
                                            )}
                                            <Separator />
                                            <MenuItem onAction={() => void copyText(branch.name)}>
                                                Copy branch name
                                            </MenuItem>
                                            {branch.tags.map(tag => (
                                                <MenuItem
                                                    key={`compare:${tag}`}
                                                    onAction={() => controller.comparisonPicker.open({ kind: "commit", objectId: branch.tip, tag })}
                                                >
                                                    {`Compare tag ${tag} with…`}
                                                </MenuItem>
                                            ))}
                                            {branch.tags.map(tag => (
                                                <MenuItem
                                                    key={tag}
                                                    onAction={() => void copyText(tag)}
                                                >
                                                    {`Copy tag ${tag}`}
                                                </MenuItem>
                                            ))}
                                        </>
                                    )}
                                />
                            )
                            : (
                                <SimpleRow
                                    row={row}
                                    compareWith={() =>
                                        controller.comparisonPicker.open({
                                            kind: "commit",
                                            objectId: row.objectId,
                                            details: graph.virtualBranches.find(branch => branch.id == row.node.id)?.details,
                                            ...(row.node.kind == "tag" && { tag: row.node.name }),
                                        })}
                                />
                            )
                    }}
                </GridList>
            </Virtualizer>
        </div>
    )
}

function BranchRow({ row, branch, users, graph, rebase, onMarker, pullRequest, onPullRequest, menu }: {
    users: CommitAuthorUsers
    graph: BranchGraph
    row: GraphRowLayout
    branch: BranchGraphBranchNode
    /** Its part in a rebase whose destination is being chosen. */
    rebase?: "source" | "target"
    onMarker(marker: BranchGraphMarker): void
    /** The branch's pull request, whose marker opens its Pull Request Column. */
    pullRequest?: PullRequestSummary
    onPullRequest(pullRequest: PullRequestSummary): void
    menu(): React.ReactNode
}) {
    let { row: rowRef, openMenu, actions } = useRowMenu({ label: `Actions for ${branch.name}`, items: menu })
    let hint = branch.upstreamRef && branch.upstreamTip == branch.tip
        ? `${branch.name}\nIn sync with ${shortBranchRef(branch.upstreamRef)}`
        : branch.name
    let authors = branch.contributors
    let avatarProps = { users, repositoryId: graph.repositoryId, remote: graph.selectedRemote }
    return (
        <GridListItem
            ref={rowRef}
            id={branch.id}
            textValue={graphName(branch.preferredRef)}
            className="graph-row"
            data-node-id={branch.id}
            data-rebase={rebase}
            onContextMenu={openMenu}
        >
            {state => (
                <>
                    <GraphRail row={row} />
                    {branch.remoteOnly && (
                        <Hint text={branch.name}>
                            <span className="graph-symbol" role="img" aria-label={`Remote branch · ${branch.name}`}>
                                <RemoteBranchIcon />
                            </span>
                        </Hint>
                    )}
                    <span className="graph-copy">
                        <span className="graph-label">
                            <Hint text={hint}>
                                <strong className="graph-name">{graphName(branch.preferredRef)}</strong>
                            </Hint>
                            {branch.primary && (
                                <Hint text="Primary branch">
                                    <span className="graph-symbol primary" role="img" aria-label="Primary branch">
                                        <PrimaryBranchIcon />
                                    </span>
                                </Hint>
                            )}
                            {branch.base.status == "ambiguous" && (
                                <Hint text="Choose base">
                                    <span className="graph-symbol" role="img" aria-label="Choose base">
                                        <WarningIcon />
                                    </span>
                                </Hint>
                            )}
                            {branch.checkedOut.map(worktree => (
                                <Hint key={worktree.path} text={worktree.path}>
                                    <span className="graph-chip worktree">
                                        <FolderIcon />
                                        <span>{worktree.name}</span>
                                    </span>
                                </Hint>
                            ))}
                            {pullRequest && (
                                <TooltipTrigger>
                                    <AriaButton
                                        className="graph-marker pull-request"
                                        aria-label={`Pull request #${pullRequest.number}`}
                                        onPress={() => onPullRequest(pullRequest)}
                                    >
                                        <PullRequestStateIcon pullRequest={pullRequest} decorative />
                                    </AriaButton>
                                    <Tooltip>{`#${pullRequest.number} ${pullRequest.title} · ${pullRequestStateName(pullRequest)}`}</Tooltip>
                                </TooltipTrigger>
                            )}
                            {(branch.ahead > 0 || branch.behind > 0) && (
                                <Hint text={divergenceHint(branch)}>
                                    <span className="graph-chip divergence">↑{branch.ahead} ↓{branch.behind}</span>
                                </Hint>
                            )}
                            {branch.tags.map(tag => (
                                <Hint key={tag} text={tag}>
                                    <span className="graph-chip tag">
                                        <TagIcon />
                                        <span>{tag}</span>
                                    </span>
                                </Hint>
                            ))}
                            {branch.unresolved && (
                                <Hint text={branch.unresolved.recovery ?? "This stack contains deferred conflicts"}>
                                    <span className="graph-chip unresolved">Unresolved</span>
                                </Hint>
                            )}
                            {branch.markers.map(marker => (
                                <TooltipTrigger key={marker.id}>
                                    <AriaButton className="graph-marker" aria-label={`Stash ${stashMessage(marker)}`} onPress={() => onMarker(marker)}>
                                        <ArchiveIcon />
                                    </AriaButton>
                                    <Tooltip>{`Stash “${stashMessage(marker)}”`}</Tooltip>
                                </TooltipTrigger>
                            ))}
                        </span>
                        {!!authors?.length && (
                            <Hint
                                text={authors.map(author => author.authorName || author.authorEmail).join("\n")}
                                placement="bottom"
                                content={
                                    <ul className="graph-contributor-list">
                                        {authors.map(commit => <AuthorAvatar key={commit.authorEmail} {...avatarProps} commit={commit} variant="list" />)}
                                    </ul>
                                }
                            >
                                <span className="graph-contributors">
                                    {authors.slice(0, 3).map(commit => (
                                        <AuthorAvatar key={commit.authorEmail} {...avatarProps} commit={commit} variant="stack" />
                                    ))}
                                </span>
                            </Hint>
                        )}
                    </span>
                    {/* Drags the branch by keyboard too: onto another row to rebase, or a worktree column's header to switch it. */}
                    <AriaButton slot="drag" className="drag-handle" aria-label={`Drag ${branch.name}`} data-visible={state.isFocusVisibleWithin || undefined}>
                        <GripVertical />
                    </AriaButton>
                    {actions(state)}
                </>
            )}
        </GridListItem>
    )
}

/** A tag or detached worktree compares at its commit. */
function SimpleRow({ row, compareWith }: { row: GraphRowLayout; compareWith(): void }) {
    let node = row.node as Extract<GraphRowLayout["node"], { kind: "tag" | "worktree" }>
    let { row: rowRef, openMenu, actions } = useRowMenu(
        {
            label: `Actions for ${node.name}`,
            items: () => (
                <>
                    <MenuItem onAction={compareWith}>Compare with…</MenuItem>
                    {node.kind == "tag" && <MenuItem onAction={() => void copyText(node.name)}>Copy tag name</MenuItem>}
                </>
            ),
        },
    )
    return (
        <GridListItem ref={rowRef} id={node.id} textValue={node.name} className="graph-row simple" data-node-id={node.id} onContextMenu={openMenu}>
            {state => (
                <>
                    <GraphRail row={row} />
                    <span className="graph-symbol" role="img" aria-label={node.kind == "tag" ? "Tag" : "Detached worktree"}>
                        {node.kind == "tag" ? <TagIcon /> : <FolderIcon />}
                    </span>
                    <Hint text={node.title}>
                        <span className="graph-copy">
                            <strong className="graph-name">{node.name}</strong>
                        </span>
                    </Hint>
                    {/* Every row drags in a draggable list, but only a branch's drag lands anywhere. */}
                    <AriaButton slot="drag" className="drag-handle" aria-label={`Drag ${node.name}`} data-visible={state.isFocusVisibleWithin || undefined}>
                        <GripVertical />
                    </AriaButton>
                    {actions(state)}
                </>
            )}
        </GridListItem>
    )
}

/** The row's part of the history's rails, and its node; one commit labelled by several rows stretches across them. */
function GraphRail({ row }: { row: GraphRowLayout }) {
    let { x, color, sameCommit } = row
    let top = sameCommit.above ? 0 : 20
    let bottom = sameCommit.below ? graphRowHeight : 20
    // Each row draws its part of a shared node; open ends meet the neighbouring row's.
    let outline = (open: "M" | "L") =>
        `M ${x - 4} ${bottom} V ${top} ${sameCommit.above ? `${open} ${x + 4} ${top}` : `A 4 4 0 0 1 ${x + 4} ${top}`} V ${bottom}${
            sameCommit.below ? "" : ` A 4 4 0 0 1 ${x - 4} ${bottom}`
        }`
    return (
        <svg className="graph-rail" aria-hidden="true" width={row.width} height={graphRowHeight} viewBox={`0 0 ${row.width} ${graphRowHeight}`}>
            {row.paths.map((path, index) => <path key={index} className="graph-line" data-lane={lane(path.color)} d={path.d} />)}
            {sameCommit.above || sameCommit.below
                ? (
                    <>
                        <path className="graph-node-fill" d={`${outline("L")} Z`} />
                        <path className="graph-line" data-lane={lane(color)} d={outline("M")} />
                    </>
                )
                : <circle className="graph-node" data-lane={lane(color)} cx={x} cy={20} r={4} />}
        </svg>
    )
}

/** The row an event in the rows happened on, unless it was on one of the row's buttons. */
function pressedRow(event: SyntheticEvent) {
    let target = event.target as Element
    return event.currentTarget.contains(target) && !target.closest("button") ? target.closest(".graph-row") : null
}

/** The rows the graph shows: every branch but those stacked on a folded Branch Node, one row per local identity. */
export function graphRows(graph: BranchGraph, foldedIds: string[]) {
    let folded = new Set(foldedIds)
    let visible = graph.branches.filter(branch => {
        let parent = branch.base.status == "known" ? branch.base.branchId : undefined
        let visited = new Set<string>()
        while (parent && !visited.has(parent)) {
            if (folded.has(parent))
                return false
            visited.add(parent)
            let base = graph.branches.find(candidate => candidate.id == parent)
            parent = base?.base.status == "known" ? base.base.branchId : undefined
        }
        return true
    })
    let identities = visible.flatMap(branch => localIdentities(graph, branch))
    return { ...layoutBranchGraph(graph, identities), count: identities.length }
}

/** Explains the ↑↓ chip: how far the branch and its upstream have each moved on without the other. */
function divergenceHint({ ahead, behind, upstreamRef }: BranchGraphBranchNode) {
    let upstream = upstreamRef?.replace(/^refs\/remotes\//, "") ?? "its upstream"
    let commits = (count: number) => `${count} ${count == 1 ? "commit" : "commits"}`
    return `↑ ${commits(ahead)} not yet published to ${upstream}\n↓ ${commits(behind)} on ${upstream} not yet pulled`
}

/** Hide the remote's name only in the graph. Actions and hints keep the qualified ref. */
function graphName(ref: string) {
    return shortBranchRef(ref.replace(/^refs\/remotes\/[^/]+\//, ""))
}

// The Primary Branch's line keeps the neutral colour; the others cycle through the theme's lane colours.
function lane(color: number) {
    return color == 0 ? 0 : (color - 1) % 7 + 1
}
