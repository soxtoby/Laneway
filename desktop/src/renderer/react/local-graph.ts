import type { BranchGraph, BranchGraphBaseCandidate, LocalResult } from "@laneway/shared"
import { type Feedback, tagGraph } from "./history-feedback"

export type GraphChange = Exclude<Feedback, { action: "stage" }> | NonNullable<LocalResult["committed"]>

/** Only advance an unambiguous local ref. A complete graph read follows to resolve bases and remote relationships. */
export function advanceGraph(graph: BranchGraph, change: GraphChange): BranchGraph | undefined {
    if (change.action == "tag")
        return tagGraph(graph, change)

    let name = change.action == "branch-rename" ? change.name : change.branch
    let ref = `refs/heads/${name}`
    let branch = graph.branches.find(item => item.preferredRef == ref)
    if (!branch || branch.localRefs.length != 1 || branch.remoteOnly || branch.unresolved)
        return

    if (change.action == "branch-rename") {
        let newRef = `refs/heads/${change.newName}`, id = `branch:${newRef}`
        if (graph.branches.some(item => item.id == id))
            return
        let rename = (value: string) => value == ref ? newRef : value
        function base<T extends BranchGraphBaseCandidate>(candidate: T) {
            return candidate.ref == ref ? { ...candidate, branchId: id, name: changeName, ref: newRef } : candidate
        }
        let changeName = change.newName
        return {
            ...graph,
            primaryBranch: graph.primaryBranch.ref == ref ? { ...graph.primaryBranch, ref: newRef } : graph.primaryBranch,
            history: graph.history.map(point => point.lineId == branch.id ? { ...point, lineId: id } : point),
            tags: graph.tags.map(tag => tag.parentBranchId == branch.id ? { ...tag, parentBranchId: id } : tag),
            branches: graph.branches.map(item =>
                item == branch
                    ? {
                        ...branch,
                        id,
                        name: changeName,
                        preferredRef: newRef,
                        aliases: branch.aliases.map(alias => alias == name ? changeName : alias),
                        refs: branch.refs.map(rename),
                        localRefs: [newRef],
                        checkedOut: branch.checkedOut.map(worktree => ({ ...worktree, branchRef: newRef })),
                    }
                    : { ...item, base: item.base.status == "known" ? base(item.base) : { ...item.base, candidates: item.base.candidates.map(base) } }
            ),
        }
    }

    if (branch.tip != change.previous || branch.tags.length || graph.branches.some(item => item != branch && item.tip == change.previous))
        return
    let { objectId, subject, authoredAt } = change
    return {
        ...graph,
        history: [{ objectId, lineId: branch.id, parentIds: [branch.tip] }, ...graph.history],
        branches: graph.branches.map(item =>
            item != branch ? item : {
                ...branch,
                tip: objectId,
                published: false,
                merged: false,
                ahead: branch.upstreamTip ? branch.ahead + 1 : branch.ahead,
                lastUniqueCommit: { objectId, subject, authoredAt },
                checkedOut: branch.checkedOut.map(worktree => ({ ...worktree, head: objectId })),
            }
        ),
    }
}
