import { type PullRequestComment, type PullRequestDetails, type PullRequestThread, unchangedFile } from "@laneway/shared"
import { type KeyboardEvent, useSyncExternalStore } from "react"
import { Button as AriaButton } from "react-aria-components"
import type { DiffNote } from "../diffs/diff-panel"
import { MarkdownDocument, type MarkdownDocumentReader } from "../diffs/markdown-diff"
import { isTestPath } from "../diffs/test-files"
import type { DiffColumnNotes } from "../inspection/diff-column"
import { diffKey, type Inspection, matchesFilter } from "../inspection/inspection"
import { useSnapshotValue } from "../state/use-snapshot"
import { CommitAge } from "../ui/commit-age"
import { IconButton } from "../ui/controls"
import { ChevronDownIcon, DiffIcon, SendIcon } from "../ui/icons"
import { Button } from "../ui/kit/Button"
import { ChevronRight } from "../ui/kit/icons"
import { TextArea } from "../ui/kit/TextField"
import type { OpenPullRequest, PullRequests } from "./pull-requests"
import { Author } from "./pull-requests-panel"
import { canReply, type Draft, type ReplyTarget, type Review } from "./review"
import { lineLabel, ReviewButton } from "./review-dialog"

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
    let { path, line, side } = thread
    let column = inspection.snapshot().columns[columnId]
    let file = column?.files.comparison?.inventory?.files.find(file => file.path == path)
    if (column?.filter && !matchesFilter(column.filter, file ?? unchangedFile(path)))
        inspection.closeFilter(columnId)
    let place = file && line && side ? { line, side: side == "old" ? "deletions" as const : "additions" as const } : undefined
    inspection.openFileDiff(columnId, "comparison", path, false, file ? place : "unchanged")
    if (place && isTestPath(path))
        inspection.setTestView(columnId, diffKey("comparison", path), "source")
}

/**
 * A pull request's review threads as its diff column draws them: each a row under its line, or above its file's lines
 * for one about the file or about a line the diff has moved on from, with keys that step through them.
 */
export function threadNotes(scope: ThreadScope, details: PullRequestDetails, review: Review, revision?: string): DiffColumnNotes {
    let files: Record<string, DiffNote[]> = Object.create(null)
    let threads = new Map<string, PullRequestThread>()
    // A thread keeps the line it was on once the diff moves on, which is a line of an older file.
    let line = (thread: PullRequestThread) => thread.side ? thread.line : undefined
    // Those about no line of the diff come first, then the others by line, which is how they read above a file's lines.
    let byLine = (revision ? details.discussion : [])
        .flatMap(entry => entry.kind == "thread" ? [entry.thread] : [])
        .sort((a, b) => (line(a) ?? 0) - (line(b) ?? 0))
    for (let thread of byLine) {
        threads.set(thread.id, thread)
        ;(files[thread.path] ??= []).push({
            id: thread.id,
            line: line(thread),
            side: thread.side,
            content: placed => <ReviewThread scope={scope} thread={thread} review={review} placed={placed} />,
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
        actions: <ReviewButton review={review} details={details} revision={revision} />,
        noteAction: details.state == "open" && revision ? target => review.line({ ...target, body: "", revision }) : undefined,
        keyDown(event: KeyboardEvent, shown) {
            let key = event.key.toLowerCase()
            let typing = event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.matches("input, textarea, select"))
            if (typing || event.ctrlKey || event.metaKey || event.altKey || key != "n" && key != "p")
                return
            event.preventDefault()
            step(shown.filter(id => threads.has(id)), key == "n" ? 1 : -1)
        },
    }
}

/** Keep the other files' notes and line actions stable while editing a draft. */
export function withDrafts(notes: DiffColumnNotes, review: Review, revision: string, drafts: Draft[]): DiffColumnNotes {
    let files: Record<string, DiffNote[]> = Object.assign(Object.create(null), notes.files)
    for (let [index, draft] of drafts.entries()) {
        if (draft.revision != revision)
            continue
        let path = draft.path
        if (files[path] == notes.files[path])
            files[path] = [...files[path] ?? []]
        files[path]!.push({
            id: `draft-${index}`,
            line: draft.line,
            side: draft.side,
            content: placed => (
                <div className="review-draft">
                    <strong>Pending{!placed && ` · ${lineLabel(draft)}`}</strong>
                    <Button variant="quiet" onPress={() => review.line(draft)}>Edit</Button>
                    <Button variant="quiet" onPress={() => review.remove(draft)}>Remove</Button>
                    <p>{draft.body}</p>
                </div>
            ),
        })
    }
    return { ...notes, files }
}

function openPullRequest({ pullRequests, repositoryId, number }: ThreadScope): OpenPullRequest | undefined {
    return pullRequests.snapshotFor(repositoryId)?.open[number]
}

/**
 * A review thread among a diff's lines. Folded, it is one line: who started it and how their comment starts, so a
 * diff's threads can be skimmed without getting in the way of its code. Pressed, it shows every comment as it was
 * written, until it's pressed again.
 */
function ReviewThread({ scope, thread, review, placed }: { scope: ThreadScope; thread: PullRequestThread; review: Review; placed: boolean }) {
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
                            <ThreadExcerpt comment={first} />
                            {replies > 0 && <span className="review-thread-replies">{replies == 1 ? "1 reply" : `${replies} replies`}</span>}
                        </>
                    )}
                <ThreadStatus thread={thread} />
                {!placed && line != undefined && <span className="review-thread-place">Line {line}</span>}
            </AriaButton>
            {expanded && (
                <>
                    <div className="review-thread-comments">
                        {thread.comments.map(comment => <Comment key={comment.id} comment={comment} reader={scope.inspection} />)}
                    </div>
                    <ThreadReply thread={thread} review={review} />
                </>
            )}
        </div>
    )
}

export function ThreadExcerpt({ comment, reviewer }: { comment: PullRequestComment; reviewer?: string }) {
    return (
        <>
            {!comment.author ? <strong>Someone</strong> : comment.author.login == reviewer ? <DiffIcon /> : <Author user={comment.author} strong />}
            <span className="pull-request-thread-text">{excerpt(comment.body)}</span>
        </>
    )
}

export function ThreadStatus({ thread }: { thread: PullRequestThread }) {
    return (
        <>
            {thread.resolved && <span className="pull-request-chip">Resolved</span>}
            {thread.outdated && <span className="pull-request-chip">Outdated</span>}
        </>
    )
}

/** One reply field below the whole conversation, including when a diff shows it among its lines. */
export function ThreadReply({ review, thread }: { review: Review; thread: ReplyTarget }) {
    let draft = useSnapshotValue(review, state => state.replies.get(thread.id))
    let author = "comments" in thread ? undefined : thread.author?.login
    let toReview = "review" in thread && thread.review
    let mention = author && author != review.login ? `@${author} ` : ""
    let send = () => void review.sendReply(thread)
    return (
        <div className="review-reply">
            <div className="review-reply-field inset">
                <TextArea
                    aria-label={toReview ? "Reply to review" : author ? `Reply to @${author}` : "Reply to thread"}
                    aria-keyshortcuts="Control+Enter"
                    placeholder={toReview ? "Reply to review…" : "Reply…"}
                    value={draft?.body ?? ""}
                    isReadOnly={draft?.sending}
                    onFocus={event => {
                        if (!mention || draft)
                            return
                        let input = event.currentTarget
                        review.writeReply(thread.id, mention)
                        // The click that focused the empty field places the caret after focus fires.
                        requestAnimationFrame(() => {
                            if (input.value == mention && document.activeElement == input)
                                input.setSelectionRange(mention.length, mention.length)
                        })
                    }}
                    onBlur={() => {
                        if (draft?.body == mention)
                            review.writeReply(thread.id, "")
                    }}
                    onChange={body => review.writeReply(thread.id, body)}
                    onKeyDown={event => {
                        if (event.key == "Enter" && event.ctrlKey && !event.shiftKey && !event.altKey && !event.nativeEvent.isComposing) {
                            event.preventDefault()
                            if (!event.repeat)
                                send()
                        }
                    }}
                />
                <IconButton small label="Send reply (Ctrl+Enter)" isDisabled={!canReply(thread, draft)} onPress={send}>
                    <SendIcon />
                </IconButton>
            </div>
            {draft?.error && <p role="alert">{draft.error}</p>}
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
