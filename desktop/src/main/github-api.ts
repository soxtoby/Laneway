import type { CommitAuthors, ProviderAccount, ProviderError, ProviderRepository, ProviderUser, PullRequestComment, PullRequestDetails, PullRequestDiscussion, PullRequestListRequest, PullRequestPage, PullRequestPost, PullRequestSummary } from "@laneway/shared"

// GitHub's GraphQL API. Only postPullRequest sends mutations.

export type GitHubFetch = (url: string, init: RequestInit) => Promise<Response>

/** Runs one GraphQL query as the signed-in user. */
export type GitHubQuery = <T>(query: string, variables: Record<string, unknown>) => Promise<T>

export class GitHubError extends Error {
    constructor(readonly code: ProviderError["code"], message: string) {
        super(message)
    }
}

let timeout = 30_000

export async function graphql<T>(fetch: GitHubFetch, api: string, token: string, query: string, variables: Record<string, unknown>, signal?: AbortSignal) {
    let response: Response
    try {
        response = await fetch(`${api}/graphql`, {
            method: "POST",
            redirect: "error",
            headers: { accept: "application/json", authorization: `Bearer ${token}`, "content-type": "application/json", "user-agent": "Laneway" },
            body: JSON.stringify({ query, variables }),
            signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
        })
    } catch (error) {
        throw new GitHubError("failed", (error as Error).name == "TimeoutError" ? "GitHub took too long to answer." : "Couldn't reach GitHub.")
    }
    if (response.status == 401)
        throw new GitHubError("signed-out", "GitHub no longer accepts this sign-in. Sign in again in Settings.")
    if (response.status == 403 || response.status == 429) {
        if (response.headers.get("x-ratelimit-remaining") == "0" || response.headers.has("retry-after"))
            throw new GitHubError("rate-limited", rateLimited(response))
    }
    let answer = await response.json().catch(() => undefined) as
        | { data?: T | null; errors?: { type?: string; message?: string }[]; message?: string }
        | undefined
    if (!response.ok)
        throw new GitHubError("failed", answer?.message ? `GitHub answered: ${answer.message}` : `GitHub answered ${response.status}.`)
    let failure = answer?.errors?.[0]
    if (failure?.type == "RATE_LIMITED")
        throw new GitHubError("rate-limited", rateLimited(response))
    // Search answers what it can read beside an error for what it can't, such as an organization that wants its own sign-in.
    if (answer?.data == undefined || failure && (query.startsWith("mutation") || Object.values(answer.data as object).every(value => value == null)))
        throw new GitHubError(failure?.type == "NOT_FOUND" ? "not-found" : "failed", failure?.message ?? "GitHub gave no answer.")
    return answer.data
}

function rateLimited(response: Response) {
    let reset = Number(response.headers.get("x-ratelimit-reset"))
    let at = reset ? ` until ${new Date(reset * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : " for now"
    return `GitHub won't answer more requests${at}.`
}

export async function readViewer(query: GitHubQuery): Promise<ProviderAccount> {
    let { viewer } = await query<{ viewer: { login: string; name?: string | null; avatarUrl?: string | null } }>(
        `query { viewer { login name ${avatar} } }`,
        {},
    )
    return { login: viewer.login, ...viewer.name ? { name: viewer.name } : {}, ...viewer.avatarUrl ? { avatarUrl: viewer.avatarUrl } : {} }
}

interface Author {
    login: string
    avatarUrl?: string | null
}

// Pictures show as badges a few lines tall, so GitHub is asked for them small: enough for a dense display.
let avatar = "avatarUrl(size: 64)"

interface PullRequestNode {
    number: number
    title: string
    url: string
    state: "OPEN" | "CLOSED" | "MERGED"
    isDraft: boolean
    createdAt: string
    updatedAt: string
    headRefName: string
    headRefOid: string
    baseRefName: string
    baseRefOid: string
    isCrossRepository: boolean
    reviewDecision?: "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED" | null
    author?: Author | null
    repository: { nameWithOwner: string }
    totalCommentsCount?: number | null
}

interface CommentNode {
    id: string
    body: string
    createdAt: string
    url: string
    author?: Author | null
    /** The number other comments name it by; asked for where a comment can be answered. */
    fullDatabaseId?: string | null
}

let summary = `fragment summary on PullRequest {
    number title url state isDraft createdAt updatedAt headRefName headRefOid baseRefName baseRefOid isCrossRepository reviewDecision
    author { login ${avatar} }
    repository { nameWithOwner }
    totalCommentsCount
}`

let pageSize = 50

/** A page of a repository's pull requests, most recently updated first, that match the panel's filters and search. */
export async function listPullRequests(query: GitHubQuery, repository: ProviderRepository, request: PullRequestListRequest): Promise<PullRequestPage> {
    let { search } = await query<
        { search: { issueCount: number; pageInfo: { hasNextPage: boolean; endCursor?: string | null }; nodes: (PullRequestNode | null)[] } }
    >(
        `${summary}
        query($search: String!, $first: Int!, $after: String) {
            search(query: $search, type: ISSUE, first: $first, after: $after) {
                issueCount
                pageInfo { hasNextPage endCursor }
                nodes { ... on PullRequest { ...summary } }
            }
        }`,
        { search: pullRequestSearch(repository, request), first: pageSize, after: request.after ?? null },
    )
    // What its user typed can name another repository, whose pull requests have no place here.
    let own = `${repository.owner}/${repository.name}`.toLowerCase()
    let pullRequests = search.nodes.filter(node => node?.number != undefined && node.repository.nameWithOwner.toLowerCase() == own).map(node =>
        summarize(node!)
    )
    return { pullRequests, total: search.issueCount, ...search.pageInfo.hasNextPage && search.pageInfo.endCursor ? { next: search.pageInfo.endCursor } : {} }
}

/** GitHub's search for a repository's pull requests; what its user typed is searched for, and may be GitHub's own qualifiers. */
export function pullRequestSearch(repository: ProviderRepository, { author, state, query }: Pick<PullRequestListRequest, "author" | "state" | "query">) {
    let states = { open: ["is:open"], merged: ["is:merged"], closed: ["is:closed", "is:unmerged"], all: [] }
    let authors = { mine: ["author:@me"], others: ["-author:@me"], everyone: [] }
    let typed = query.trim().replace(/^#(?=\d+$)/, "")
    return [`repo:${repository.owner}/${repository.name}`, "is:pr", ...states[state], ...authors[author], "sort:updated-desc", ...typed ? [typed] : []].join(
        " ",
    )
}

/** One pull request with its description and conversation. */
export async function readPullRequest(query: GitHubQuery, repository: ProviderRepository, number: number): Promise<PullRequestDetails> {
    type Connection<T> = { pageInfo: { hasNextPage: boolean }; nodes: (T | null)[] }
    type Review = CommentNode & { state: "PENDING" | "COMMENTED" | "APPROVED" | "CHANGES_REQUESTED" | "DISMISSED"; submittedAt?: string | null }
    type Thread = {
        id: string
        isResolved: boolean
        isOutdated: boolean
        path: string
        line?: number | null
        originalLine?: number | null
        diffSide: "LEFT" | "RIGHT"
        comments: Connection<CommentNode & { pullRequestReview?: { id: string } | null }>
    }
    type Details = PullRequestNode & {
        id: string
        body: string
        comments: Connection<CommentNode>
        reviews: Connection<Review>
        reviewThreads: Connection<Thread>
    }
    let answer = await query<{ repository?: { pullRequest?: Details | null } | null }>(
        `${summary}
        fragment comment on Comment { id body createdAt author { login ${avatar} } }
        query($owner: String!, $name: String!, $number: Int!) {
            repository(owner: $owner, name: $name) {
                pullRequest(number: $number) {
                    ...summary
                    id body
                    comments(first: 100) { pageInfo { hasNextPage } nodes { ...comment url fullDatabaseId } }
                    reviews(first: 100) { pageInfo { hasNextPage } nodes { ...comment url fullDatabaseId state submittedAt } }
                    reviewThreads(first: 100) {
                        pageInfo { hasNextPage }
                        nodes {
                            id isResolved isOutdated path line originalLine diffSide
                            comments(first: 50) { pageInfo { hasNextPage } nodes { ...comment url pullRequestReview { id } } }
                        }
                    }
                }
            }
        }`,
        { owner: repository.owner, name: repository.name, number },
    )
    let found = answer.repository?.pullRequest
    if (!found)
        throw new GitHubError("not-found", `Pull request #${number} isn't in ${repository.owner}/${repository.name}.`)

    let present = <T>(nodes: (T | null)[]) => nodes.filter(node => node != null)
    let reviews = { APPROVED: "approved", CHANGES_REQUESTED: "changes-requested", COMMENTED: "commented", DISMISSED: "dismissed" } as const
    let entries: { at: string; entry: PullRequestDiscussion }[] = [
        ...connectReplies([
            ...present(found.comments.nodes).map(comment),
            // A review without a summary only holds its comments on the diff, which their threads show. One not yet sent is its author's alone.
            ...present(found.reviews.nodes).filter(node => node.state != "PENDING" && (node.body.trim() || node.state != "COMMENTED")).map(node => ({
                ...comment(node),
                createdAt: node.submittedAt ?? node.createdAt,
                review: reviews[node.state as keyof typeof reviews],
            })),
        ]),
        ...present(found.reviewThreads.nodes).flatMap(node => {
            let reviewId = node.comments.nodes[0]?.pullRequestReview?.id
            let comments = present(node.comments.nodes).map(comment)
            let line = node.line ?? node.originalLine
            // A line the diff has moved on from is in an older commit's file, so it names no place in this diff.
            let side = node.line ? { side: node.diffSide == "LEFT" ? "old" as const : "new" as const } : {}
            let thread = {
                id: node.id,
                reviewId,
                path: node.path,
                ...line ? { line } : {},
                ...side,
                resolved: node.isResolved,
                outdated: node.isOutdated,
                comments,
            }
            return comments.length ? [{ at: comments[0]!.createdAt, entry: { kind: "thread" as const, thread } }] : []
        }),
    ]
    return {
        ...summarize(found),
        id: found.id,
        body: found.body,
        discussion: entries.sort((a, b) => a.at.localeCompare(b.at)).map(item => item.entry),
        discussionTruncated: found.comments.pageInfo.hasNextPage || found.reviews.pageInfo.hasNextPage || found.reviewThreads.pageInfo.hasNextPage
            || present(found.reviewThreads.nodes).some(thread => thread.comments.pageInfo.hasNextPage),
    }
}

/** Resolve the selected remote again before posting. Never follow a thread ID into a different pull request. */
export async function postPullRequest(query: GitHubQuery, repository: ProviderRepository, { id, number, post }: PullRequestPost) {
    let reply = post.kind == "reply" ? post.threadId : undefined
    let target = await query<{
        repository?: { pullRequest?: { id: string; headRefOid: string; baseRefOid: string } }
        thread?: { pullRequest?: { id: string } }
    }>(
        `query($owner: String!, $name: String!, $number: Int!${reply ? ", $thread: ID!" : ""}) {
            repository(owner: $owner, name: $name) {
                pullRequest(number: $number) { id headRefOid baseRefOid }
            }
            ${reply ? "thread: node(id: $thread) { ... on PullRequestReviewThread { pullRequest { id } } }" : ""}
        }`,
        { owner: repository.owner, name: repository.name, number, ...reply ? { thread: reply } : {} },
    )
    let found = target.repository?.pullRequest
    if (found?.id != id || reply && target.thread?.pullRequest?.id != id)
        throw new GitHubError("failed", "This conversation is no longer on the selected pull request. Refresh and try again.")

    let sent: string | undefined
    if (post.kind == "review") {
        if (found.headRefOid != post.headObjectId || found.baseRefOid != post.baseObjectId)
            throw new GitHubError("failed", "The pull request changed. Refresh and check the new diff before submitting.")
        let events = { comment: "COMMENT", approve: "APPROVE", "request-changes": "REQUEST_CHANGES" }
        let input = {
            pullRequestId: id,
            commitOID: post.headObjectId,
            event: events[post.event],
            ...post.body.trim() ? { body: post.body } : {},
            threads: post.comments.map(({ path, side, line, body }) => ({ path, side: side == "old" ? "LEFT" : "RIGHT", line, body })),
        }
        let result = await query<{ addPullRequestReview?: { pullRequestReview?: { id: string } } }>(
            `mutation($input: AddPullRequestReviewInput!) { addPullRequestReview(input: $input) { pullRequestReview { id } } }`,
            { input },
        )
        sent = result.addPullRequestReview?.pullRequestReview?.id
    } else if (post.kind == "reply") {
        let result = await query<{ addPullRequestReviewThreadReply?: { comment?: { id: string } } }>(
            `mutation($input: AddPullRequestReviewThreadReplyInput!) { addPullRequestReviewThreadReply(input: $input) { comment { id } } }`,
            { input: { pullRequestReviewThreadId: post.threadId, body: post.body } },
        )
        sent = result.addPullRequestReviewThreadReply?.comment?.id
    } else {
        // GitHub has no reply link for a conversation comment. Linear ends its replies with the numeric ID.
        let body = post.replyTo ? `${post.body}\n\n<!-- linear:replyTo:${post.replyTo} -->` : post.body
        let result = await query<{ addComment?: { commentEdge?: { node?: { id: string } } } }>(
            `mutation($input: AddCommentInput!) { addComment(input: $input) { commentEdge { node { id } } } }`,
            { input: { subjectId: id, body } },
        )
        sent = result.addComment?.commentEdge?.node?.id
    }
    if (!sent)
        throw new GitHubError("failed", "GitHub didn't confirm the post. Check the conversation before trying again.")
}

/**
 * Puts a pull request's comments and reviews in order, each comment that answers another under the one it answers.
 * GitHub keeps no such link between them. Linear's marker names the comment a reply answers. Otherwise a comment
 * that opens by mentioning someone answers what they last said.
 * An answer to an answer joins the same conversation. A review is never an answer.
 */
function connectReplies(said: PullRequestComment[]) {
    type Started = { at: string; entry: { kind: "comment"; comment: PullRequestComment; replies?: PullRequestComment[] } }
    let started: Started[] = []
    let byNumber = new Map<string, Started>()
    let lastBy = new Map<string, Started>()
    for (let comment of said.sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
        let author = comment.author?.login.toLowerCase()
        // A pasted quote can contain its own marker. The one we append comes last, even inside an unclosed code fence.
        let marker = [...comment.body.matchAll(/<!--\s*linear:replyTo:(\d+)\s*-->/g)].at(-1)
        let answered = marker?.[1]
        if (marker && !comment.body.slice(marker.index + marker[0].length).trim())
            comment.body = comment.body.slice(0, marker.index).trimEnd()
        let mentioned = /^@([a-z\d](?:[a-z\d-]*[a-z\d])?)/i.exec(comment.body.trimStart())?.[1]?.toLowerCase()
        let conversation = comment.review
            ? undefined
            : (answered ? byNumber.get(answered) : undefined) ?? (mentioned && mentioned != author ? lastBy.get(mentioned) : undefined)
        if (conversation)
            (conversation.entry.replies ??= []).push(comment)
        else
            started.push(conversation = { at: comment.createdAt, entry: { kind: "comment", comment } })
        if (comment.databaseId)
            byNumber.set(comment.databaseId, conversation)
        if (author)
            lastBy.set(author, conversation)
    }
    return started
}

let branchesPerQuery = 40

/**
 * The pull request of each branch that has one, by the branch's name on GitHub: an open one proposing that branch, or
 * else a merged or closed one the branch still sits at the head of, so a name used again shows no old pull request. A
 * fork's pull request counts only for a branch at its head, as any fork can have a branch of the same name.
 */
export async function branchPullRequests(query: GitHubQuery, repository: ProviderRepository, branches: { name: string; tips: string[] }[]) {
    let found: Record<string, PullRequestSummary> = {}
    for (let start = 0; start < branches.length; start += branchesPerQuery) {
        let chunk = branches.slice(start, start + branchesPerQuery)
        let answer = await query<{ repository?: Record<string, { nodes: (PullRequestNode | null)[] }> | null }>(
            `${summary}
            query($owner: String!, $name: String!, ${chunk.map((_, index) => `$b${index}: String!`).join(", ")}) {
                repository(owner: $owner, name: $name) {
                    ${
                chunk.map((_, index) =>
                    `b${index}: pullRequests(headRefName: $b${index}, first: 5, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { ...summary } }`
                )
                    .join("\n")
            }
                }
            }`,
            { owner: repository.owner, name: repository.name, ...Object.fromEntries(chunk.map((branch, index) => [`b${index}`, branch.name])) },
        )
        chunk.forEach((branch, index) => {
            let candidates = (answer.repository?.[`b${index}`]?.nodes ?? []).filter(node => node != null).map(summarize)
            let atHead = (candidate: PullRequestSummary) => branch.tips.includes(candidate.headObjectId)
            let chosen = candidates.find(candidate => candidate.state == "open" && (!candidate.crossRepository || atHead(candidate)))
                ?? candidates.find(candidate => candidate.state != "open" && atHead(candidate))
            if (chosen)
                found[branch.name] = chosen
        })
    }
    return found
}

let commitsPerQuery = 40

/**
 * Who on GitHub wrote each commit, which GitHub tells from the commit's author email: `null` for a commit whose
 * author it knows no user for, and nothing for a commit the repository doesn't hold there.
 */
export async function commitAuthors(query: GitHubQuery, repository: ProviderRepository, objectIds: string[]) {
    let found: CommitAuthors = {}
    for (let start = 0; start < objectIds.length; start += commitsPerQuery) {
        let chunk = objectIds.slice(start, start + commitsPerQuery)
        let answer = await query<{ repository?: Record<string, { author?: { user?: Author | null } | null } | null> | null }>(
            `query($owner: String!, $name: String!, ${chunk.map((_, index) => `$c${index}: GitObjectID!`).join(", ")}) {
                repository(owner: $owner, name: $name) {
                    ${chunk.map((_, index) => `c${index}: object(oid: $c${index}) { ... on Commit { author { user { login ${avatar} } } } }`).join("\n")}
                }
            }`,
            { owner: repository.owner, name: repository.name, ...Object.fromEntries(chunk.map((objectId, index) => [`c${index}`, objectId])) },
        )
        chunk.forEach((objectId, index) => {
            let commit = answer.repository?.[`c${index}`]
            // An object that isn't a commit answers with nothing in it.
            if (commit && "author" in commit)
                found[objectId] = person(commit.author?.user) ?? null
        })
    }
    return found
}

function summarize(node: PullRequestNode): PullRequestSummary {
    let decisions = { APPROVED: "approved", CHANGES_REQUESTED: "changes-requested", REVIEW_REQUIRED: "review-required" } as const
    let author = person(node.author)
    return {
        number: node.number,
        title: node.title,
        url: node.url,
        state: node.state == "MERGED" ? "merged" : node.state == "CLOSED" ? "closed" : "open",
        draft: node.isDraft,
        ...author ? { author } : {},
        headRef: node.headRefName,
        headObjectId: node.headRefOid,
        crossRepository: node.isCrossRepository,
        baseRef: node.baseRefName,
        baseObjectId: node.baseRefOid,
        createdAt: node.createdAt,
        updatedAt: node.updatedAt,
        comments: node.totalCommentsCount ?? 0,
        ...node.reviewDecision ? { reviewDecision: decisions[node.reviewDecision] } : {},
    }
}

function comment(node: CommentNode): PullRequestComment {
    let author = person(node.author)
    return {
        id: node.id,
        ...node.fullDatabaseId ? { databaseId: node.fullDatabaseId } : {},
        ...author ? { author } : {},
        body: node.body,
        createdAt: node.createdAt,
        url: node.url,
    }
}

function person(author?: Author | null): ProviderUser | undefined {
    return author ? { login: author.login, ...author.avatarUrl ? { avatarUrl: author.avatarUrl } : {} } : undefined
}
