import type { PullRequestComment, PullRequestDetails, PullRequestThread } from "@laneway/shared"
import { type KeyboardEvent, useSyncExternalStore } from "react"
import { Button as AriaButton } from "react-aria-components"
import type { DiffNote } from "../diffs/diff-panel"
import { MarkdownDocument, type MarkdownDocumentReader } from "../diffs/markdown-diff"
import type { DiffColumnNotes } from "../inspection/diff-column"
import type { Inspection } from "../inspection/inspection"
import { Avatar, loginInitial } from "../ui/avatar"
import { CommitAge } from "../ui/commit-age"
import { ChevronDownIcon } from "../ui/icons"
import { ChevronRight } from "../ui/kit/icons"
import type { OpenPullRequest, PullRequests } from "./pull-requests"
import { Author } from "./pull-requests-panel"

let reviews: Record<NonNullable<PullRequestComment["review"]>, string> = {
    approved: "Approved",
    "changes-requested": "Requested changes",
    commented: "Reviewed",
    dismissed: "Review dismissed",
}

/** An open Pull Request Column's pull request, whose review threads its column and its diff column both show. */
export interface ThreadScope {
    pullRequests: PullRequests
    inspection: Inspection
    repositoryId: string
    /** The Pull Request Column's ID. */
    columnId: string
    number: number
}

/**
 * Goes to a review thread: shows it whole, at its line in the diff column where the pull request's diff still holds
 * the line, and otherwise at the top of its file.
 */
export function goToThread({ pullRequests, inspection, columnId, number }: ThreadScope, thread: PullRequestThread) {
    pullRequests.readThread(number, thread.id)
    inspection.openFileDiff(
        columnId,
        "comparison",
        thread.path,
        false,
        thread.line && thread.side ? { line: thread.line, side: thread.side == "old" ? "deletions" : "additions" } : undefined,
    )
}

/**
 * A pull request's review threads as its diff column draws them: each a row under its line, or above its file's lines
 * for one about the file or about a line the diff has moved on from, with keys that step through them.
 */
export function threadNotes(scope: ThreadScope, details: PullRequestDetails): DiffColumnNotes {
    let files: Record<string, DiffNote[]> = {}
    let threads = new Map<string, PullRequestThread>()
    // A thread keeps the line it was on once the diff moves on, which is a line of an older file.
    let line = (thread: PullRequestThread) => thread.side ? thread.line : undefined
    // Those about no line of the diff come first, then the others by line, which is how they read above a file's lines.
    let byLine = details.discussion
        .flatMap(entry => entry.kind == "thread" ? [entry.thread] : [])
        .sort((a, b) => (line(a) ?? 0) - (line(b) ?? 0))
    for (let thread of byLine) {
        threads.set(thread.id, thread)
        ;(files[thread.path] ??= []).push({
            id: thread.id,
            line: line(thread),
            side: thread.side,
            content: placed => <ReviewThread scope={scope} thread={thread} placed={placed} />,
        })
    }
    let step = (shown: string[], direction: 1 | -1) => {
        let current = shown.indexOf(openPullRequest(scope)?.current ?? "")
        let next = current < 0 ? (direction > 0 ? 0 : shown.length - 1) : (current + direction + shown.length) % shown.length
        let thread = threads.get(shown[next] ?? "")
        if (thread)
            goToThread(scope, thread)
    }
    return {
        files,
        keyDown(event: KeyboardEvent, shown) {
            let key = event.key.toLowerCase()
            let typing = event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.matches("input, textarea, select"))
            if (typing || event.ctrlKey || event.metaKey || event.altKey || key != "n" && key != "p")
                return
            event.preventDefault()
            step(shown, key == "n" ? 1 : -1)
        },
    }
}

function openPullRequest({ pullRequests, repositoryId, number }: ThreadScope): OpenPullRequest | undefined {
    return pullRequests.snapshotFor(repositoryId)?.open[number]
}

/**
 * A review thread among a diff's lines. Folded, it is one line: who started it and how their comment starts, so a
 * diff's threads can be skimmed without getting in the way of its code. Pressed, it shows every comment as it was
 * written, until it's pressed again.
 */
function ReviewThread({ scope, thread, placed }: { scope: ThreadScope; thread: PullRequestThread; placed: boolean }) {
    let expanded = useSyncExternalStore(scope.pullRequests.subscribe, () => openPullRequest(scope)?.expanded.includes(thread.id) ?? false)
    let current = useSyncExternalStore(scope.pullRequests.subscribe, () => openPullRequest(scope)?.current == thread.id)
    let first = thread.comments[0]
    if (!first)
        return null
    let author = first.author?.login ?? "Someone"
    let replies = thread.comments.length - 1
    // A line the diff has moved on from is an older file's, which names no line here.
    let line = thread.side ? thread.line : undefined
    return (
        <div className="review-thread" data-resolved={thread.resolved || undefined} data-expanded={expanded || undefined} data-current={current || undefined}>
            <AriaButton
                className="review-thread-summary"
                aria-label={`Comment by ${author}${line ? ` on line ${line}` : ""}`}
                aria-expanded={expanded}
                onPress={() => scope.pullRequests.expandThread(scope.number, thread.id, !expanded)}
            >
                {expanded ? <ChevronDownIcon /> : <ChevronRight />}
                {expanded
                    ? <strong>{thread.comments.length == 1 ? "1 comment" : `${thread.comments.length} comments`}</strong>
                    : (
                        <>
                            {first.author && <Avatar aria-hidden url={first.author.avatarUrl} initials={loginInitial(first.author.login)} />}
                            <strong>{author}</strong>
                            <span className="review-thread-text">{excerpt(first.body)}</span>
                            {replies > 0 && <span className="review-thread-replies">{replies == 1 ? "1 reply" : `${replies} replies`}</span>}
                        </>
                    )}
                {thread.resolved && <span className="pull-request-chip">Resolved</span>}
                {thread.outdated && <span className="pull-request-chip">Outdated</span>}
                {!placed && line != undefined && <span className="review-thread-place">Line {line}</span>}
            </AriaButton>
            {expanded && (
                <div className="review-thread-comments">
                    {thread.comments.map(comment => <Comment key={comment.id} comment={comment} reader={scope.inspection} />)}
                </div>
            )}
        </div>
    )
}

/** A comment's text as one line: without the Markdown marks that would only clutter it. */
export function excerpt(body: string) {
    return body
        .replace(/```[^\n]*/g, " ")
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/<\/?(?:details|summary|br|p|b|i|em|strong|code|kbd|sub|sup|img)\b[^>]*>/gi, " ")
        .replace(/\*\*|~~|`/g, "")
        .replace(/^\s*(?:#{1,6}|>)\s+/gm, "")
        .replace(/\s+/g, " ")
        .trim()
}

/** A comment as it was written: who wrote it and when, what their review concluded, and its text rendered. */
export function Comment({ comment, reader }: { comment: PullRequestComment; reader: MarkdownDocumentReader }) {
    let author = comment.author?.login ?? "Someone"
    return (
        <article className="pull-request-comment-body" aria-label={`Comment by ${author}`}>
            <header className="pull-request-comment-header">
                {comment.author ? <Author user={comment.author} strong /> : <strong>{author}</strong>}
                {comment.review && <span className="pull-request-chip" data-review={comment.review}>{reviews[comment.review]}</span>}
                <CommitAge authoredAt={Date.parse(comment.createdAt) / 1000} verb="Written" />
            </header>
            {comment.body.trim() && <MarkdownDocument source={comment.body} reader={reader} label="Comment text" />}
        </article>
    )
}
