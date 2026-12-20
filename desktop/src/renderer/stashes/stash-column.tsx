import type { BranchGraph, BranchGraphMarker, FileListView } from "@laneway/shared"
import { FileList } from "../commits/working-changes"
import type { ColumnInspection, Inspection } from "../inspection/inspection"
import { useSnapshot } from "../state/use-snapshot"
import { ArchiveIcon, BranchIcon, ChevronDownIcon } from "../ui/icons"
import { Button } from "../ui/kit/Button"
import { Menu, MenuItem, MenuTrigger, Separator, SubmenuTrigger } from "../ui/kit/Menu"
import { Tooltip, TooltipTrigger } from "../ui/kit/Tooltip"
import type { ColumnView } from "../workspace/branch-workspace"
import { allWorktrees, checkoutWorktrees, worktreeLabel } from "../workspace/worktree-columns"
import { stashDestinations, type Stashes } from "./stashes"

/**
 * A Stash Column's stash: what it is and where it came from, what can be done with it, and every file it holds, which
 * open in the diff column as a comparison's do. It only reads, so nothing in it can be chosen to move.
 */
export function StashColumnBody({ stashes, inspection, repositoryId, graph, column, inspected, busy, view }: {
    stashes: Stashes
    inspection: Inspection
    repositoryId: string
    graph: BranchGraph
    column: Extract<ColumnView, { kind: "stash" }>
    inspected?: ColumnInspection
    /** Another operation is running, or an interrupted worktree removal waits. */
    busy: boolean
    view: FileListView
}) {
    let { stash, base } = column
    let disabled = useSnapshot(stashes).busy || busy
    let worktrees = checkoutWorktrees(graph).filter(worktree => !worktree.missing)
    // Branches on one commit share a node, so only the worktree's own branch says whose it is.
    let own = stash.branchName ? worktrees.find(worktree => worktree.branchRef == `refs/heads/${stash.branchName}`) : undefined
    let others = worktrees.filter(worktree => worktree != own)
    // A Historical Edit's own stash comes back when it returns, so it stays as it is until then.
    let session = isSessionStash(graph, stash)
    let since = base ? `Changes since “${base.subject}”` : "Stashed changes"
    let applyTo = (
        <Menu
            aria-label="Apply to a worktree"
            onAction={path => void stashes.apply(repositoryId, stash, others.find(worktree => worktree.path == path)!)}
        >
            {others.map(worktree => <MenuItem key={worktree.path} id={worktree.path}>{worktreeLabel(graph, worktree)}</MenuItem>)}
        </Menu>
    )
    return (
        <section className="stash-column" aria-label={column.description}>
            <div className="stash-summary">
                <p className="stash-summary-title">
                    <ArchiveIcon />
                    <strong>{column.name}</strong>
                </p>
                <p className="stash-summary-origin">
                    <span className="stash-summary-branch">
                        <BranchIcon />
                        {stash.branchName ?? "No branch"}
                    </span>
                    <span>{stash.madeOn && stash.madeOn != stash.branchName ? `${since}, made on ${stash.madeOn}` : since}</span>
                </p>
                {session
                    ? <p className="stash-summary-note">This stash returns to its worktree when its Historical Edit does.</p>
                    : (
                        <div className="stash-summary-actions">
                            {own
                                ? (
                                    <div className="commit-split">
                                        <TooltipTrigger>
                                            <Button variant="accent" isDisabled={disabled} onPress={() => void stashes.apply(repositoryId, stash, own)}>
                                                Apply
                                            </Button>
                                            <Tooltip>{`Apply to ${worktreeLabel(graph, own)}`}</Tooltip>
                                        </TooltipTrigger>
                                        <MenuTrigger>
                                            <TooltipTrigger>
                                                <Button variant="accent" aria-label="Apply to another worktree" isDisabled={disabled || !others.length}>
                                                    <ChevronDownIcon />
                                                </Button>
                                                <Tooltip>Apply to another worktree</Tooltip>
                                            </TooltipTrigger>
                                            {applyTo}
                                        </MenuTrigger>
                                    </div>
                                )
                                : (
                                    <MenuTrigger>
                                        <Button variant="accent" isDisabled={disabled || !others.length}>Apply to…</Button>
                                        {applyTo}
                                    </MenuTrigger>
                                )}
                            <MenuTrigger>
                                <Button variant="secondary" isDisabled={disabled}>Move to…</Button>
                                <StashMoveMenu graph={graph} stash={stash} onMove={branch => void stashes.move(repositoryId, stash, branch)} />
                            </MenuTrigger>
                            <Button variant="quiet" isDisabled={disabled} onPress={() => void stashes.drop(repositoryId, stash)}>Drop</Button>
                        </div>
                    )}
            </div>
            <FileList
                columnId={column.id}
                group="stash"
                label={`Files in stash ${column.name}`}
                files={inspected?.files.stash}
                inspected={inspected}
                inspection={inspection}
                view={view}
                openOnPress
                empty="No changes in this stash"
            />
        </section>
    )
}

/** Whether a stash holds the Working Changes a Historical Edit set aside, which only its return brings back. */
export function isSessionStash(graph: BranchGraph, stash: BranchGraphMarker) {
    return allWorktrees(graph).some(worktree => worktree.historicalEdit?.stash == stash.objectId)
}

/** The local branches a stash can move to, and no branch at all for a stash that has one. */
export function StashMoveMenu({ graph, stash, onMove }: { graph: BranchGraph; stash: BranchGraphMarker; onMove(branch: string | null): void }) {
    let branches = stashDestinations(graph, stash)
    return (
        <Menu aria-label="Move stash to a branch" onAction={key => onMove(key == unassigned ? null : String(key).slice(branchKey.length))}>
            {branches.map(branch => <MenuItem key={branch} id={branchKey + branch}>{branch}</MenuItem>)}
            {branches.length > 0 && stash.branchName && <Separator />}
            {stash.branchName && <MenuItem id={unassigned}>No branch</MenuItem>}
        </Menu>
    )
}

// A branch can't be named with a colon, so no branch's key is the one for none.
let branchKey = "branch:"
let unassigned = "none:"

/** What a stash's card offers beyond applying and dropping it: its own column, and another branch. */
export function StashCardItems({ stashes, columns, repositoryId, graph, columnId, stash }: {
    stashes: Stashes
    /** Where a stash opens as a column of its own. */
    columns: { openStash(objectId: string, besideColumnId: string): void }
    repositoryId: string
    graph: BranchGraph
    /** The column showing the card, which the Stash Column opens beside. */
    columnId: string
    stash: BranchGraphMarker
}) {
    return (
        <>
            <MenuItem onAction={() => columns.openStash(stash.objectId, columnId)}>Open in a column</MenuItem>
            {!isSessionStash(graph, stash) && (
                <SubmenuTrigger>
                    <MenuItem>Move to</MenuItem>
                    <StashMoveMenu graph={graph} stash={stash} onMove={branch => void stashes.move(repositoryId, stash, branch)} />
                </SubmenuTrigger>
            )}
        </>
    )
}
