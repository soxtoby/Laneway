import type { BranchGraph, BranchGraphMarker, LocalRequest } from "@laneway/shared"
import { errorMessage, type Notice } from "../state/notice"
import { createStore, type Store } from "../state/store"
import { stashMessage } from "../workspace/stash-columns"

type Api = Window["laneway"]

/** The local branches a stash can move to: every one but its own. */
export function stashDestinations(graph: BranchGraph, stash: BranchGraphMarker) {
    return graph.branches.flatMap(branch => branch.localRefs.map(ref => ref.slice("refs/heads/".length))).filter(name => name != stash.branchName).sort((
        a,
        b,
    ) => a.localeCompare(b))
}

export interface StashesSnapshot {
    busy: boolean
}

/**
 * What a stash can do from anywhere it shows: go into a worktree, to another branch, or away. Each goes at once, and
 * its notice offers Undo.
 */
export interface Stashes extends Store<StashesSnapshot> {
    /** Restores a stash's changes into a worktree, which consumes it unless they conflict there. */
    apply(repositoryId: string, stash: BranchGraphMarker, worktree: { path: string; name: string }): Promise<void>
    drop(repositoryId: string, stash: BranchGraphMarker): Promise<void>
    /** Gives a stash to another local branch, or to none; its changes stay as they are. */
    move(repositoryId: string, stash: BranchGraphMarker, branch: string | null): Promise<void>
}

interface StashesOptions {
    api: Api
    notify(notice: Notice): void
    mutating(busy: boolean): void
    /** Reads the repository again; resolves to whether the stash is still there. */
    completed(repositoryId: string, request: LocalRequest): Promise<boolean>
    offerUndo(repositoryId: string, code: string, message: string): void
}

export function createStashes({ api, notify, mutating, completed, offerUndo }: StashesOptions): Stashes {
    let store = createStore<StashesSnapshot>({ busy: false })

    async function run(repositoryId: string, request: LocalRequest, failure: string, done: (remains: boolean) => string | undefined) {
        if (store.snapshot().busy)
            return
        store.publish({ busy: true })
        mutating(true)
        try {
            let response = await api.localOperation(repositoryId, request)
            if (!response.ok)
                throw new Error(response.error.message)
            if (response.result.status != "performed")
                throw new Error(response.result.message)
            let message = done(await completed(repositoryId, request))
            if (message)
                offerUndo(repositoryId, request.action, message)
        } catch (error) {
            notify({ code: failure, message: errorMessage(error) })
        } finally {
            store.publish({ busy: false })
            mutating(false)
        }
    }

    return {
        subscribe: store.subscribe,
        snapshot: store.snapshot,

        // A stash that conflicts stays, and its changes show as a Working Changes Conflict in the worktree's column.
        apply: (repositoryId, stash, worktree) =>
            run(
                repositoryId,
                { action: "stash-apply", path: worktree.path, objectId: stash.objectId },
                "stash.apply.failed",
                remains => remains ? undefined : `Applied “${stashMessage(stash)}” to ${worktree.name}.`,
            ),

        drop: (repositoryId, stash) =>
            run(repositoryId, { action: "stash-drop", objectId: stash.objectId }, "stash.drop.failed", () => `Dropped stash “${stashMessage(stash)}”.`),

        move: (repositoryId, stash, branch) =>
            run(
                repositoryId,
                { action: "stash-move", objectId: stash.objectId, branch },
                "stash.move.failed",
                () => branch ? `Moved “${stashMessage(stash)}” to ${branch}.` : `“${stashMessage(stash)}” no longer belongs to a branch.`,
            ),
    }
}
