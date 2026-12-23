import type { DiffSource, FileListView, PullRequestComment, PullRequestDetails, PullRequestDiscussion, PullRequestThread } from "@laneway/shared"
import { useMemo, useSyncExternalStore } from "react"
import { Button as AriaButton } from "react-aria-components"
import { MarkdownDocument, type MarkdownDocumentReader, pictureSet } from "../diffs/markdown-diff"
import type { DiffColumnNotes } from "../inspection/diff-column"
import { FileList } from "../inspection/file-list"
import type { ColumnInspection, Inspection } from "../inspection/inspection"
import { useRepositorySnapshot } from "../state/use-snapshot"
import { CommitAge } from "../ui/commit-age"
import { Hint } from "../ui/controls"
import { baseName } from "../ui/file-paths"
import { BranchIcon } from "../ui/icons"
import { Button } from "../ui/kit/Button"
import { Disclosure, DisclosureHeader, DisclosurePanel } from "../ui/kit/Disclosure"
import type { ColumnView } from "../workspace/branch-workspace"
import type { OpenPullRequest, PullRequests } from "./pull-requests"
import { Author, PullRequestStateIcon, pullRequestStateName } from "./pull-requests-panel"
import { type Review, reviewRevision } from "./review"
import { ReviewButton } from "./review-dialog"
import { Comment, excerpt, goToThread, ThreadExcerpt, threadNotes, ThreadReply, ThreadStatus, withDrafts } from "./review-threads"

export { ReviewDialogs } from "./review-dialog"

let decisions: Record<NonNullable<PullRequestDetails["reviewDecision"]>, string> = {
    approved: "Approved",
    "changes-requested": "Changes requested",
    "review-required": "Review required",
}

/** A refresh can leave the old list or some old pages visible while the new comparison loads. */
function currentRevision(entry?: OpenPullRequest, column?: ColumnInspection) {
    let revision = entry?.revision
    let matches = (source?: DiffSource) => source?.kind == "comparison" && reviewRevision(source) == revision
    let files = column?.files.comparison
    if (!revision || !column || files?.error || !matches(files?.inventory?.source))
        return
    if (Object.values(column.diffs).every(diff => !diff.page || matches(diff.page.source)))
        return revision
}

/**
 * A Pull Request Column's pull request: what it proposes, its description, its conversation folded away until asked
 * for, and every file it changes, which opens in the diff column as a comparison's does.
 */
export function PullRequestColumnBody({ pullRequests, inspection, repositoryId, column, inspected, view, onSignIn }: {
    pullRequests: PullRequests
    inspection: Inspection
    repositoryId: string
    column: Extract<ColumnView, { kind: "pull-request" }>
    inspected?: ColumnInspection
    view: FileListView
    /** Opens the settings where Laneway signs in to GitHub. */
    onSignIn(): void
}) {
    let snapshot = useRepositorySnapshot(pullRequests, repositoryId)
    let entry = snapshot?.open[column.number]
    let details = entry?.details
    let review = entry?.review
    let revision = currentRevision(entry, inspected)
    let changed = column.comparison ? inspected?.files.comparison?.inventory?.files : undefined
    return (
        <section className="pull-request-column" aria-label={column.description} {...pictureSet}>
            {snapshot?.status == "signed-out" && (
                <div className="pull-request-notice">
                    <p>Sign in to GitHub to read this pull request.</p>
                    <Button variant="accent" onPress={onSignIn}>Sign in to GitHub</Button>
                </div>
            )}
            {snapshot?.status == "elsewhere" && (
                <div className="pull-request-notice">
                    <p>This repository's remote isn't on GitHub, so its pull requests can't be read.</p>
                </div>
            )}
            {entry?.error && (
                <div className="pull-request-notice" role="alert">
                    <p>{entry.error.message}</p>
                    <Button variant="secondary" onPress={() => pullRequests.retry(column.number)}>Retry</Button>
                </div>
            )}
            {!details && (!snapshot || snapshot.status == "reading" || entry?.loading) && (
                <p className="pull-request-progress" role="status">Reading pull request…</p>
            )}
            {details && review && (
                <>
                    <div className="pull-request-summary">
                        <p className="pull-request-summary-title">
                            <PullRequestStateIcon pullRequest={details} />
                            <strong>{details.title}</strong>
                        </p>
                        <p className="pull-request-summary-origin">
                            <span className="pull-request-chip" data-state={details.state == "open" && details.draft ? "draft" : details.state}>
                                {pullRequestStateName(details)}
                            </span>
                            {details.reviewDecision && <span className="pull-request-chip">{decisions[details.reviewDecision]}</span>}
                            {details.author && <Author user={details.author} />}
                            <span>#{details.number}</span>
                            <CommitAge authoredAt={Date.parse(details.updatedAt) / 1000} verb="Updated" />
                        </p>
                        <p className="pull-request-summary-branches">
                            <BranchIcon />
                            <span>{details.headRef}</span>
                            <span className="pull-request-summary-into">into</span>
                            <span>{details.baseRef}</span>
                        </p>
                        <div className="pull-request-actions">
                            <Button variant="secondary" onPress={review.comment}>Comment</Button>
                            <ReviewButton details={details} review={review} revision={revision} />
                        </div>
                    </div>
                    <section className="pull-request-description" aria-label="Description">
                        {details.body.trim()
                            ? <MarkdownDocument source={details.body} reader={inspection} label="Pull request description" />
                            : <p className="pull-request-empty">No description.</p>}
                    </section>
                    <Discussion
                        review={review}
                        details={details}
                        reader={inspection}
                        ready={!!revision}
                        onShow={thread => goToThread({ pullRequests, inspection, repositoryId, columnId: column.id, number: column.number }, thread)}
                    />
                </>
            )}
            {entry?.filesError && (
                <div className="pull-request-notice" role="alert">
                    <p>{entry.filesError}</p>
                    <Button variant="secondary" onPress={() => pullRequests.retry(column.number)}>Retry</Button>
                </div>
            )}
            {column.comparison
                ? (
                    <>
                        {/* A heading like the conversation's, so the conversation folded away doesn't read as the first of the files. */}
                        {changed && changed.length > 0 && (
                            <h3 className="pull-request-files-heading">{changed.length == 1 ? "1 file" : `${changed.length} files`}</h3>
                        )}
                        <FileList
                            columnId={column.id}
                            group="comparison"
                            label={`Files changed in pull request #${column.number}`}
                            files={inspected?.files.comparison}
                            inspected={inspected}
                            inspection={inspection}
                            view={view}
                            comparison={column.comparison}
                            openOnPress
                            empty="No files changed"
                        />
                    </>
                )
                : details && !entry?.filesError && <p className="pull-request-progress" role="status">Fetching its commits…</p>}
        </section>
    )
}

/**
 * What a Pull Request Column's diff column shows of its pull request among its files' lines: its review threads. A
 * column that isn't a pull request's has none.
 */
export function usePullRequestNotes(
    pullRequests: PullRequests,
    inspection: Inspection,
    repositoryId: string,
    column: ColumnView,
    inspected?: ColumnInspection,
): DiffColumnNotes | undefined {
    let number = column.kind == "pull-request" ? column.number : undefined
    let entry = useSyncExternalStore(
        pullRequests.subscribe,
        () => number == undefined ? undefined : pullRequests.snapshotFor(repositoryId)?.open[number],
    )
    let { details, review } = entry ?? {}
    let revision = currentRevision(entry, inspected)
    let drafts = useSyncExternalStore(review?.subscribe ?? idle, () => review?.snapshot().drafts)
    let columnId = column.id
    let notes = useMemo(
        () =>
            details && review && number != undefined
                ? threadNotes({ pullRequests, inspection, repositoryId, columnId, number }, details, review, revision)
                : undefined,
        [pullRequests, inspection, repositoryId, columnId, number, details, review, revision],
    )
    return useMemo(
        () => notes && review && revision && drafts?.length ? withDrafts(notes, review, revision, drafts) : notes,
        [notes, review, revision, drafts],
    )
}

let idle = () => () => {}

interface ThreadPlaces {
    /** Whether the diff column shows the comparison these threads belong to. */
    ready: boolean
    /** Shows a thread's place in the diff column. */
    onShow(thread: PullRequestThread): void
}

interface DiscussionCard {
    id: string
    comment?: PullRequestComment
    replies?: PullRequestComment[]
    threads: PullRequestThread[]
}

/** A thread can predate its review's submission. Keep the card at the summary, or at the first thread if there's no summary. */
function discussionCards(entries: PullRequestDiscussion[]) {
    let cards = new Map<string, DiscussionCard>()
    for (let entry of entries) {
        if (entry.kind == "comment") {
            let id = entry.comment.id
            let threads = cards.get(id)?.threads ?? []
            // Reinsert at the summary's position, keeping any earlier threads with it.
            cards.delete(id)
            cards.set(id, { id, comment: entry.comment, replies: entry.replies, threads })
        } else {
            let { thread } = entry
            let id = thread.reviewId ?? thread.id
            let card = cards.get(id) ?? { id, threads: [] }
            card.threads.push(thread)
            cards.set(id, card)
        }
    }
    return [...cards.values()]
}

/**
 * A pull request's conversation, oldest first, shown when asked for: its comments and reviews as they read, and each
 * comment on its diff as one line that goes to the code it's about.
 */
function Discussion({ details, reader, review, ...places }: { details: PullRequestDetails; reader: MarkdownDocumentReader; review: Review } & ThreadPlaces) {
    let count = details.discussion.reduce(
        (total, entry) => total + (entry.kind == "thread" ? entry.thread.comments.length : 1 + (entry.replies?.length ?? 0)),
        0,
    )
    if (count == 0)
        return <p className="pull-request-empty">No comments.</p>
    return (
        <Disclosure className="react-aria-Disclosure pull-request-comments">
            <DisclosureHeader>{count == 1 ? "1 comment" : `${count} comments`}</DisclosureHeader>
            <DisclosurePanel>
                {details.discussionTruncated && <p className="pull-request-empty">GitHub holds more of this conversation than shows here.</p>}
                <ol className="pull-request-discussion">
                    {discussionCards(details.discussion).map(({ id, comment, replies, threads }) => (
                        <li key={id} className={comment ? "pull-request-comment" : "pull-request-thread"}>
                            {comment && <Comment comment={comment} reader={reader} />}
                            {threads.length > 0 && (
                                <div className="pull-request-code">
                                    {threads.map(thread => <ThreadRows key={thread.id} thread={thread} reviewer={comment?.author?.login} {...places} />)}
                                </div>
                            )}
                            {replies && (
                                <div className="pull-request-replies">
                                    {replies.map(reply => <Comment key={reply.id} comment={reply} reader={reader} />)}
                                </div>
                            )}
                            {comment && <ThreadReply review={review} thread={comment} />}
                        </li>
                    ))}
                </ol>
            </DisclosurePanel>
        </Disclosure>
    )
}

function ThreadRows({ thread, reviewer, ready, onShow }: { thread: PullRequestThread; reviewer?: string } & ThreadPlaces) {
    let place = thread.line ? `${thread.path}:${thread.line}` : thread.path
    return thread.comments.map((comment, index) => (
        <Hint key={comment.id} text={commentPreview(comment.body)} when={commentClipped} forControl>
            <span className="pull-request-thread-row">
                <AriaButton
                    className="pull-request-thread-comment"
                    aria-label={`Comment by ${comment.author?.login ?? "Someone"} on ${place}`}
                    data-reply={index > 0 || undefined}
                    isDisabled={!ready}
                    onPress={() => onShow(thread)}
                >
                    <ThreadExcerpt comment={comment} reviewer={index == 0 ? reviewer : undefined} />
                    {index == 0 && (
                        <>
                            <ThreadStatus thread={thread} />
                            <span className="pull-request-thread-place">{baseName(place)}</span>
                        </>
                    )}
                </AriaButton>
            </span>
        </Hint>
    ))
}

function commentClipped(row: Element) {
    let text = row.querySelector(".pull-request-thread-text")
    return !!text && text.scrollWidth > text.clientWidth
}

/** Preview the opening paragraph. The diff shows the rest, including code blocks and folded details. */
function commentPreview(body: string) {
    let opening = body.trimStart().split(/\n\s*\n|<details\b|^ *(?:```|~~~)/im, 1)[0]!
    let text = excerpt(opening)
    let limit = 120
    if (text.length <= limit)
        return text
    let space = text.lastIndexOf(" ", limit - 1)
    return `${text.slice(0, space > 0 ? space : limit - 1)}…`
}
