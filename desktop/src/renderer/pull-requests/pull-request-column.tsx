import type { FileListView, PullRequestComment, PullRequestDetails, PullRequestDiscussion } from "@laneway/shared"
import { MarkdownDocument, type MarkdownDocumentReader } from "../diffs/markdown-diff"
import { FileList } from "../inspection/file-list"
import type { ColumnInspection, Inspection } from "../inspection/inspection"
import { useRepositorySnapshot } from "../state/use-snapshot"
import { CommitAge } from "../ui/commit-age"
import { BranchIcon } from "../ui/icons"
import { Button } from "../ui/kit/Button"
import { Disclosure, DisclosureHeader, DisclosurePanel } from "../ui/kit/Disclosure"
import type { ColumnView } from "../workspace/branch-workspace"
import type { PullRequests } from "./pull-requests"
import { PullRequestStateIcon, pullRequestStateName } from "./pull-requests-panel"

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
                            <span>{details.author ? `${details.author.login} · ` : ""}#{details.number}</span>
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
                    <Discussion details={details} reader={inspection} />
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

/** A pull request's conversation: its comments, reviews, and the threads on its diff, oldest first, shown when asked for. */
function Discussion({ details, reader }: { details: PullRequestDetails; reader: MarkdownDocumentReader }) {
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
                        <DiscussionEntry key={entry.kind == "thread" ? entry.thread.id : entry.comment.id} entry={entry} reader={reader} />
                    ))}
                </ol>
            </DisclosurePanel>
        </Disclosure>
    )
}

function DiscussionEntry({ entry, reader }: { entry: PullRequestDiscussion; reader: MarkdownDocumentReader }) {
    if (entry.kind == "comment") {
        return (
            <li className="pull-request-comment">
                <Comment comment={entry.comment} reader={reader} />
            </li>
        )
    }
    let { thread } = entry
    return (
        <li className="pull-request-thread" data-resolved={thread.resolved || undefined}>
            <p className="pull-request-thread-place">
                <span className="pull-request-thread-path">{thread.line ? `${thread.path}:${thread.line}` : thread.path}</span>
                {thread.resolved && <span className="pull-request-chip">Resolved</span>}
                {thread.outdated && <span className="pull-request-chip">Outdated</span>}
            </p>
            {thread.comments.map(comment => <Comment key={comment.id} comment={comment} reader={reader} />)}
        </li>
    )
}

function Comment({ comment, reader }: { comment: PullRequestComment; reader: MarkdownDocumentReader }) {
    let author = comment.author?.login ?? "Someone"
    return (
        <article className="pull-request-comment-body" aria-label={`Comment by ${author}`}>
            <header className="pull-request-comment-header">
                <strong>{author}</strong>
                {comment.review && <span className="pull-request-chip" data-review={comment.review}>{reviews[comment.review]}</span>}
                <CommitAge authoredAt={Date.parse(comment.createdAt) / 1000} verb="Written" />
            </header>
            {comment.body.trim() && <MarkdownDocument source={comment.body} reader={reader} label="Comment text" />}
        </article>
    )
}
