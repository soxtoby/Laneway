import type { BranchGraph, DiffLayout, DiffSource, FileHistoryEntry, FileHistoryPage, FileHistorySource } from "@laneway/shared"
import { defaultColumnWidth } from "../workspace/branch-workspace"
import { diffKey } from "./column-diffs"
import { type BlameState, type CommitDiffState, createFileHistories, type FileHistoryState } from "./file-histories"
import type { AuxiliaryView, ColumnInspection, FilesState } from "./inspection"
import type { FileDiffState } from "./inspection-diff-session"

type Api = Window["laneway"]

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

/** The File History or Commit Diff column among `views` whose files and diffs live in the column state `hostId`. */
export function hostedView(views: AuxiliaryView[], hostId: string) {
    return views.find((view): view is FileHistoryView | CommitDiffView => (view.kind == "history" || view.kind == "commit") && view.hostId == hostId)
}

/** A File History column as these columns keep it, in the auxiliary columns beside the column it was opened from. */
export interface HistoryColumnState<Column> {
    kind: "history"
    history: FileHistoryState
    host: Column
}

/** A Commit Diff column as these columns keep it. */
export interface CommitColumnState<Column> {
    kind: "commit"
    commit: CommitDiffState
    host: Column
}

export type HostedColumnState<Column> = HistoryColumnState<Column> | CommitColumnState<Column>

/** What a host keeps for the auxiliary column it shows in, which only these columns change. */
export interface HostState {
    /** Its own auxiliary column. */
    auxiliaryId?: string
    layout?: DiffLayout
    /** The composition tips its lists were read against; files and lines can only be chosen while they hold. */
    compositionKey?: string
}

/** A column state as these columns need it: a host of theirs, or the column one descends from. */
export interface HostColumn<Column> extends HostState {
    readonly id: string
    readonly repositoryId: string
    readonly worktreePath?: string
    /** For a host, the Workspace Column it descends from. */
    readonly root?: Column
    /** A branch column's branch. */
    readonly branchId?: string
    readonly files: Readonly<Record<string, FilesState>>
    readonly diffs: Readonly<Record<string, FileDiffState>>
}

/** What File History and Commit Diff columns are asked for. */
export interface HistoryColumns {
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
    /** Follows a renamed branch in the histories read from it. */
    renamed(oldRef: string, newRef: string): void
}

interface Options<Column extends HostColumn<Column>> {
    api: Api
    /** The repository that shows. */
    activeId(): string | undefined
    /** A repository's Branch Graph, as its columns last had it. */
    graph(repositoryId: string): BranchGraph | undefined
    /** One of the active repository's columns. */
    column(columnId: string): Column | undefined
    publish(): void
    /** Where a column opened from `fromId` attaches, and the state whose files it came from. */
    attachment(fromId: string): { owner: Column; sourceId: string } | undefined
    /** The column states these columns show their files with, each kept as a Workspace Column's is. */
    hosts: {
        create(root: Column, worktreePath?: string): Column
        dispose(host: Column): void
        alive(host: Column): boolean
        /** A host as its snapshot shows it. */
        view(host: Column): ColumnInspection
        /** Reads one of a host's lists. */
        read(host: Column, group: string, source: DiffSource): Promise<void>
        /** Closes a list's diffs, and with `forget` drops the list. */
        closeList(host: Column, group: string, forget?: boolean): void
        /** Forgets the files and lines chosen in a host. */
        clearChoices(host: Column): void
        /** Shows or hides a file's diff under its row. */
        toggleDiff(host: Column, group: string, path: string): void
    }
    /** The auxiliary columns, which hold these columns beside the ones they were opened from. */
    auxiliary: {
        /** Opens a column beside `sourceId`, or gives the one already open there with the same `identity`. */
        open(
            repositoryId: string,
            sourceId: string,
            identity: string,
            create: () => { value: HostedColumnState<Column>; dispose(): void },
            width?: number,
        ): { id: string; value: HostedColumnState<Column> | { kind: "diff" } }
        /** The active repository's File History or Commit Diff column with this auxiliary column ID. */
        hosted(id: string): HostedColumnState<Column> | undefined
        /** Closes the columns opened from this one. */
        closeOpenedFrom(id: string): void
        /** Gives an auxiliary column focus once it shows. */
        focus(id: string): void
    }
}

/**
 * File History columns and the Commit Diff columns opened from them: each shows its files with a host, a column
 * state of its own, and reads its history through the file histories.
 */
export function createHistoryColumns<Column extends HostColumn<Column>>(
    { api, activeId, graph: graphFor, column: columnState, publish, attachment, hosts, auxiliary }: Options<Column>,
) {
    let historyHosts = new Map<FileHistoryState, Column>()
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
                if (!group.startsWith("working") && !history.page?.entries.some(entry => entry.objectId == group))
                    hosts.closeList(host, group, true)
            }
            hosts.clearChoices(host)
        },
    })

    // A history's commits can move onto its Workspace Column's branch while that branch and the primary branch stay put.
    function compositionTips(root?: Column) {
        let graph = root && graphFor(root.repositoryId)
        let primary = graph?.branches.find(branch => branch.primary)
        let branch = graph?.branches.find(candidate => candidate.id == root?.branchId)
        return branch && !branch.remoteOnly && primary ? { tip: branch.tip, primaryTip: primary.tip } : undefined
    }

    // An auxiliary column's state shows its files with the Workspace Column's scopes, its diffs unified to start.
    function createHost(root: Column, worktreePath?: string) {
        let host = hosts.create(root, worktreePath)
        host.layout = "unified"
        host.compositionKey = JSON.stringify(compositionTips(root))
        return host
    }

    function historyColumn(id: string) {
        let value = auxiliary.hosted(id)
        return value?.kind == "history" ? value : undefined
    }

    function commitColumn(id: string) {
        let value = auxiliary.hosted(id)
        return value?.kind == "commit" ? value : undefined
    }

    let commands: HistoryColumns = {
        openHistory(fromId, source, path) {
            let attached = attachment(fromId)
            if (!attached)
                return
            let root = attached.owner.root ?? attached.owner
            let node = auxiliary.open(root.repositoryId, attached.sourceId, JSON.stringify(["history", source, path]), () => {
                let history = histories.history(root.repositoryId, source, path)
                let host = createHost(root, source.kind == "worktree" ? source.worktreePath : undefined)
                historyHosts.set(history, host)
                queueMicrotask(() => void histories.read(history))
                return {
                    value: { kind: "history", history, host },
                    dispose() {
                        histories.dispose(history)
                        historyHosts.delete(history)
                        hosts.dispose(host)
                    },
                }
            })
            if (node.value.kind == "history")
                node.value.host.auxiliaryId = node.id
            auxiliary.focus(node.id)
            publish()
        },

        toggleHistoryEntry(id, objectId) {
            let column = historyColumn(id)
            if (!column)
                return
            let { history, host } = column
            let group = objectId ?? "working"
            if (history.expanded.delete(group)) {
                hosts.closeList(host, group)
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
            void hosts.read(host, group, source).then(() => {
                let file = entry && host.files[group]?.inventory?.files.find(candidate => candidate.path == entry.path)
                if (file && hosts.alive(host) && history.expanded.has(group) && !host.diffs[diffKey(group, file.path)])
                    hosts.toggleDiff(host, group, file.path)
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
            let column = historyColumn(id)
            let entry = column?.history.page?.entries.find(candidate => candidate.objectId == objectId)
            if (!column || !entry)
                return
            let root = column.host.root!
            let node = auxiliary.open(root.repositoryId, id, JSON.stringify(["commit", entry.objectId, entry.followedParent]), () => {
                let commit = histories.commit(root.repositoryId, entry)
                let host = createHost(root)
                void hosts.read(host, entry.objectId, { kind: "commit", objectId: entry.objectId, parentId: entry.followedParent })
                return {
                    value: { kind: "commit", commit, host },
                    dispose() {
                        histories.dispose(commit)
                        hosts.dispose(host)
                    },
                }
            }, defaultColumnWidth)
            if (node.value.kind == "commit")
                node.value.host.auxiliaryId = node.id
            auxiliary.focus(node.id)
            publish()
        },

        chooseCommitParent(id, parentId) {
            let found = commitColumn(id)
            if (!found)
                return
            let { commit, host } = found
            // Columns opened from its related files belong to the old comparison.
            auxiliary.closeOpenedFrom(id)
            histories.cancel(commit)
            commit.parentId = parentId
            commit.related = undefined
            commit.error = undefined
            hosts.closeList(host, commit.entry.objectId)
            hosts.clearChoices(host)
            void hosts.read(host, commit.entry.objectId, { kind: "commit", objectId: commit.entry.objectId, parentId })
        },

        findRelated(id, more = false) {
            let found = commitColumn(id)
            if (found)
                void histories.related(found.commit, more)
        },

        setLayout(columnId, layout) {
            let state = columnState(columnId)
            if (state?.root) {
                state.layout = layout
                publish()
            }
        },

        renamed(oldRef, newRef) {
            let repositoryId = activeId()
            if (repositoryId)
                histories.renamed(repositoryId, oldRef, newRef)
        },
    }

    return {
        commands,

        /** Reads a repository's histories again where what they show may have moved. */
        refresh: (repositoryId: string) => histories.refresh(repositoryId),

        /** The subject of the commit a Commit Diff column's host shows, when `objectId` is that commit. */
        subject(host: Column, objectId: string) {
            let hosted = host.auxiliaryId ? auxiliary.hosted(host.auxiliaryId) : undefined
            return hosted?.kind == "commit" && hosted.commit.entry.objectId == objectId ? hosted.commit.entry.subject : undefined
        },

        /** A File History or Commit Diff column as its snapshot shows it, apart from where its auxiliary column sits. */
        view(value: HostedColumnState<Column>): Omit<FileHistoryView, "id" | "sourceId" | "width"> | Omit<CommitDiffView, "id" | "sourceId" | "width"> {
            let { host } = value
            let composable = value.kind == "history"
                ? value.history.error ? [] : value.history.page?.entries.filter(entry => entry.composable).map(entry => entry.objectId) ?? []
                : value.commit.entry.composable
                ? [value.commit.entry.objectId]
                : []
            let fresh = host.compositionKey == JSON.stringify(compositionTips(host.root))
            let hosted = { hostId: host.id, host: hosts.view(host), layout: host.layout ?? "unified", eligible: ["working", ...fresh ? composable : []] }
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
        },
    }
}
