import type { BranchGraph, BranchGraphBranchNode, BranchHistoryPage } from "@laneway/shared"
import { errorMessage } from "../state/notice"

type Api = Pick<Window["laneway"], "readBranchHistory">

/** A branch's commits in a column's Commit Trail, read a page at a time. */
export interface HistoryState {
    /** The branch tip, bases, and remote tips it was read for; when they move, it is read again. */
    key: string
    loading: boolean
    /** Whether its commits show; the column's own branch always shows them. */
    open: boolean
    page?: BranchHistoryPage
    error?: string
}

interface History extends HistoryState {
    generation: number
}

/** What a column's Commit Trail keeps, which only the trails change. */
export interface TrailState {
    /** Histories by branch ID: the column's branch, and the bases below it that have been unfolded. */
    history: Record<string, History>
    /** The base chosen for a branch whose base is ambiguous, by branch ID. */
    bases: Record<string, string>
    /** The Commit Trail shows only commits with conflicts to resolve. */
    conflictsOnly?: boolean
    /** A conflicted commit to open once its history shows it. */
    openConflict?: string
}

/** A column as its Commit Trail needs it. */
export interface TrailColumn extends TrailState {
    id: string
    /** A branch column's branch. */
    branchId?: string
}

/** What a column's Commit Trail is asked for. */
export interface CommitTrails {
    /** Reads a branch's history in the column again, or its next page. */
    readHistory(columnId: string, branchId: string, more?: boolean): void
    /** Shows or hides a base branch's history below the column's branch. */
    toggleHistory(columnId: string, branchId: string): void
    /** Continues an ambiguous branch's history into one of its candidate bases, or none. */
    chooseBase(columnId: string, branchId: string, baseId?: string): void
    /** Shows only the commits with conflicts in a column's Commit Trail, reading its unresolved branches' whole histories. */
    setConflictsOnly(columnId: string, conflictsOnly: boolean): void
    /** Opens the conflicted commit `conflictId` in the column whose stack holds it, showing only conflicted commits. */
    resolveConflict(conflictId: string): void
}

interface Options<Column extends TrailColumn> {
    api: Api
    /** The repository that shows. */
    activeId(): string | undefined
    /** A repository's Branch Graph, as its columns last had it. */
    graph(repositoryId: string): BranchGraph | undefined
    /** One of the active repository's columns. */
    column(columnId: string): Column | undefined
    /** The active repository's Workspace Columns. */
    columns(): Iterable<Column>
    alive(column: Column): boolean
    publish(): void
    /** Publishes while the column still shows, in the repository that does. */
    publishFor(repositoryId: string, column: Column): void
    /** Unfolds a commit's files in a column, reading them the first time. */
    openCommit(repositoryId: string, column: Column, objectId: string): void
}

/** The branch histories each column's Commit Trail shows, read a page at a time and again when their branches move. */
export function createCommitTrails<Column extends TrailColumn>(
    { api, activeId, graph: graphFor, column: columnState, columns, alive, publish, publishFor, openCommit }: Options<Column>,
) {
    async function readHistory(repositoryId: string, state: Column, branch: BranchGraphBranchNode, more = false) {
        let graph = graphFor(repositoryId)
        if (!graph)
            return
        let key = historyKey(graph, branch)
        let current = state.history[branch.id]
        if (!current || current.key != key)
            current = { key, loading: false, open: true, generation: current?.generation ?? 0 }
        if (current.loading)
            return
        let generation = current.generation + 1
        state.history[branch.id] = { ...current, open: true, loading: true, error: undefined, generation }
        publishFor(repositoryId, state)

        let update: Partial<History>
        try {
            let result = await api.readBranchHistory(repositoryId, {
                requestId: `inspection:${state.id}:history:${branch.id}`,
                branchRef: branch.preferredRef,
                tip: branch.tip,
                baseTips: baseTips(branch),
                remoteTips: graph.remoteTips,
                limit: 50,
                ...(more ? { offset: current.page?.nextOffset } : {}),
            })
            if (state.history[branch.id]?.generation != generation)
                return
            if (!result.ok)
                throw new Error(result.error.message)
            let earlier = more ? current.page?.commits ?? [] : []
            update = { page: { ...result.page, commits: [...earlier, ...result.page.commits] } }
        } catch (error) {
            if (state.history[branch.id]?.generation != generation)
                return
            update = { error: errorMessage(error) }
        }
        state.history[branch.id] = { ...state.history[branch.id]!, ...update, loading: false }
        openConflictCommit(repositoryId, state)
        publishFor(repositoryId, state)
        // Showing only conflicted commits reads the whole history, so none is missed.
        if (state.conflictsOnly && !update.error && update.page?.nextOffset != undefined && alive(state))
            void readHistory(repositoryId, state, branch, true)
    }

    // Each unresolved branch in the column's stack shows, read to its end.
    function readConflictHistories(repositoryId: string, state: Column) {
        let graph = graphFor(repositoryId)
        let branch = graph?.branches.find(candidate => candidate.id == state.branchId)
        if (!graph || !branch)
            return
        for (let item of branchStack(graph, branch, state.bases)) {
            if (!item.unresolved)
                continue
            let current = state.history[item.id]
            if (!current || current.key != historyKey(graph, item) || !current.page)
                void readHistory(repositoryId, state, item)
            else {
                state.history[item.id] = { ...current, open: true }
                if (current.page.nextOffset != undefined)
                    void readHistory(repositoryId, state, item, true)
            }
        }
    }

    function openConflictCommit(repositoryId: string, state: Column) {
        let conflictId = state.openConflict
        let commit = conflictId
            && Object.values(state.history).flatMap(history => history.page?.commits ?? []).find(candidate => candidate.conflictId == conflictId)
        if (!commit)
            return
        state.openConflict = undefined
        openCommit(repositoryId, state, commit.objectId)
    }

    function branchFor(branchId: string) {
        let repositoryId = activeId()
        return repositoryId ? graphFor(repositoryId)?.branches.find(branch => branch.id == branchId) : undefined
    }

    let commands: CommitTrails = {
        readHistory(columnId, branchId, more = false) {
            let state = columnState(columnId)
            let branch = branchFor(branchId)
            let repositoryId = activeId()
            if (state && branch && repositoryId)
                void readHistory(repositoryId, state, branch, more)
        },

        toggleHistory(columnId, branchId) {
            let state = columnState(columnId)
            let branch = branchFor(branchId)
            let repositoryId = activeId()
            let graph = repositoryId ? graphFor(repositoryId) : undefined
            if (!state || !branch || !graph || !repositoryId)
                return
            let current = state.history[branchId]
            if (!current || current.key != historyKey(graph, branch))
                return void readHistory(repositoryId, state, branch)
            if (!current.open && !current.page)
                return void readHistory(repositoryId, state, branch)
            state.history[branchId] = { ...current, open: !current.open }
            publish()
        },

        chooseBase(columnId, branchId, baseId) {
            let state = columnState(columnId)
            if (!state)
                return
            if (baseId)
                state.bases[branchId] = baseId
            else
                delete state.bases[branchId]
            publish()
        },

        setConflictsOnly(columnId, conflictsOnly) {
            let state = columnState(columnId)
            let repositoryId = activeId()
            if (!state || !repositoryId)
                return
            state.conflictsOnly = conflictsOnly
            if (conflictsOnly)
                readConflictHistories(repositoryId, state)
            publish()
        },

        resolveConflict(conflictId) {
            let repositoryId = activeId()
            let graph = repositoryId ? graphFor(repositoryId) : undefined
            for (let state of repositoryId ? columns() : []) {
                let branch = graph?.branches.find(candidate => candidate.id == state.branchId)
                if (!graph || !branch || !branchStack(graph, branch, state.bases).some(item => item.unresolved?.subjects.includes(conflictId)))
                    continue
                state.openConflict = conflictId
                state.conflictsOnly = true
                readConflictHistories(repositoryId!, state)
                openConflictCommit(repositoryId!, state)
                return publish()
            }
        },
    }

    return {
        commands,

        /** A new column's Commit Trail, with nothing read. */
        initial(): TrailState {
            return { history: {}, bases: {} }
        },

        /** A column's Commit Trail as its snapshot shows it. */
        view(state: Column) {
            return { history: { ...state.history }, bases: { ...state.bases }, conflictsOnly: state.conflictsOnly }
        },

        /** Reads a branch's history in a column, or its next page. */
        read: readHistory,

        /** Reads again each history a column shows whose branch, base, or remote tips moved in `graph`; whether any had. */
        moved(repositoryId: string, state: Column, graph: BranchGraph) {
            let changed = false
            for (let [branchId, current] of Object.entries(state.history)) {
                let branch = graph.branches.find(candidate => candidate.id == branchId)
                if (!branch || current.key == historyKey(graph, branch))
                    continue
                state.history[branchId] = { key: historyKey(graph, branch), loading: false, open: current.open, generation: current.generation + 1 }
                changed = true
                if (current.open)
                    void readHistory(repositoryId, state, branch)
            }
            return changed
        },

        /** The subject of a commit one of the column's histories shows. */
        subject(state: Column, objectId: string) {
            for (let history of Object.values(state.history)) {
                let commit = history.page?.commits.find(candidate => candidate.objectId == objectId)
                if (commit)
                    return commit.subject
            }
            return undefined
        },
    }
}

/**
 * The branches a column's Commit Trail shows: its own, then each base below it while the base is known
 * or has been chosen from the candidates.
 */
export function branchStack(graph: BranchGraph, branch: BranchGraphBranchNode, bases: Record<string, string>) {
    let stack: BranchGraphBranchNode[] = []
    let next: BranchGraphBranchNode | undefined = branch
    while (next && !stack.includes(next)) {
        let current: BranchGraphBranchNode = next
        stack.push(current)
        let chosen = bases[current.id]
        let baseId = current.base.status == "known"
            ? current.base.branchId
            : current.base.candidates.some(candidate => candidate.branchId == chosen)
            ? chosen
            : undefined
        next = graph.branches.find(candidate => candidate.id == baseId)
    }
    return stack
}

function baseTips(branch: BranchGraphBranchNode) {
    return branch.base.status == "known" ? [branch.base.tip] : branch.base.candidates.map(candidate => candidate.tip)
}

// Any remote branch can publish this branch's commits, so moving any of them reads its history again.
function historyKey(graph: BranchGraph, branch: BranchGraphBranchNode) {
    return JSON.stringify([branch.tip, baseTips(branch), graph.remoteTips, branch.unresolved])
}
