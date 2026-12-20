import type { BranchGraph, ChangedFile, LocalRequest } from "@laneway/shared"
import type { BranchWorkspace, ColumnsSnapshot } from "../columns/branch-workspace"

type Status = Pick<ChangedFile, "staged" | "unstaged" | "untracked">
export type IndexPreview = ReadonlyMap<string, Status>
export type Feedback =
    | { action: "stage"; path: string; files: IndexPreview }
    | Extract<LocalRequest, { action: "branch-rename" }>
    | { action: "tag"; name: string; commit: string; remove: boolean }

interface Hint {
    id: string
    undo: Feedback
    redo: Feedback
}

/** Session-only display hints. Only the Engine decides what to undo and what actually changed. */
export function createHistoryFeedback(columns: BranchWorkspace) {
    let previous: Hint[] = [], next: Hint[] = []
    let owner: string | undefined

    function clear() {
        previous = []
        next = []
        owner = undefined
    }

    function remember(repositoryId: string, id: string | undefined, undo: Feedback, redo: Feedback) {
        if (owner != repositoryId || !id)
            clear()
        if (!id)
            return
        owner = repositoryId
        previous.push({ id, undo, redo })
        if (previous.length > 50)
            previous.shift()
        next = []
    }

    return {
        clear,
        staged(repositoryId: string, id: string | undefined, path: string, files: ChangedFile[], unstage: boolean) {
            let before = new Map<string, Status>(), after = new Map<string, Status>()
            for (let { path, staged, unstaged, untracked } of files) {
                before.set(path, { staged, unstaged, untracked })
                after.set(path, { staged: !unstage, unstaged: unstage, untracked: false })
            }
            remember(repositoryId, id, { action: "stage", path, files: before }, { action: "stage", path, files: after })
        },
        branch(repositoryId: string, id: string | undefined, request: LocalRequest) {
            if (request.action == "branch-rename")
                remember(repositoryId, id, { action: "branch-rename", name: request.newName, newName: request.name }, request)
            else if (request.action == "tag-create") {
                let tag = { action: "tag" as const, name: request.name, commit: request.commit }
                remember(repositoryId, id, { ...tag, remove: true }, { ...tag, remove: false })
            } else {
                clear()
            }
        },
        begin(repositoryId: string, action: "undo" | "redo") {
            let [source, target] = action == "undo" ? [previous, next] : [next, previous]
            let hint = owner == repositoryId ? source.at(-1) : undefined
            if (hint)
                columns.project(repositoryId, hint[action])
            return (id?: string) => {
                if (hint)
                    columns.project(repositoryId, undefined)
                if (!hint || hint.id != id || source.at(-1) != hint)
                    return clear()
                source.pop()
                target.push(hint)
            }
        },
    }
}

/** Project onto the view only. Keep persisted layouts, inspection sources and Git targets authoritative. */
export function projectFeedback(snapshot: ColumnsSnapshot, change: Feedback): ColumnsSnapshot {
    let graph = snapshot.graph
    if (!graph)
        return snapshot
    if (change.action == "stage") {
        return {
            ...snapshot,
            columns: snapshot.columns.map(column => column.worktree?.path == change.path ? { ...column, pendingIndex: change.files } : column),
        }
    }
    if (change.action == "branch-rename") {
        let ref = `refs/heads/${change.name}`
        let rename = (branch: BranchGraph["branches"][number]) => branch.preferredRef == ref ? { ...branch, name: change.newName } : branch
        return {
            ...snapshot,
            graph: { ...graph, branches: graph.branches.map(rename) },
            columns: snapshot.columns.map(column =>
                column.kind == "branch" && column.branch.preferredRef == ref
                    ? { ...column, name: change.newName, branch: rename(column.branch) }
                    : column
            ),
        }
    }
    return { ...snapshot, graph: tagGraph(graph, change) }
}

export function tagGraph(graph: BranchGraph, change: Extract<Feedback, { action: "tag" }>): BranchGraph {
    let { commit, name, remove } = change
    let owner = graph.branches.find(branch => branch.tip == commit)
    let tags = graph.tags.filter(tag => tag.name != name)
    if (!remove && !owner)
        tags.push({ kind: "tag", id: `tag:refs/tags/${name}`, name, objectId: commit, tooltip: `Tag ${name}` })
    let branches = graph.branches.map(branch => {
        if (!branch.tags.includes(name) && branch != owner)
            return branch
        let names = branch.tags.filter(tag => tag != name)
        if (!remove && branch == owner)
            names.push(name)
        return { ...branch, tags: names }
    })
    return { ...graph, branches, tags }
}
