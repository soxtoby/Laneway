import type { BranchGraph, BranchGraphMarker } from "@laneway/shared"

/** A Stash Column's ID, from its stash's object ID: a stash's place in Git's list shifts as others come and go. */
export function stashColumnId(objectId: string) {
    return `stash:${objectId}`
}

/** The stash a column ID names, when it is a Stash Column's. */
export function stashObjectId(columnId: string) {
    return columnId.startsWith("stash:") ? columnId.slice("stash:".length) : undefined
}

/** Every stash in the repository: those on the branches the Branch Graph shows, then the rest. */
export function graphStashes(graph: BranchGraph) {
    let stashes = [...graph.branches.flatMap(branch => branch.markers), ...graph.unassignedStashes]
    return stashes.filter((stash, index) => stashes.findIndex(other => other.objectId == stash.objectId) == index)
}

/** The stash's own message, without Git's "On <branch>:" prefix, which names where it was made rather than where it is. */
export function stashMessage(stash: BranchGraphMarker) {
    return stash.tooltip.replace(/^(?:WIP on|On) [^:]+:\s*/, "") || stash.label
}
