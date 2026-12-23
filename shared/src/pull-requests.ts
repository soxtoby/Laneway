import { z } from "zod"

// The Provider Overlay: hosted metadata read from a repository's provider, which is GitHub alone for now. The main
// process holds the sign-in and asks the provider; the renderer only ever sees what's here.

/** Who Laneway is signed in to a provider as. */
export interface ProviderAccount {
    login: string
    name?: string
    avatarUrl?: string
}

/**
 * Whether Laneway is signed in to GitHub. `unavailable` is a build without GitHub's client ID, which can't sign in.
 * A sign-in the system can't encrypt lasts only until Laneway closes, which `kept` says.
 */
export type GitHubState =
    | { status: "unavailable" }
    | { status: "signed-out" }
    | { status: "signed-in"; account: ProviderAccount; kept: boolean }

/** A sign-in under way: the code its user enters on GitHub's page, which grants Laneway its access. */
export type GitHubSignInStart =
    | { ok: true; code: string; page: string; expiresAt: number }
    | { ok: false; message: string }

/** How a sign-in ended, once its code was entered, turned down, expired, or the sign-in was cancelled. */
export type GitHubSignInResult =
    | { ok: true; state: GitHubState }
    | { ok: false; cancelled?: boolean; message: string }

/** A repository's identity on its provider, from the URL of one of its remotes. */
export interface ProviderRepository {
    provider: "github"
    owner: string
    name: string
    /** Its page, such as `https://github.com/owner/name`. */
    url: string
}

export type PullRequestState = "open" | "merged" | "closed"

/** Someone on the provider: a pull request's or comment's author, or the user a commit's author is there. */
export interface ProviderUser {
    login: string
    /** Their picture, at the size a badge shows it. */
    avatarUrl?: string
}

export interface PullRequestSummary {
    number: number
    title: string
    /** Its page on the provider. */
    url: string
    state: PullRequestState
    draft: boolean
    /** Absent once its author's account is gone. */
    author?: ProviderUser
    /** The branch it proposes, as its repository names it. */
    headRef: string
    headObjectId: string
    /** Its branch is in another repository, such as a fork. */
    crossRepository: boolean
    /** The branch it proposes merging into. */
    baseRef: string
    baseObjectId: string
    createdAt: string
    updatedAt: string
    comments: number
    reviewDecision?: "approved" | "changes-requested" | "review-required"
}

/** One thing said on a pull request: a comment, a review's summary, or a comment on a line of its diff. */
export interface PullRequestComment {
    id: string
    /** The numeric ID used by Linear's reply marker. Keep the full digits, even beyond JavaScript's safe integer range. */
    databaseId?: string
    author?: ProviderUser
    /** GitHub Flavored Markdown. */
    body: string
    createdAt: string
    url: string
    /** What a review concluded, on its summary. */
    review?: "approved" | "changes-requested" | "commented" | "dismissed"
}

/** A conversation on one place in the pull request's diff, oldest comment first. */
export interface PullRequestThread {
    id: string
    /** The review that started this thread, even if a later review replied to it. */
    reviewId?: string
    path: string
    /** The line it's on, or was on before the diff moved on from it. */
    line?: number
    /** The side of the diff that line is on, while the diff still holds it: none once the thread is outdated. */
    side?: "old" | "new"
    resolved: boolean
    outdated: boolean
    comments: PullRequestComment[]
}

/**
 * One entry in a pull request's conversation, in the order it was started. A comment's `replies` are the comments
 * that answer it, oldest first.
 */
export type PullRequestDiscussion = { kind: "comment"; comment: PullRequestComment; replies?: PullRequestComment[] } | {
    kind: "thread"
    thread: PullRequestThread
}

export interface PullRequestDetails extends PullRequestSummary {
    /** The provider's stable identity, even if the selected remote is changed. */
    id: string
    /** Its description, as GitHub Flavored Markdown. */
    body: string
    discussion: PullRequestDiscussion[]
    /** GitHub holds more of its conversation than was read. */
    discussionTruncated: boolean
}

export type PullRequestAuthorFilter = "others" | "mine" | "everyone"
export type PullRequestStateFilter = PullRequestState | "all"

export let PullRequestListRequestSchema = z.object({
    remote: z.string().min(1).optional(),
    author: z.enum(["others", "mine", "everyone"]),
    state: z.enum(["open", "merged", "closed", "all"]),
    query: z.string().max(256),
    /** Where the last page ended, to read the next. */
    after: z.string().min(1).optional(),
})
export type PullRequestListRequest = z.infer<typeof PullRequestListRequestSchema>

export interface PullRequestPage {
    pullRequests: PullRequestSummary[]
    /** How many match in all. */
    total: number
    /** Where to read the next page from; absent on the last. */
    next?: string
}

export let BranchPullRequestsRequestSchema = z.object({
    remote: z.string().min(1).optional(),
    /** Each branch's name on the provider, and the commits it could be at there: its own tip and its upstream's. */
    branches: z.array(z.object({ name: z.string().min(1), tips: z.array(z.string().min(1)) })).max(500),
})
export type BranchPullRequestsRequest = z.infer<typeof BranchPullRequestsRequestSchema>

let objectId = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/)

let message = z.string().refine(body => !!body.trim(), "Write a comment.")
let nodeId = z.string().regex(/^[\w+/=-]+$/)
let reviewLine = z.object({
    path: z.string().min(1),
    side: z.enum(["old", "new"]),
    line: z.int().positive(),
    body: message,
})
export type ReviewLine = z.infer<typeof reviewLine>

let decision = z.enum(["comment", "approve", "request-changes"])
export function reviewMessageOptional(event: z.infer<typeof decision>, commentCount: number) {
    return event == "approve" || event == "comment" && commentCount > 0
}

/** One explicit send. A review and all its line comments go together. */
export let PullRequestPostSchema = z.object({
    remote: z.string().min(1),
    number: z.int().positive(),
    id: nodeId,
    login: z.string().min(1),
    post: z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("comment"), body: message, replyTo: z.string().regex(/^\d+$/).optional() }),
        z.object({ kind: z.literal("reply"), body: message, threadId: nodeId }),
        z.object({
            kind: z.literal("review"),
            headObjectId: objectId,
            baseObjectId: objectId,
            event: decision,
            body: z.string(),
            comments: z.array(reviewLine),
        }).refine(
            review => !!review.body.trim() || reviewMessageOptional(review.event, review.comments.length),
            "Write a review message.",
        ),
    ]),
})
export type PullRequestPost = z.infer<typeof PullRequestPostSchema>

export let PullRequestCommitsRequestSchema = z.object({
    remote: z.string().min(1).optional(),
    number: z.number().int().positive(),
    headObjectId: objectId,
    baseObjectId: objectId,
})
export type PullRequestCommitsRequest = z.infer<typeof PullRequestCommitsRequestSchema>

export let CommitAuthorsRequestSchema = z.object({
    remote: z.string().min(1).optional(),
    /** Commits the provider can hold, having been pushed. */
    objectIds: z.array(objectId).max(100),
    /** Commits that were never pushed, which the provider isn't asked about: a pushed commit of each one's author answers for it. */
    unpushed: z.array(objectId).max(100).optional(),
})
export type CommitAuthorsRequest = z.infer<typeof CommitAuthorsRequestSchema>

/**
 * The provider's user behind each commit's author, by commit: `null` where the provider holds the commit but knows no
 * user by its author's email, and nothing for a commit it doesn't hold.
 */
export type CommitAuthors = Record<string, ProviderUser | null>

/** The commits a pull request's diff runs between, here in the repository: from where it left its base to its head. */
export interface PullRequestCommits {
    fromObjectId: string
    toObjectId: string
}

/**
 * Why the provider gave no answer. `signed-out` is no sign-in, or one the provider no longer accepts; `no-repository`
 * is a repository whose remote isn't on the provider.
 */
export interface ProviderError {
    code: "signed-out" | "no-repository" | "not-found" | "rate-limited" | "failed"
    message: string
}

export type ProviderResult<T> = { ok: true; value: T } | { ok: false; error: ProviderError }
