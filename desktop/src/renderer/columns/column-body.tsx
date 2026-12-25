import type { BranchGraph, BranchGraphMarker, DiffLayout, FileListView } from "@laneway/shared"
import { type ReactNode, useMemo } from "react"
import type { AppController } from "../app/app-controller"
import { HistoricalEditBanner } from "../changes/historical-edit-banner"
import { TransferScopeContext } from "../changes/transfer"
import { CommitTrail } from "../commits/commit-trail"
import { StashedChanges, WorkingChanges } from "../commits/working-changes"
import { DiffScopeContext } from "../diffs/diff-panel"
import { FileList } from "../inspection/file-list"
import type { ColumnInspection } from "../inspection/inspection"
import { PullRequestColumnBody } from "../pull-requests/pull-request-column"
import { StashCardItems, StashColumnBody } from "../stashes/stash-column"
import { ConflictControls } from "../sync/conflict-resolution"
import type { ColumnView } from "../workspace/branch-workspace"
import { allWorktrees } from "../workspace/worktree-columns"

interface ColumnBodyProps {
    controller: AppController
    repositoryId: string
    /** The active repository's Branch Graph, with each local branch as its own node. */
    graph: BranchGraph
    column: ColumnView
    inspected?: ColumnInspection
    /** Local operations wait for an interrupted worktree removal. */
    blocked: boolean
    /** Another operation is running. */
    busy: boolean
    view: FileListView
    onViewChange(view: FileListView): void
}

/** A column's Working Changes and stashes, then its branch's Commit Trail. A missing worktree has no Working Changes. */
export function ColumnBody({ controller, repositoryId, graph, column, inspected, blocked, busy, view, onViewChange }: ColumnBodyProps) {
    if (column.kind == "recovery")
        return null
    let { inspection, branches, conflicts } = controller
    // A comparison only reads, so its files can't be chosen to move or discard, and pressing one opens the diff column.
    if (column.kind == "comparison") {
        return (
            <ColumnScopes controller={controller} repositoryId={repositoryId} graph={graph} column={column}>
                <div className="column-body">
                    <section className="branch-comparison" aria-label={column.description}>
                        <FileList
                            columnId={column.id}
                            group="comparison"
                            label={`Files changed in ${column.name}`}
                            files={inspected?.files.comparison}
                            inspected={inspected}
                            inspection={inspection}
                            view={view}
                            comparison={column.comparison}
                            openOnPress
                            empty="No differences"
                        />
                    </section>
                </div>
            </ColumnScopes>
        )
    }
    if (column.kind == "stash") {
        return (
            <ColumnScopes controller={controller} repositoryId={repositoryId} graph={graph} column={column}>
                <div className="column-body">
                    <StashColumnBody
                        stashes={controller.stashes}
                        inspection={controller.inspection}
                        repositoryId={repositoryId}
                        graph={graph}
                        column={column}
                        inspected={inspected}
                        busy={busy || blocked}
                        view={view}
                    />
                </div>
            </ColumnScopes>
        )
    }
    if (column.kind == "pull-request") {
        return (
            <ColumnScopes controller={controller} repositoryId={repositoryId} graph={graph} column={column}>
                <div className="column-body">
                    <PullRequestColumnBody
                        pullRequests={controller.pullRequests}
                        inspection={controller.inspection}
                        repositoryId={repositoryId}
                        column={column}
                        inspected={inspected}
                        view={view}
                        onSignIn={controller.settingsController.openAccounts}
                    />
                </div>
            </ColumnScopes>
        )
    }
    let path = columnRoot(column)
    let edit = path ? column.worktree?.historicalEdit : undefined
    // A soft reset moves the branch the column's worktree has checked out, which an Unresolved Stack's rewrite still owns.
    let resettable = path && !edit && !blocked && column.kind == "branch" && !column.branch.unresolved && column.worktree?.branchRef
        ? column.worktree
        : undefined
    let sessionStashes = allWorktrees(graph).flatMap(worktree => worktree.historicalEdit?.stash ?? [])
    let stashItems = (stash: BranchGraphMarker) => (
        <StashCardItems
            stashes={controller.stashes}
            columns={controller.columns}
            repositoryId={repositoryId}
            graph={graph}
            columnId={column.id}
            stash={stash}
        />
    )
    return (
        <ColumnScopes controller={controller} repositoryId={repositoryId} graph={graph} column={column}>
            <div className="column-body">
                {edit && path && <HistoricalEditBanner edits={controller.edits} repositoryId={repositoryId} path={path} edit={edit} />}
                {column.kind == "branch" && column.branch.unresolved && !column.worktree?.missing && (
                    <ConflictControls conflicts={conflicts} repositoryId={repositoryId} branch={column.branch} path={path} />
                )}
                {path
                    ? (
                        // A cleared recovery recreates the composer, so its preview runs again. Entering or leaving a
                        // Historical Edit does too, closing any open form while the saved draft carries over.
                        <WorkingChanges
                            key={`${path}:${blocked}:${edit != undefined}`}
                            column={column}
                            path={path}
                            inspected={inspected}
                            inspection={inspection}
                            createComposer={() => controller.composer(repositoryId, column.id, path, blocked)}
                            blocked={blocked}
                            sessionStashes={sessionStashes}
                            stashItems={stashItems}
                            view={view}
                            onViewChange={onViewChange}
                        />
                    )
                    : column.kind == "branch" && column.branch.markers.length > 0 && (
                        <StashedChanges
                            column={column}
                            inspected={inspected}
                            inspection={inspection}
                            view={view}
                            sessionStashes={sessionStashes}
                            stashItems={stashItems}
                            disabled={busy || blocked}
                            drop={stash => void controller.stashes.drop(repositoryId, stash)}
                        />
                    )}
                {column.kind == "branch" && (
                    <CommitTrail
                        column={column}
                        graph={graph}
                        users={controller.commitUsers}
                        inspected={inspected}
                        inspection={inspection}
                        root={path}
                        view={view}
                        onViewChange={onViewChange}
                        renameBranch={newName => branches.perform(repositoryId, { action: "branch-rename", name: column.branch.name, newName })}
                        createBranchAt={commit => branches.createAt(repositoryId, commit.objectId)}
                        createTagAt={commit => branches.tagAt(repositoryId, commit.objectId)}
                        moveIntoBase={branch => void branches.moveIntoBase(repositoryId, branch)}
                        restack={branch => void controller.rebase.restack(repositoryId, graph, branch)}
                        deleteBranch={branch => void branches.delete(repositoryId, branch)}
                        reword={(branch, commit, close) => controller.reword(repositoryId, branch.preferredRef, commit, close)}
                        checkOutDetached={path && !edit && !blocked
                            ? commit =>
                                void controller.worktrees.prepare(repositoryId, { action: "switch", path, commit: commit.objectId, move: false }, {
                                    checkoutLabel: commit.subject,
                                })
                            : undefined}
                        softReset={resettable && (commit => void branches.softReset(repositoryId, resettable, commit.objectId))}
                        editFrom={path && !column.worktree?.historicalEdit
                            ? commit => void controller.edits.enter(repositoryId, path, commit.objectId)
                            : undefined}
                        compareWith={to => controller.comparisonPicker.open(to, column.id)}
                        compare={(from, to) => controller.columns.openComparison(column.id, from, to)}
                        conflicts={conflicts}
                        publish={controller.publish}
                        pull={controller.pull}
                        busy={busy}
                        repositoryId={repositoryId}
                    />
                )}
            </div>
        </ColumnScopes>
    )
}

/**
 * What a column's lists and diffs share: where their changes move from, and how their diffs lay out. The
 * column's auxiliary columns share them too.
 */
export function ColumnScopes({ controller, repositoryId, graph, column, children }: {
    controller: AppController
    repositoryId: string
    graph: BranchGraph
    column: ColumnView
    children: ReactNode
}) {
    // Kept while what they hold stays, so the rows and diffs reading them don't re-render with every column update.
    let { composition, columns } = controller
    let branch = column.kind == "branch" ? column.branch.preferredRef : undefined
    let scope = useMemo(
        () => ({ composition, repositoryId, selectedRemote: graph.selectedRemote, branch }),
        [composition, repositoryId, graph.selectedRemote, branch],
    )
    let diffs = useMemo(
        () => ({ layout: column.diffLayout, setLayout: (layout: DiffLayout) => columns.setDiffLayout(column.id, layout) }),
        [columns, column.id, column.diffLayout],
    )
    return (
        <TransferScopeContext value={scope}>
            <DiffScopeContext value={diffs}>{children}</DiffScopeContext>
        </TransferScopeContext>
    )
}

/** The worktree a column's files live in, while it is on disk. */
export function columnRoot(column: ColumnView) {
    return column.worktree && !column.worktree.missing ? column.worktree.path : undefined
}
