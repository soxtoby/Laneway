import type { CommitDetails } from "./changes"
import { type HistoricalEdit } from "./historical-edit"
import { type AuthorIdentitySettings, type EntryError } from "./workspace"
import { type WorktreeRecovery } from "./worktree-recovery"

export interface BranchGraphWorktree {
    id?: string
    locked?: boolean
    lockReason?: string
    missing?: boolean
    path: string
    name: string
    head: string
    branchRef?: string
    main: boolean
    /** The worktree's Historical Edit, with the subject of the commit it edits; its column stays its original branch's. */
    historicalEdit?: HistoricalEdit & { subject: string }
}

export interface BranchGraphMarker {
    /** The branch the stash belongs to: the one chosen for it, or else the one it was made on; none when it is unassigned. */
    branchName?: string | null
    /** The branch the stash was made on, as its message names it. */
    madeOn?: string
    /** The commit the stash was made on, which its changes are read against. */
    baseId?: string
    id: string
    kind: "stash"
    label: string
    objectId: string
    tooltip: string
}

export interface BranchGraphBaseCandidate {
    branchId: string
    name: string
    ref: string
    tip: string
}

export type BranchGraphBase =
    | { status: "known"; branchId: string; name: string; ref: string; tip: string }
    | { status: "ambiguous"; candidates: BranchGraphBaseCandidate[] }
    | { status: "unknown"; candidates: BranchGraphBaseCandidate[] }

export interface BranchGraphCommitSummary {
    objectId: string
    subject: string
    authoredAt: number
}

/** A commit identifying one of the other authors in a branch's unique history. */
export type BranchContributor = Pick<BranchHistoryCommit, "objectId" | "authorName" | "authorEmail" | "remote">

export interface BranchGraphBranchNode {
    unresolved?: { stackId?: string; subjects: string[]; recovery?: string; temporaryRef?: string }
    kind: "branch"
    id: string
    name: string
    preferredRef: string
    refs: string[]
    aliases: string[]
    localRefs: string[]
    remoteRefs: string[]
    /** By remote-tracking ref. Other authors are known only with a Base and Author Identities. */
    remoteDetails?: Record<string, { tip: string; otherAuthors?: boolean }>
    tip: string
    upstreamRef?: string
    upstreamTip?: string
    ahead: number
    behind: number
    /**
     * Its upstream has commits Pull latest would bring in: the branch is strictly behind it, or a Laneway fetch moved
     * it since the branch last pulled. A branch rewritten since its last pull, such as by restacking it, has nothing
     * incoming from the commits it replaced; its publication is pending instead.
     */
    upstreamIncoming: boolean
    base: BranchGraphBase
    /** Its known Base's tip is outside its history: the Base moved on after it forked, so Restack would move it. */
    behindBase: boolean
    /** How many commits its known Base holds that it isn't built on; none unless it is `behindBase`. */
    baseAhead: number
    involvement: "involved" | "uninvolved" | "unknown"
    contributors?: BranchContributor[]
    checkedOut: BranchGraphWorktree[]
    lastUniqueCommit?: BranchGraphCommitSummary
    markers: BranchGraphMarker[]
    tags: string[]
    primary: boolean
    remoteOnly: boolean
    /** One of this branch's own remote refs reaches its tip; commits published through other branches don't count. */
    published: boolean
    merged: boolean
}

export interface BranchGraphPoint {
    objectId: string
    /** Owning branch, tag, or virtual branch; used to filter its connecting line. */
    lineId: string
    /** Older waypoints in Git parent order, with ordinary commits compressed out. */
    parentIds: string[]
}

export interface BranchGraphTagNode {
    kind: "tag"
    id: string
    name: string
    objectId: string
    parentBranchId?: string
    tooltip: string
}

export interface BranchGraphVirtualBranch {
    details?: CommitDetails
    kind: "virtual"
    id: string
    name: string
    objectId: string
    worktree: BranchGraphWorktree
    tooltip: string
}

export interface BranchGraphPrimaryBranch {
    status: "known" | "unknown"
    remote?: string
    ref?: string
    reason?: string
}

export interface BranchGraph {
    repositoryId: string
    primaryBranch: BranchGraphPrimaryBranch
    availableRemotes: string[]
    selectedRemote?: string
    remotePatterns: string[]
    authorIdentities: AuthorIdentitySettings
    effectiveAuthorEmail?: string
    branches: BranchGraphBranchNode[]
    history: BranchGraphPoint[]
    tags: BranchGraphTagNode[]
    virtualBranches: BranchGraphVirtualBranch[]
    unassignedStashes: BranchGraphMarker[]
    /** Distinct tips of every remote-tracking branch, visible or not. */
    remoteTips: string[]
    limited: Array<"shallow" | "partial" | "sparse">
}

/**
 * The local branch named as the Primary Branch is on its remote. Publish's destinations are same-named, so it is the
 * only local branch whose publish updates the Primary Branch; another sharing its tip, and so its Branch Node, is not.
 */
export function primaryLocalRef({ primaryBranch }: Pick<BranchGraph, "primaryBranch">) {
    return primaryBranch.remote && primaryBranch.ref?.replace(`refs/remotes/${primaryBranch.remote}/`, "refs/heads/")
}

export interface BranchGraphReadOptions {
    authorIdentities: AuthorIdentitySettings
    selectedRemote?: string
    remotePatterns: string[]
    /** Include every branch, not only local, Involved, Primary, pattern-matched, and Base branches. */
    allBranches?: boolean
    refreshRemote?: boolean
}

export interface BranchHistoryRequest {
    requestId?: string
    branchRef: string
    tip: string
    baseTips: string[]
    /** Remote-tracking tips; commits they reach are reported as remote. */
    remoteTips?: string[]
    offset?: number
    limit?: number
}

export interface BranchHistoryCommit {
    parentSubjects?: Record<string, string>
    conflictId?: string
    objectId: string
    parentIds: string[]
    authorName: string
    authorEmail: string
    authoredAt: number
    subject: string
    /** The message after its subject, without trailing blank lines. */
    body?: string
    /** Reachable from one of the request's remote tips. */
    remote?: boolean
}

export interface BranchHistoryPage {
    branchRef: string
    tip: string
    baseTips: string[]
    commits: BranchHistoryCommit[]
    nextOffset?: number
}

export type BranchGraphResult =
    | { ok: true; graph: BranchGraph; worktreeRecoveries?: WorktreeRecovery[] }
    | { ok: false; error: EntryError }

export type BranchHistoryResult =
    | { ok: true; page: BranchHistoryPage }
    | { ok: false; error: EntryError }
