import type { BranchGraph, ChangedFile, ChangesInventory, DiffLayout, DiffSource, FileHistoryEntry, FileHistoryPage, FileHistorySource } from "@laneway/shared"
import type { TransferSelection } from "../changes/composition"
import { createDiscards } from "../changes/discard"
import type { GitActivity } from "../state/git-activity"
import { errorMessage, type Notice } from "../state/notice"
import { sharedSnapshot } from "../state/shared-snapshot"
import { createStore, type RepositoryStore } from "../state/store"
import { type AuxiliaryColumn, AuxiliaryColumns } from "../workspace/auxiliary-columns"
import { defaultColumnWidth, type InspectedColumn } from "../workspace/branch-workspace"
import { comparisonTips } from "../workspace/comparison-columns"
import type { IndexPreview } from "../workspace/history-feedback"
import { type ColumnDiffs, createColumnDiffs, type DiffColumnState, type DiffColumnView, diffKey, type DiffsState } from "./column-diffs"
import { type CommitTrails, createCommitTrails, type HistoryState, type TrailState } from "./commit-trails"
import { type BlameState, type CommitDiffState, createFileHistories, type FileHistoryState } from "./file-histories"
import type { FileFilter } from "./file-list-view"
import type { FileDiffState } from "./inspection-diff-session"

type Api = Window["laneway"]

/** One list of files a column shows: its Working Changes, a stash, a commit, a comparison, or a Stash Column's stash. */
export interface FilesState {
    source: DiffSource
    inventory?: ChangesInventory
    loading: boolean
    error?: string
    /** Whether the list shows, for lists that fold away such as a stash's or a commit's. */
    open: boolean
}

export type { FileDiffState }
export { type DiffColumnView, diffKey } from "./column-diffs"
export { branchStack } from "./commit-trails"
export { type FileFilter, matchesFilter } from "./file-list-view"

export interface ColumnInspection {
    worktreePath?: string
    /** A stage, unstage or its Undo/Redo invalidates the open form's review. */
    indexRevision?: number
    stagedToken?: string
    confirmedIndex?: IndexPreview
    /**
     * Lists by group: `working`, its `working-staged` and `working-unstaged` views, stash or commit object IDs, a
     * comparison's `comparison`, and a Stash Column's `stash`.
     */
    files: Record<string, FilesState>
    /** Whole files chosen for a bulk action, as `group:path`; they all belong to one list. */
    selected: string[]
    showIgnored: boolean
    /** Histories by branch ID: the column's branch, and the bases below it that have been unfolded. */
    history: Record<string, HistoryState>
    /** The base chosen for a branch whose base is ambiguous, by branch ID. */
    bases: Record<string, string>
    /**
     * Open diffs by `diffKey`: a Workspace Column's show in its diff column, and a File History or Commit Diff
     * column's under their files' rows.
     */
    diffs: Record<string, FileDiffState>
    /** The list the column's diff column shows, while it has one, and the file at its top, whose row is marked. */
    diffColumn?: { group: string; shown?: string }
    /** The column's file filter, while it is open. */
    filter?: FileFilter
    /** The Commit Trail shows only commits with conflicts to resolve. */
    conflictsOnly?: boolean
}

/** How choosing files changes the files already chosen. */
export type FileChoice = "toggle" | "add" | "only"

/** Whether a Working Changes Discard can take a file: conflicts resolve, and submodules change, only on their own terms. */
export function discardable(file: ChangedFile) {
    return !file.conflicted && !file.submodule && !file.ignored
}

/** What a File History or Commit Diff column shows its files with: a column state of its own. */
interface HostedView {
    /** The auxiliary column's ID. */
    id: string
    /** The column it was opened from: a Workspace Column or another auxiliary column. */
    sourceId: string
    width: number
    /** The column state its files and diffs live in, which inspection calls take as their column. */
    hostId: string
    host: ColumnInspection
    /** Its diffs' layout, which isn't saved. */
    layout: DiffLayout
    /** Lists whose files and lines can be chosen to move: Working Changes, and commits its Workspace Column's branch can compose while that branch stays where it was read. */
    eligible: string[]
}

/** One file's history beside the column it was opened from; each entry unfolds to the file's diff in that commit. */
export interface FileHistoryView extends HostedView {
    kind: "history"
    source: FileHistorySource
    path: string
    page?: FileHistoryPage
    error?: string
    loading: boolean
    /** Entries showing their diff, by object ID, and `working` for a worktree's Working Changes. */
    expanded: string[]
    blame?: BlameState
}

/** A history entry's whole commit, with the files related to the history's file found on request. */
export interface CommitDiffView extends HostedView {
    kind: "commit"
    entry: FileHistoryEntry
    parentId?: string
    related?: FileHistoryPage
    error?: string
    loading: boolean
}

/** A column opened beside a Workspace Column; it closes with that column and isn't kept across restarts. */
export type AuxiliaryView = DiffColumnView | FileHistoryView | CommitDiffView

/** The File History or Commit Diff column among `views` whose files and diffs live in the column state `hostId`. */
export function hostedView(views: AuxiliaryView[], hostId: string) {
    return views.find((view): view is FileHistoryView | CommitDiffView => (view.kind == "history" || view.kind == "commit") && view.hostId == hostId)
}

export interface InspectionSnapshot {
    repositoryId?: string
    columns: Record<string, ColumnInspection>
    /** Each Workspace Column's auxiliary columns, in the order they show after it. */
    auxiliary: Record<string, AuxiliaryView[]>
    /** The auxiliary column that takes focus once it shows; `serial` rises each time one is to. */
    focused?: { id: string; serial: number }
    /** An auxiliary column that comes into view once it shows, leaving focus where it is; `serial` rises each time one is to. */
    revealed?: { id: string; serial: number }
    /** Whether every diff wraps its long lines rather than scrolling them sideways. */
    wrapLines: boolean
    /** Whether every diff compares lines without their whitespace, so changes to it alone don't show. */
    ignoreWhitespace: boolean
}

export interface Inspection extends RepositoryStore<InspectionSnapshot>, CommitTrails, ColumnDiffs {
    /**
     * Keeps lists for these columns of the active repository, reading Working Changes for any new worktree and
     * the history of any new branch; histories whose branch moved in `graph` are read again.
     */
    retain(repositoryId: string, columns: InspectedColumn[], graph: BranchGraph): void
    /** Reads every Working Changes list again, keeping each on screen until a different one arrives. */
    refreshWorking(): void
    /** Staging affects just this worktree and comparisons that include its changes. */
    refreshIndex(repositoryId: string, path: string, stagedToken?: string, paths?: string[], confirmed?: IndexPreview): Promise<void>
    /** Reads a column's Working Changes again; `quiet` keeps the current list until a different one arrives. */
    readWorking(columnId: string, quiet?: boolean): Promise<void>
    /** Reads a list again after it failed. */
    retry(columnId: string, group: string): void
    /** Shows or hides a stash's files, reading them, and its untracked files, the first time. */
    toggleStash(columnId: string, objectId: string): void
    /** Shows or hides a commit's files, reading them the first time. */
    toggleCommit(columnId: string, objectId: string): void
    /** Compares a merge commit with another of its parents. */
    chooseParent(columnId: string, objectId: string, parentId: string): void
    /** Drops choices that rewritten history made stale. */
    rewritten(): void
    /** Closes an auxiliary column and the ones opened from it. */
    closeAuxiliary(id: string): void
    resizeAuxiliary(id: string, width: number): void
    /**
     * Opens a file's history beside `fromId`: a Workspace Column, the column state of a File History or Commit Diff
     * column, or a diff column. A history already open there for the same file takes focus instead.
     */
    openHistory(fromId: string, source: FileHistorySource, path: string): void
    /** Unfolds a history entry to its file's diff, or its worktree's Working Changes without `objectId`, or folds it. */
    toggleHistoryEntry(id: string, objectId?: string): void
    /** Reads a history again after it failed, or its next page. */
    readFileHistory(id: string, more?: boolean): void
    /** Follows a copy origin for an entry Git couldn't follow, or none, reading the history again. */
    chooseOrigin(id: string, objectId: string, previousPath?: string): void
    /** Shows who last changed each line of an entry's file, or the next page of lines. */
    blame(id: string, objectId: string, more?: boolean): void
    closeBlame(id: string): void
    /** Opens an entry's whole commit beside its history. */
    openCommitDiff(id: string, objectId: string): void
    /** Compares a merge commit's diff with another of its parents. */
    chooseCommitParent(id: string, parentId: string): void
    /** Finds files related to the history's file in a commit diff, or the next page of them. */
    findRelated(id: string, more?: boolean): void
    /** Lays out an auxiliary column's diffs, for the session only. */
    setLayout(columnId: string, layout: DiffLayout): void
    /** Opens the column's file filter, empty, unless it is already open. */
    openFilter(columnId: string): void
    /** Narrows the column's lists, closing the diffs of files the filter hides. */
    setFilter(columnId: string, filter: FileFilter): void
    /** Closes the column's file filter, showing every file again. */
    closeFilter(columnId: string): void
    /** Follows a renamed branch in the histories read from it. */
    renamed(oldRef: string, newRef: string): void
    /**
     * Chooses whole files together. `toggle` clears them when all are already chosen and otherwise chooses them all,
     * `add` only chooses them, and `only` chooses them in place of every other file.
     */
    select(columnId: string, group: string, files: ChangedFile[], how?: FileChoice): void
    clearSelection(columnId: string): void
    setShowIgnored(columnId: string, showIgnored: boolean): void
    /** What discarding `file` from `group` would discard, and the menu label for it; nothing for lists that don't discard. */
    discardTarget(columnId: string, group: string, file: ChangedFile): { label: string; files: ChangedFile[] } | undefined
    discard(columnId: string, group: string, file: ChangedFile): Promise<void>
    /** Discards every discardable Working Change in the column's worktree, staged or not, as one discard with Undo. */
    discardAll(columnId: string): Promise<void>
    /** Undoes the discards whose notice still shows; false when there are none, so Ctrl+Z can undo something else. */
    undoDiscard(): boolean
}

interface ColumnState extends Omit<ColumnInspection, keyof TrailState | "diffs" | "diffColumn">, TrailState, DiffsState<ColumnState> {
    id: string
    repositoryId: string
    generations: Record<string, number>
    /** A branch column's branch. */
    branchId?: string
    /** A hidden ref must be refreshed even if the visible graph is unchanged. */
    comparisonOutsideGraph?: boolean
    /** The ordered endpoints and visible tips at the last read. */
    comparisonKey?: string
    /** A comparison ending at a worktree's files, read again with its Working Changes. */
    comparisonSource?: DiffSource
    /** For an auxiliary column's state, the Workspace Column it descends from, and its own auxiliary column. */
    root?: ColumnState
    auxiliaryId?: string
    layout?: DiffLayout
    /** The composition tips its lists were read against; files and lines can only be chosen while they hold. */
    compositionKey?: string
}

interface HistoryColumnState {
    kind: "history"
    history: FileHistoryState
    host: ColumnState
}

interface CommitColumnState {
    kind: "commit"
    commit: CommitDiffState
    host: ColumnState
}

type AuxiliaryValue = DiffColumnState<ColumnState> | HistoryColumnState | CommitColumnState

interface InspectionOptions {
    activity?: GitActivity
    api: Api
    notify(notice: Notice): () => void
    /** Puts a list's files in the order its rows show them. */
    displayOrder(files: ChangedFile[]): ChangedFile[]
}

/** The files and commits each Workspace Column shows, read from Git as the column needs them. */
export function createInspection({ api, notify, displayOrder, activity }: InspectionOptions): Inspection {
    let store = createStore<InspectionSnapshot>({ columns: {}, auxiliary: {}, wrapLines: true, ignoreWhitespace: false })
    let published = new Map<string, InspectionSnapshot>()
    let repositories = new Map<string, Map<string, ColumnState>>()
    let graphs = new Map<string, BranchGraph>()
    let auxiliaries = new Map<string, AuxiliaryColumns<AuxiliaryValue>>()
    // Auxiliary columns' own column states, by repository.
    let hosts = new Map<string, Map<string, ColumnState>>()
    let hostSerial = 0
    let historyHosts = new Map<FileHistoryState, ColumnState>()
    let activeId: string | undefined
    // The auxiliary columns asked to show, by repository: one opened in another repository doesn't change this one's.
    let focused = new Map<string, NonNullable<InspectionSnapshot["focused"]>>()
    let revealed = new Map<string, NonNullable<InspectionSnapshot["revealed"]>>()
    let discards = createDiscards({
        api,
        notify,
        changed: (repositoryId, worktreePath) => {
            for (let state of allStates(repositoryId)) {
                if (state.worktreePath == worktreePath)
                    void read(repositoryId, state, "working", { kind: "working", worktreePath }, true)
            }
        },
    })
    let histories = createFileHistories({
        api,
        update: () => publish(),
        composition: history => compositionTips(historyHosts.get(history)?.root),
        // A moved history drops the commits it no longer shows, and anything chosen in them.
        changed(history) {
            let host = historyHosts.get(history)
            if (!host)
                return
            host.compositionKey = JSON.stringify(compositionTips(host.root))
            for (let group of Object.keys(host.files)) {
                if (!group.startsWith("working") && !history.page?.entries.some(entry => entry.objectId == group)) {
                    diffs.closeGroup(host, group)
                    delete host.files[group]
                }
            }
            host.selected = []
            diffs.clearLines(host)
        },
    })
    let trails = createCommitTrails<ColumnState>({
        api,
        activeId: () => activeId,
        graph: repositoryId => graphs.get(repositoryId),
        column: columnState,
        columns: () => activeId ? repositories.get(activeId)?.values() ?? [] : [],
        alive,
        publish,
        publishFor,
        openCommit,
    })
    let diffs = createColumnDiffs<ColumnState>({
        api,
        activeId: () => activeId,
        column: columnState,
        everyColumn: () => [...new Set([...repositories.keys(), ...hosts.keys()])].flatMap(allStates),
        alive,
        publish,
        publishFor,
        displayOrder,
        readCommit: (state, objectId) => read(state.repositoryId, state, objectId, { kind: "commit", objectId }),
        subject: commitSubject,
        discardLines: (repositoryId, worktreePath, path, lines, lineIds) => discards.lines(repositoryId, worktreePath, path, lines, lineIds),
        auxiliary: {
            open: (repositoryId, sourceId, column, dispose, width) =>
                auxiliaryFor(repositoryId).open(sourceId, "diff", () => ({ value: column, dispose }), width).id,
            width(column) {
                let { owner } = column
                return auxiliaryFor(owner.repositoryId).descendants(owner.auxiliaryId ?? owner.id).find(node => node.value == column)?.width
            },
            close: (repositoryId, id) => auxiliaryFor(repositoryId).close(id),
            diffColumn(id) {
                let value = auxiliaryNode(id)?.node.value
                return value?.kind == "diff" ? value : undefined
            },
            focus: focusAuxiliary,
            reveal: revealAuxiliary,
        },
    })

    function publish() {
        let columns = activeId ? repositories.get(activeId) : undefined
        let tree = activeId ? auxiliaryFor(activeId) : undefined
        let snapshot: InspectionSnapshot = {
            repositoryId: activeId,
            columns: Object.fromEntries([...columns?.values() ?? []].map(state => [state.id, inspected(state)])),
            auxiliary: Object.fromEntries([...columns?.keys() ?? []].map(id => [id, tree?.descendants(id).map(auxiliaryView) ?? []])),
            focused: activeId ? focused.get(activeId) : undefined,
            revealed: activeId ? revealed.get(activeId) : undefined,
            ...diffs.settings(),
        }
        if (activeId) {
            snapshot = sharedSnapshot(published.get(activeId), snapshot)
            published.set(activeId, snapshot)
        }
        store.publish(snapshot)
    }

    function inspected(state: ColumnState): ColumnInspection {
        return {
            worktreePath: state.worktreePath,
            indexRevision: state.indexRevision,
            stagedToken: state.stagedToken,
            confirmedIndex: state.confirmedIndex,
            files: { ...state.files },
            selected: state.selected,
            showIgnored: state.showIgnored,
            history: { ...state.history },
            bases: { ...state.bases },
            ...diffs.view(state),
            filter: state.filter,
            conflictsOnly: state.conflictsOnly,
        }
    }

    function auxiliaryView(node: AuxiliaryColumn<AuxiliaryValue>): AuxiliaryView {
        let value = node.value
        let placed = { id: node.id, sourceId: node.sourceId, width: node.width }
        if (value.kind == "diff")
            return { ...placed, ...diffs.columnView(value) }
        let { host } = value
        let composable = value.kind == "history"
            ? value.history.error ? [] : value.history.page?.entries.filter(entry => entry.composable).map(entry => entry.objectId) ?? []
            : value.commit.entry.composable
            ? [value.commit.entry.objectId]
            : []
        let fresh = host.compositionKey == JSON.stringify(compositionTips(host.root))
        let hosted = { ...placed, hostId: host.id, host: inspected(host), layout: host.layout ?? "unified", eligible: ["working", ...fresh ? composable : []] }
        if (value.kind == "history") {
            let { history } = value
            return {
                kind: "history",
                ...hosted,
                source: history.source,
                path: history.path,
                page: history.page,
                error: history.error,
                loading: history.loading,
                expanded: [...history.expanded],
                blame: history.blame && { ...history.blame },
            }
        }
        let { commit } = value
        return {
            kind: "commit",
            ...hosted,
            entry: commit.entry,
            parentId: commit.parentId,
            related: commit.related,
            error: commit.error,
            loading: commit.loading,
        }
    }

    function hostsFor(repositoryId: string) {
        let states = hosts.get(repositoryId)
        if (!states) {
            states = new Map()
            hosts.set(repositoryId, states)
        }
        return states
    }

    function allStates(repositoryId: string) {
        return [...repositories.get(repositoryId)?.values() ?? [], ...hostsFor(repositoryId).values()]
    }

    function alive(state: ColumnState) {
        return (state.root ? hostsFor(state.repositoryId) : repositories.get(state.repositoryId))?.get(state.id) == state
    }

    // A history's commits can move onto its Workspace Column's branch while that branch and the primary branch stay put.
    function compositionTips(root?: ColumnState) {
        let graph = root && graphs.get(root.repositoryId)
        let primary = graph?.branches.find(branch => branch.primary)
        let branch = graph?.branches.find(candidate => candidate.id == root?.branchId)
        return branch && !branch.remoteOnly && primary ? { tip: branch.tip, primaryTip: primary.tip } : undefined
    }

    // Each repository keeps its own auxiliary columns, rooted at its Workspace Columns.
    function auxiliaryFor(repositoryId: string) {
        let tree = auxiliaries.get(repositoryId)
        if (!tree) {
            tree = new AuxiliaryColumns()
            auxiliaries.set(repositoryId, tree)
        }
        return tree
    }

    function auxiliaryNode(id: string) {
        if (!activeId)
            return undefined
        let tree = auxiliaryFor(activeId)
        for (let rootId of repositories.get(activeId)?.keys() ?? []) {
            let node = tree.descendants(rootId).find(candidate => candidate.id == id)
            if (node)
                return { tree, node }
        }
        return undefined
    }

    function focusAuxiliary(id: string) {
        if (activeId)
            focused.set(activeId, { id, serial: (focused.get(activeId)?.serial ?? 0) + 1 })
    }

    function revealAuxiliary(id: string) {
        if (activeId)
            revealed.set(activeId, { id, serial: (revealed.get(activeId)?.serial ?? 0) + 1 })
    }

    // A column closed while its read was under way no longer shows anything.
    function publishFor(repositoryId: string, state: ColumnState) {
        if (repositoryId == activeId && alive(state))
            publish()
    }

    function columnState(columnId: string) {
        return activeId ? repositories.get(activeId)?.get(columnId) ?? hostsFor(activeId).get(columnId) : undefined
    }

    function requestId(state: ColumnState, group: string) {
        return `inspection:${state.id}:files:${group}`
    }

    function createState(repositoryId: string, id: string, worktreePath?: string, root?: ColumnState): ColumnState {
        let state: ColumnState = {
            id,
            repositoryId,
            worktreePath,
            root,
            files: {},
            selected: [],
            showIgnored: false,
            ...trails.initial(),
            generations: {},
            ...diffs.initial(repositoryId, () => state),
        }
        if (!root)
            auxiliaryFor(repositoryId).addRoot(id)
        return state
    }

    // An auxiliary column's state shows its files with the Workspace Column's scopes, its diffs unified to start.
    function createHost(root: ColumnState, worktreePath?: string) {
        let host = createState(root.repositoryId, `auxiliary-host:${++hostSerial}`, worktreePath, root)
        host.layout = "unified"
        host.compositionKey = JSON.stringify(compositionTips(root))
        hostsFor(root.repositoryId).set(host.id, host)
        return host
    }

    // A closed column cancels its reads and closes the auxiliary columns opened from it.
    function dispose(states: Map<string, ColumnState>, state: ColumnState) {
        states.delete(state.id)
        for (let group of Object.keys(state.files))
            void api.cancelInspection(state.repositoryId, requestId(state, group))
        diffs.dispose(state)
        if (!state.root)
            auxiliaryFor(state.repositoryId).close(state.id)
    }

    /** Where a column opened from `fromId` attaches, and the state whose files it came from. */
    function attachment(fromId: string) {
        let state = columnState(fromId)
        if (state)
            return { owner: state, sourceId: state.auxiliaryId ?? state.id }
        let value = auxiliaryNode(fromId)?.node.value
        return value?.kind == "diff" ? { owner: value.owner, sourceId: fromId } : undefined
    }

    function historyColumn(id: string) {
        let value = auxiliaryNode(id)?.node.value
        return value?.kind == "history" ? value : undefined
    }

    function commitColumn(id: string) {
        let found = auxiliaryNode(id)
        return found?.node.value.kind == "commit" ? { ...found, value: found.node.value } : undefined
    }

    function commitSubject(state: ColumnState, objectId: string) {
        let hosted = state.auxiliaryId ? auxiliaryNode(state.auxiliaryId)?.node.value : undefined
        if (hosted?.kind == "commit" && hosted.commit.entry.objectId == objectId)
            return hosted.commit.entry.subject
        return trails.subject(state, objectId)
    }

    async function read(repositoryId: string, state: ColumnState, group: string, source: DiffSource, quiet = false, paths?: string[], background = false) {
        let generation = (state.generations[group] ?? 0) + 1
        state.generations[group] = generation
        if ((background || quiet && group == "comparison") && activity?.busy) {
            await activity.wait()
            if (!alive(state) || state.generations[group] != generation)
                return
        }
        let files = state.files[group] ?? { source, loading: false, open: true }
        // A comparison's list holds the source its refs resolved to, so a quiet read of the same column's refs keeps it too.
        let keep = quiet && files.inventory != undefined
            && (JSON.stringify(files.source) == JSON.stringify(source) || group == "comparison" && source.kind == "refs")
        state.files[group] = keep ? files : { ...files, source, loading: true, error: undefined, open: true }
        if (!keep)
            publishFor(repositoryId, state)

        let next: FilesState
        try {
            let includeIgnored = group == "working" && state.showIgnored
            let refresh = paths?.length && files.inventory ? { version: files.inventory.version, paths } : undefined
            let result = await api.readChanges(repositoryId, requestId(state, group), { source, includeIgnored, refresh })
            if (state.generations[group] != generation)
                return
            if (!result.ok)
                throw new Error(result.error.message)
            if (result.inventory.partial) {
                queueMicrotask(() => {
                    if (alive(state) && state.generations[group] == generation)
                        void readWorkingFor(repositoryId, state, true, undefined, true)
                })
            }
            if (keep && files.inventory?.version == result.inventory.version && !files.error && !(group == "working" && state.confirmedIndex))
                return
            next = { ...state.files[group]!, source: result.inventory.source, inventory: result.inventory, loading: false, error: undefined }
        } catch (error) {
            if (state.generations[group] != generation)
                return
            next = { ...state.files[group]!, loading: false, error: errorMessage(error) }
        }
        if (group == "working")
            state.confirmedIndex = undefined
        let listed = diffs.listing(state, group)
        state.files[group] = next
        let inventory = next.inventory
        function unchanged(path: string) {
            let version = files.inventory?.workingVersions?.[path]
            return typeof version == "string" && version == inventory?.workingVersions?.[path]
        }
        if (!next.error && files.inventory && files.inventory.version != inventory?.version) {
            state.selected = state.selected.filter(id => {
                if (group == "working" && (id.startsWith("working:") || id.startsWith("working-")))
                    return unchanged(id.slice(id.indexOf(":") + 1))
                return !id.startsWith(`${group}:`)
            })
        }
        // Working Changes show as a staged list above an unstaged one, both views of the one inventory.
        if (group == "working" && next.inventory) {
            for (let view of ["staged", "unstaged"] as const) {
                state.files[`working-${view}`] = {
                    ...next,
                    inventory: {
                        ...next.inventory,
                        files: next.inventory.files.filter(file => view == "staged" ? file.staged : file.unstaged || file.untracked),
                    },
                }
            }
        }
        listed(files, next, quiet, unchanged)
        publishFor(repositoryId, state)
    }

    // A commit's files show unfolded, read the first time.
    function openCommit(repositoryId: string, state: ColumnState, objectId: string) {
        let files = state.files[objectId]
        if (!files)
            void read(repositoryId, state, objectId, { kind: "commit", objectId })
        else if (!files.open)
            state.files[objectId] = { ...files, open: true }
    }

    function discardTarget(columnId: string, group: string, file: ChangedFile) {
        let state = columnState(columnId)
        let files = state?.files[group]
        if (!state || !files || !group.startsWith("working-") || files.source.kind != "working" || !discardable(file))
            return undefined
        let view = group == "working-staged" ? "staged" : "unstaged"
        // A right-click on one of the chosen files acts on all of them.
        let chosen = files.inventory?.files.filter(candidate => state.selected.includes(`${group}:${candidate.path}`)) ?? []
        let targets = chosen.length > 1 && chosen.some(candidate => candidate.path == file.path) ? chosen.filter(discardable) : [file]
        let label = targets.length > 1
            ? `Discard ${targets.length} selected files`
            : view == "staged"
            ? file.unstaged ? "Discard all changes" : "Discard staged changes"
            : file.untracked
            ? "Delete untracked file"
            : file.staged
            ? "Discard unstaged changes"
            : "Discard changes"
        return { label, files: targets }
    }

    function readWorkingFor(repositoryId: string, state: ColumnState, quiet: boolean, paths?: string[], background = false) {
        if (state.worktreePath)
            return read(repositoryId, state, "working", { kind: "working", worktreePath: state.worktreePath }, quiet, paths, background)
        return Promise.resolve()
    }

    function forget(state: ColumnState, group: string) {
        state.selected = state.selected.filter(id => !id.startsWith(`${group}:`))
    }

    return {
        subscribe: store.subscribe,
        snapshot: store.snapshot,
        snapshotFor: repositoryId => published.get(repositoryId),
        ...trails.commands,
        ...diffs.commands,

        retain(repositoryId, columns, graph) {
            // The Workspace Columns retain on every change of theirs, so only a change here publishes.
            let changed = activeId != repositoryId
            activeId = repositoryId
            graphs.set(repositoryId, graph)
            let states = repositories.get(repositoryId) ?? new Map<string, ColumnState>()
            repositories.set(repositoryId, states)
            for (let [id, state] of states) {
                if (!columns.some(column => column.id == id)) {
                    dispose(states, state)
                    changed = true
                }
            }
            for (let column of columns) {
                let worktreePath = column.worktreeMissing ? undefined : column.worktreePath
                let state = states.get(column.id)
                let newColumn = !state || state.worktreePath != worktreePath
                if (!state || newColumn) {
                    if (state)
                        dispose(states, state)
                    state = createState(repositoryId, column.id, worktreePath)
                    states.set(column.id, state)
                    changed = true
                    void readWorkingFor(repositoryId, state, false, undefined, column.hidden)
                    if (column.branch)
                        void trails.read(repositoryId, state, column.branch)
                    // A stash never changes, so its one read lasts as long as its column.
                    if (column.stash)
                        void read(repositoryId, state, "stash", { kind: "stash", objectId: column.stash })
                }
                state.branchId = column.branch?.id
                // A moved branch at either end, or Working Changes included or left out, changes the comparison; its list
                // and open diffs read again quietly.
                if (column.comparison) {
                    let { from, to } = column.comparison
                    let tips = comparisonTips(graph, from, to)
                    let key = JSON.stringify([column.comparison, tips])
                    if (state.comparisonKey != key) {
                        state.comparisonOutsideGraph = tips.includes(null)
                        state.comparisonKey = key
                        state.comparisonSource = { kind: "refs", ...column.comparison }
                        void read(repositoryId, state, "comparison", state.comparisonSource, !newColumn)
                    }
                }
                if (newColumn)
                    continue
                // A moved branch, base, or remote tip shows different commits.
                if (trails.moved(repositoryId, state, graph))
                    changed = true
            }
            if (changed)
                publish()
        },

        refreshWorking() {
            if (!activeId)
                return
            for (let state of allStates(activeId)) {
                void readWorkingFor(activeId, state, true, undefined, true)
                if (
                    state.comparisonSource?.kind == "refs"
                    && (state.comparisonSource.fromWorktreePath || state.comparisonSource.worktreePath || state.comparisonOutsideGraph)
                ) {
                    void read(activeId, state, "comparison", state.comparisonSource, true)
                }
            }
            histories.refresh(activeId)
        },

        async refreshIndex(repositoryId, path, stagedToken, paths, confirmed) {
            await Promise.all(
                allStates(repositoryId).map(state => {
                    if (state.worktreePath == path) {
                        state.indexRevision = (state.indexRevision ?? 0) + 1
                        state.stagedToken = stagedToken
                        if (!paths?.length)
                            return readWorkingFor(repositoryId, state, true)
                        // A second gesture can finish before the first read. Recheck both sets of paths.
                        let preview = new Map(state.confirmedIndex)
                        for (let file of paths) {
                            let status = confirmed?.get(file)
                            if (status)
                                preview.set(file, status)
                            else
                                preview.delete(file)
                        }
                        state.confirmedIndex = preview
                        publishFor(repositoryId, state)
                        void readWorkingFor(repositoryId, state, true, [...new Set([...paths, ...preview.keys()])])
                        return
                    }
                    let source = state.comparisonSource
                    if (source?.kind == "refs" && (source.fromWorktreePath == path || source.worktreePath == path))
                        void read(repositoryId, state, "comparison", source, true)
                }),
            )
        },

        async readWorking(columnId, quiet = false) {
            let state = columnState(columnId)
            if (state && activeId)
                await readWorkingFor(activeId, state, quiet)
        },

        retry(columnId, group) {
            let state = columnState(columnId)
            let files = state?.files[group]
            if (state && files && activeId)
                void read(activeId, state, group, files.source)
        },

        toggleStash(columnId, objectId) {
            let state = columnState(columnId)
            if (!state || !activeId)
                return
            let files = state.files[objectId]
            if (files) {
                state.files[objectId] = { ...files, open: !files.open }
                publish()
                return
            }
            // Untracked files live on the stash's third parent, so they are read alongside the tracked ones.
            let repositoryId = activeId
            void read(repositoryId, state, objectId, { kind: "commit", objectId }).then(() => {
                let untracked = state.files[objectId]?.inventory?.parents[2]
                if (untracked)
                    return read(repositoryId, state, untracked, { kind: "commit", objectId: untracked })
            })
        },

        toggleCommit(columnId, objectId) {
            let state = columnState(columnId)
            if (!state || !activeId)
                return
            let files = state.files[objectId]
            if (!files)
                return void read(activeId, state, objectId, { kind: "commit", objectId })
            if (files.open) {
                forget(state, objectId)
                diffs.closeGroup(state, objectId)
            }
            state.files[objectId] = { ...files, open: !files.open }
            publish()
        },

        chooseParent(columnId, objectId, parentId) {
            let state = columnState(columnId)
            if (!state || !activeId)
                return
            forget(state, objectId)
            diffs.closeGroup(state, objectId)
            void read(activeId, state, objectId, { kind: "commit", objectId, parentId })
        },

        rewritten() {
            for (let state of activeId ? allStates(activeId) : []) {
                state.selected = []
                diffs.clearLines(state)
            }
            publish()
        },

        closeAuxiliary(id) {
            let found = auxiliaryNode(id)
            if (found) {
                found.tree.close(id)
                publish()
            }
        },

        resizeAuxiliary(id, width) {
            let found = auxiliaryNode(id)
            if (found) {
                found.node.width = Math.round(width)
                publish()
            }
        },

        openHistory(fromId, source, path) {
            let attached = attachment(fromId)
            if (!attached)
                return
            let root = attached.owner.root ?? attached.owner
            let node = auxiliaryFor(root.repositoryId).open(attached.sourceId, JSON.stringify(["history", source, path]), () => {
                let history = histories.history(root.repositoryId, source, path)
                let host = createHost(root, source.kind == "worktree" ? source.worktreePath : undefined)
                historyHosts.set(history, host)
                queueMicrotask(() => void histories.read(history))
                return {
                    value: { kind: "history", history, host },
                    dispose() {
                        histories.dispose(history)
                        historyHosts.delete(history)
                        dispose(hostsFor(root.repositoryId), host)
                    },
                }
            })
            if (node.value.kind == "history")
                node.value.host.auxiliaryId = node.id
            focusAuxiliary(node.id)
            publish()
        },

        toggleHistoryEntry(id, objectId) {
            let column = historyColumn(id)
            if (!column)
                return
            let { history, host } = column
            let group = objectId ?? "working"
            if (history.expanded.delete(group)) {
                diffs.closeGroup(host, group)
                return publish()
            }
            let entry = history.page?.entries.find(candidate => candidate.objectId == objectId)
            let source: DiffSource | undefined = entry
                ? { kind: "commit", objectId: entry.objectId, parentId: entry.followedParent }
                : !objectId && host.worktreePath
                ? { kind: "working", worktreePath: host.worktreePath }
                : undefined
            if (!source)
                return
            history.expanded.add(group)
            // An entry shows its file's diff in that commit straight away.
            void read(host.repositoryId, host, group, source).then(() => {
                let file = entry && host.files[group]?.inventory?.files.find(candidate => candidate.path == entry.path)
                if (file && alive(host) && history.expanded.has(group) && !host.diffs[diffKey(group, file.path)])
                    diffs.toggle(host, group, file.path)
            })
        },

        readFileHistory(id, more = false) {
            let column = historyColumn(id)
            if (column)
                void histories.read(column.history, more)
        },

        chooseOrigin(id, objectId, previousPath) {
            let column = historyColumn(id)
            let entry = column?.history.page?.entries.find(candidate => candidate.objectId == objectId)
            if (column && entry)
                histories.chooseOrigin(column.history, entry, previousPath)
        },

        blame(id, objectId, more = false) {
            let column = historyColumn(id)
            let entry = more ? column?.history.blame?.entry : column?.history.page?.entries.find(candidate => candidate.objectId == objectId)
            if (column && entry)
                void histories.blame(column.history, entry, more)
        },

        closeBlame(id) {
            let column = historyColumn(id)
            if (column) {
                column.history.blame = undefined
                publish()
            }
        },

        openCommitDiff(id, objectId) {
            let found = auxiliaryNode(id)
            let column = found?.node.value
            let entry = column?.kind == "history" ? column.history.page?.entries.find(candidate => candidate.objectId == objectId) : undefined
            if (!found || column?.kind != "history" || !entry)
                return
            let root = column.host.root!
            let node = found.tree.open(id, JSON.stringify(["commit", entry.objectId, entry.followedParent]), () => {
                let commit = histories.commit(root.repositoryId, entry)
                let host = createHost(root)
                void read(root.repositoryId, host, entry.objectId, { kind: "commit", objectId: entry.objectId, parentId: entry.followedParent })
                return {
                    value: { kind: "commit", commit, host },
                    dispose() {
                        histories.dispose(commit)
                        dispose(hostsFor(root.repositoryId), host)
                    },
                }
            }, defaultColumnWidth)
            if (node.value.kind == "commit")
                node.value.host.auxiliaryId = node.id
            focusAuxiliary(node.id)
            publish()
        },

        chooseCommitParent(id, parentId) {
            let found = commitColumn(id)
            if (!found)
                return
            let { commit, host } = found.value
            // Columns opened from its related files belong to the old comparison.
            for (let child of found.tree.descendants(id).filter(candidate => candidate.sourceId == id))
                found.tree.close(child.id)
            histories.cancel(commit)
            commit.parentId = parentId
            commit.related = undefined
            commit.error = undefined
            diffs.closeGroup(host, commit.entry.objectId)
            host.selected = []
            void read(host.repositoryId, host, commit.entry.objectId, { kind: "commit", objectId: commit.entry.objectId, parentId })
        },

        findRelated(id, more = false) {
            let found = commitColumn(id)
            if (found)
                void histories.related(found.value.commit, more)
        },

        openFilter(columnId) {
            let state = columnState(columnId)
            if (state && !state.filter) {
                state.filter = { text: "", status: "all" }
                publish()
            }
        },

        setFilter(columnId, filter) {
            let state = columnState(columnId)
            if (!state)
                return
            state.filter = filter
            diffs.filtered(state)
            publish()
        },

        closeFilter(columnId) {
            let state = columnState(columnId)
            if (state?.filter) {
                state.filter = undefined
                diffs.filtered(state)
                publish()
            }
        },

        setLayout(columnId, layout) {
            let state = columnState(columnId)
            if (state?.root) {
                state.layout = layout
                publish()
            }
        },

        renamed(oldRef, newRef) {
            if (activeId)
                histories.renamed(activeId, oldRef, newRef)
        },

        select(columnId, group, files, how = "toggle") {
            let state = columnState(columnId)
            if (!state)
                return
            let ids = files.map(file => `${group}:${file.path}`)
            let selected = new Set(how == "only" ? [] : state.selected.filter(id => id.startsWith(`${group}:`)))
            let remove = how == "toggle" && ids.every(id => selected.has(id))
            for (let id of ids) {
                if (remove)
                    selected.delete(id)
                else
                    selected.add(id)
            }
            state.selected = [...selected]
            publish()
        },

        clearSelection(columnId) {
            let state = columnState(columnId)
            if (state) {
                state.selected = []
                publish()
            }
        },

        setShowIgnored(columnId, showIgnored) {
            let state = columnState(columnId)
            if (!state || !activeId)
                return
            state.showIgnored = showIgnored
            void readWorkingFor(activeId, state, false)
        },

        discardTarget,

        async discard(columnId, group, file) {
            let state = columnState(columnId)
            let target = discardTarget(columnId, group, file)
            if (!state?.worktreePath || !target || !activeId)
                return
            await discards.files(activeId, state.worktreePath, group == "working-staged" ? "staged" : "unstaged", target.files)
        },

        async discardAll(columnId) {
            let state = columnState(columnId)
            let files = state?.files.working?.inventory?.files.filter(discardable)
            if (!state?.worktreePath || !files?.length || !activeId)
                return
            // A staged discard returns each file to HEAD, whichever list it shows in.
            await discards.files(activeId, state.worktreePath, "staged", files)
        },

        undoDiscard: () => discards.undo(),
    }
}

/**
 * What Apply changes moves into the edited commit, by ordinary composition's selection rules: the lines chosen
 * in one diff, otherwise the chosen files, otherwise every Historical Working Change.
 */
export function applySelection(repositoryId: string, path: string, inspected: ColumnInspection | undefined, selectedRemote?: string): TransferSelection {
    let common = { repositoryId, selectedRemote, source: { kind: "working" as const, worktreePath: path } }
    let lines = Object.values(inspected?.diffs ?? {}).find(diff => diff.group.startsWith("working-") && diff.page && diff.selection?.lineIds.length)
    let chosen = inspected?.selected.filter(id => id.startsWith("working-")) ?? []
    let group = chosen[0]?.slice(0, chosen[0].indexOf(":"))
    if (lines) {
        let { page, selection } = lines as Required<typeof lines>
        return {
            ...common,
            files: [{ path: lines.path, version: page.version, entireFile: page.entireFile, lineIds: selection.lineIds }],
            view: lines.view == "staged" || lines.view == "unstaged" ? lines.view : "combined",
            label: `${selection.lineIds.length} lines in ${lines.path}`,
        }
    } else if (group) {
        return {
            ...common,
            files: chosen.map(id => ({ path: id.slice(group.length + 1) })),
            inventoryVersion: inspected?.files[group]?.inventory?.version,
            view: group == "working-staged" ? "staged" : "unstaged",
            label: chosen.length == 1 ? chosen[0]!.slice(group.length + 1) : `${chosen.length} files`,
        }
    } else {
        return { ...common, inventoryVersion: inspected?.files.working?.inventory?.version, label: "Historical Working Changes" }
    }
}
