import { type RepositoryGit, workingFilesTree } from "@laneway/git"
import type { Change, Registration } from "./operation-record"

export type Trees = { index: string; files: string }

export async function changedPaths(repo: RepositoryGit, path: string, before: string, after: string) {
    return before == after ? Buffer.alloc(0) : repo.command(path, ["diff-tree", "-r", "--no-renames", "--name-only", "-z", before, after])
}

/** Large lists and names that cannot round-trip through JSON stay represented by their Git trees. */
export function indexPaths(names: Buffer) {
    if (!names.length || names.length > 64 * 1024)
        return
    let text = names.toString()
    if (Buffer.from(text).equals(names))
        return text.split("\0").filter(Boolean)
}

/**
 * Collects what a mutation changes. Refs it reports here are informational; the operation runtime finds ref, HEAD,
 * registration, stash, configuration and metadata changes by comparing snapshots, and only content changes to a
 * worktree's index and files need reporting, as the trees they replaced and the trees they left.
 */
export class ChangeRecorder extends Map<string, string | null> {
    indexPaths?: string[]
    readonly trees: Extract<Change, { type: "tree" | "index" }>[] = []
    /** Registrations removed with their Working Changes retained, by worktree id. */
    readonly removing = new Map<string, Registration>()

    constructor(private readonly repo: RepositoryGit) {
        super()
    }

    /** Records a worktree's index and files moving between known trees; a change that leaves both as they were is dropped. */
    tree(path: string, before: Trees, after: Trees) {
        if (before.index == after.index && before.files == after.files)
            return
        let existing = this.trees.find(change => change.path == path)
        if (existing?.type == "tree")
            existing.after = after
        else
            this.trees.push({ type: "tree", path, before, after })
    }

    /** Staging and committing can move the index. Edits on disk, including a hook's edits, belong to the user. */
    async index<T>(path: string, work: () => Promise<T>): Promise<T> {
        let read = async () => (await this.repo.command(path, ["write-tree"])).toString().trim()
        let before = await read()
        try {
            return await work()
        } finally {
            let after = await read()
            if (before != after)
                this.trees.push({ type: "index", path, before, after })
        }
    }

    /** Runs work that may change a worktree's index or files, recording the trees it found and left. */
    async worktree<T>(path: string, work: () => Promise<T>, reviewed?: Trees): Promise<T> {
        let before = reviewed ?? await worktreeTrees(this.repo, path)
        let after: Trees | undefined
        try {
            return await work()
        } finally {
            // A failed mutation is rolled back from what it left, so its trees are read even then.
            after = await worktreeTrees(this.repo, path).catch(() => undefined)
            if (after)
                this.tree(path, before, after)
        }
    }
}

/** Read alongside write-tree without contending for the index lock. */
export function workingStatus(repo: RepositoryGit, path: string) {
    return repo.command(path, ["--no-optional-locks", "status", "--porcelain=v1", "-z", "--untracked-files=all"])
}

/** Porcelain v1 -z puts the old path of a rename or copy in a separate field without status codes. */
export function statusSummary(status: Buffer) {
    let staged = false, unstaged = false, conflicted = false
    let fields = status.toString().split("\0")
    for (let i = 0; i < fields.length; i++) {
        let field = fields[i]
        if (!field)
            continue
        let xy = field.slice(0, 2)
        staged ||= xy[0] != " " && xy[0] != "?"
        unstaged ||= xy[1] != " "
        conflicted ||= xy.includes("U") || xy == "AA" || xy == "DD"
        if (/[RC]/.test(xy))
            i++
    }
    return { staged, unstaged, conflicted }
}

/** With only staged changes the index already represents every working file. */
export async function worktreeTrees(repo: RepositoryGit, path: string): Promise<Trees> {
    let [tree, status] = await Promise.all([repo.command(path, ["write-tree"]), workingStatus(repo, path)])
    let index = tree.toString().trim()
    return { index, files: statusSummary(status).unstaged ? await workingFilesTree(repo, path) : index }
}
