import type { BranchGraphBranchNode, BranchHistoryRequest, BranchHistoryResult } from "@laneway/shared"
import { type StackKey, stackKey, type Tour } from "@laneway/tour/format"

// Where a tour's pull requests stand in the repository it's opened in: the branch that holds each one's head, and
// whether that branch is still there, has moved on, or was rewritten without it.

type HistoryApi = { readBranchHistory(repositoryId: string, request: BranchHistoryRequest): Promise<BranchHistoryResult> }

export interface TourBranch {
    pr: StackKey
    /** The commit the tour shows as the pull request's head. */
    head: string
    branch?: BranchGraphBranchNode
    /**
     * `current`: the branch, or its upstream, is at the tour's head. `moved`: it has `since` commits after it, or more
     * when `more`. `rewritten`: it no longer holds the head. `missing`: no branch here holds it.
     */
    state: "current" | "moved" | "rewritten" | "missing"
    since?: number
    more?: boolean
    /** The head is in no branch here, nor anywhere else in the repository, as when it was rewritten and fetched since. */
    gone?: boolean
}

// Commits counted after a moved head; past this, the count says "or more".
let counted = 100

/** Each of the tour's pull requests, from the one on the base up, with the branch here that holds its head. */
export async function tourBranches(api: HistoryApi, repositoryId: string, branches: BranchGraphBranchNode[], tour: Tour): Promise<TourBranch[]> {
    // Commits reachable from `tip` but from none of `baseTips`, as many as `limit`, read beside the columns' own reads
    // rather than in place of them; none when the repository lacks `tip`. A commit is read as its own ref.
    let after = async (tip: string, baseTips: string[], limit: number, branchRef = tip) => {
        let result = await api.readBranchHistory(repositoryId, { requestId: `tour:${crypto.randomUUID()}`, branchRef, tip, baseTips, limit })
        return result.ok ? { count: result.page.commits.length, more: result.page.nextOffset != undefined } : undefined
    }
    let holds = async (head: string, candidates: BranchGraphBranchNode[]) => (await after(head, candidates.map(branch => branch.tip), 1))?.count == 0
    // A local branch is preferred to a remote one holding the same head.
    let ordered = [...branches].sort((a, b) => Number(b.localRefs.length > 0) - Number(a.localRefs.length > 0))
    let entries: TourBranch[] = []
    for (let pr of tour.stack) {
        let head = pr.head.sha
        let branch = ordered.find(candidate => candidate.tip == head || candidate.upstreamTip == head)
            ?? ordered.find(candidate => names(pr.head.ref, candidate))
        if (!branch && await holds(head, ordered)) {
            // Some branch holds the head; halving the candidates finds one in a few reads.
            let candidates = ordered
            while (candidates.length > 1) {
                let half = candidates.slice(0, Math.ceil(candidates.length / 2))
                candidates = await holds(head, half) ? half : candidates.slice(half.length)
            }
            branch = candidates[0]
        }
        if (!branch)
            entries.push({ pr: stackKey(pr), head, state: "missing" })
        else if (branch.tip == head || branch.upstreamTip == head)
            entries.push({ pr: stackKey(pr), head, branch, state: "current" })
        else {
            let outside = await after(head, [branch.tip], 1)
            if (outside?.count == 0) {
                let since = await after(branch.tip, [head], counted, branch.preferredRef)
                entries.push({ pr: stackKey(pr), head, branch, state: "moved", since: since?.count, more: since?.more })
            } else {
                entries.push({ pr: stackKey(pr), head, branch, state: "rewritten", ...outside ? {} : { gone: true } })
            }
        }
    }
    return entries
}

/**
 * Whether a branch goes by the name a tour gave its head: `pantry`, `refs/heads/pantry`, or a remote's `origin/pantry`
 * all name the branch whose local or remote-tracking ref is `pantry`.
 */
function names(ref: string, branch: BranchGraphBranchNode) {
    let wanted = ref.replace(/^refs\/(heads|remotes)\//, "")
    let own = [branch.name]
    for (let candidate of branch.refs) {
        if (candidate.startsWith("refs/heads/"))
            own.push(candidate.slice("refs/heads/".length))
        else if (candidate.startsWith("refs/remotes/"))
            own.push(candidate.slice("refs/remotes/".length), candidate.slice("refs/remotes/".length).replace(/^[^/]+\//, ""))
    }
    return own.includes(wanted)
}
