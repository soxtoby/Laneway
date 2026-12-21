import type { FileListView, PullRequestComment, PullRequestDetails, PullRequestDiscussion, PullRequestThread } from "@laneway/shared"
import { Button as AriaButton } from "react-aria-components"
import { MarkdownDocument, type MarkdownDocumentReader } from "../diffs/markdown-diff"
import { FileList } from "../inspection/file-list"
import type { ColumnInspection, Inspection } from "../inspection/inspection"
import { useRepositorySnapshot } from "../state/use-snapshot"
import { Avatar, loginInitial } from "../ui/avatar"
import { CommitAge } from "../ui/commit-age"
import { Hint } from "../ui/controls"
import { baseName } from "../ui/file-paths"
import { BranchIcon } from "../ui/icons"
import { Button } from "../ui/kit/Button"
import { Disclosure, DisclosureHeader, DisclosurePanel } from "../ui/kit/Disclosure"
import type { ColumnView } from "../workspace/branch-workspace"
import type { PullRequests } from "./pull-requests"
import { Author, PullRequestStateIcon, pullRequestStateName } from "./pull-requests-panel"

let reviews: Record<NonNullable<PullRequestComment["review"]>, string> = {
    approved: "Approved",
    "changes-requested": "Requested changes",
    commented: "Reviewed",
    dismissed: "Review dismissed",
}

let decisions: Record<NonNullable<PullRequestDetails["reviewDecision"]>, string> = {
    approved: "Approved",
    "changes-requested": "Changes requested",
    "review-required": "Review required",
}

/**
 * A Pull Request Column's pull request: what it proposes, its description, its conversation folded away until asked
 * for, and every file it changes, which open in the diff column as a comparison's do. It only reads, so nothing in it
 * can be chosen to move.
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
    // A comment on a file goes to its line where the diff still holds it, and otherwise to its file.
    let changed = column.comparison ? inspected?.files.comparison?.inventory?.files : undefined
    let showThread = (thread: PullRequestThread) =>
        inspection.openFileDiff(
            column.id,
            "comparison",
            thread.path,
            false,
            thread.line && thread.side ? { line: thread.line, side: thread.side == "old" ? "deletions" : "additions" } : undefined,
        )
    return (
        <section className="pull-request-column" aria-label={column.description}>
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
            {details && (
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
                    </div>
                    <section className="pull-request-description" aria-label="Description">
                        {details.body.trim()
                            ? <MarkdownDocument source={details.body} reader={inspection} label="Pull request description" />
                            : <p className="pull-request-empty">No description.</p>}
                    </section>
                    <Discussion details={details} reader={inspection} shows={path => !!changed?.some(file => file.path == path)} onShow={showThread} />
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
                )
                : details && !entry?.filesError && <p className="pull-request-progress" role="status">Fetching its commits…</p>}
        </section>
    )
}

interface ThreadPlaces {
    /** Whether the pull request's files, once listed, hold this one. */
    shows(path: string): boolean
    /** Shows a thread's place in the diff column. */
    onShow(thread: PullRequestThread): void
}

/**
 * A pull request's conversation, oldest first, shown when asked for: its comments and reviews as they read, and each
 * comment on its diff as one line that goes to the code it's about.
 */
function Discussion({ details, reader, ...places }: { details: PullRequestDetails; reader: MarkdownDocumentReader } & ThreadPlaces) {
    let count = details.discussion.reduce((total, entry) => total + (entry.kind == "thread" ? entry.thread.comments.length : 1), 0)
    if (count == 0)
        return <p className="pull-request-empty">No comments.</p>
    return (
        <Disclosure className="react-aria-Disclosure pull-request-comments">
            <DisclosureHeader>{count == 1 ? "1 comment" : `${count} comments`}</DisclosureHeader>
            <DisclosurePanel>
                {details.discussionTruncated && <p className="pull-request-empty">GitHub holds more of this conversation than shows here.</p>}
                <ol className="pull-request-discussion">
                    {details.discussion.map(entry => (
                        <DiscussionEntry key={entry.kind == "thread" ? entry.thread.id : entry.comment.id} entry={entry} reader={reader} {...places} />
                    ))}
                </ol>
            </DisclosurePanel>
        </Disclosure>
    )
}

function DiscussionEntry({ entry, reader, shows, onShow }: { entry: PullRequestDiscussion; reader: MarkdownDocumentReader } & ThreadPlaces) {
    if (entry.kind == "comment") {
        return (
            <li className="pull-request-comment">
                <Comment comment={entry.comment} reader={reader} />
            </li>
        )
    }
    let { thread } = entry
    let place = thread.line ? `${thread.path}:${thread.line}` : thread.path
    let shown = shows(thread.path)
    return (
        <li className="pull-request-thread">
            {thread.comments.map((comment, index) => {
                let author = comment.author?.login ?? "Someone"
                return (
                    // The hint holds the comment as it was written, which the line only starts.
                    <Hint key={comment.id} text={clip(comment.body.trim(), 1200)} forControl>
                        <span className="pull-request-thread-row">
                            <AriaButton
                                className="pull-request-thread-comment"
                                aria-label={`Comment by ${author} on ${place}`}
                                data-reply={index > 0 || undefined}
                                isDisabled={!shown}
                                onPress={() => onShow(thread)}
                            >
                                {comment.author && <Avatar aria-hidden url={comment.author.avatarUrl} initials={loginInitial(comment.author.login)} />}
                                <strong>{author}</strong>
                                <span className="pull-request-thread-text">{excerpt(comment.body)}</span>
                                {index == 0 && (
                                    <>
                                        {thread.resolved && <span className="pull-request-chip">Resolved</span>}
                                        {thread.outdated && <span className="pull-request-chip">Outdated</span>}
                                        <span className="pull-request-thread-place">
                                            {thread.line ? `${baseName(thread.path)}:${thread.line}` : baseName(thread.path)}
                                        </span>
                                    </>
                                )}
                            </AriaButton>
                        </span>
                    </Hint>
                )
            })}
        </li>
    )
}

/** A comment's text as one line: without the Markdown marks that would only clutter it, since its hint has it as written. */
function excerpt(body: string) {
    return body
        .replace(/```[^\n]*/g, " ")
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/<\/?(?:details|summary|br|p|b|i|em|strong|code|kbd|sub|sup|img)\b[^>]*>/gi, " ")
        .replace(/\*\*|~~|`/g, "")
        .replace(/^\s*(?:#{1,6}|>)\s+/gm, "")
        .replace(/\s+/g, " ")
        .trim()
}

function clip(text: string, length: number) {
    return text.length > length ? `${text.slice(0, length).trimEnd()}…` : text
}

function Comment({ comment, reader }: { comment: PullRequestComment; reader: MarkdownDocumentReader }) {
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
