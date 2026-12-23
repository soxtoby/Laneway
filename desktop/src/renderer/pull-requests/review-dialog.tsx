import type { PullRequestDetails, ReviewLine } from "@laneway/shared"
import { useSnapshot, useSnapshotValue } from "../state/use-snapshot"
import { DialogHeader } from "../ui/dialog-header"
import { FormError } from "../ui/form-error"
import { Button } from "../ui/kit/Button"
import { Dialog, Heading } from "../ui/kit/Dialog"
import { Form } from "../ui/kit/Form"
import { Modal } from "../ui/kit/Modal"
import { SegmentedControl, SegmentedControlItem } from "../ui/kit/SegmentedControl"
import { TextArea } from "../ui/kit/TextField"
import type { PullRequests } from "./pull-requests"
import { type Review, reviewStatus } from "./review"

interface ReviewProps {
    review: Review
    details: PullRequestDetails
    revision?: string
}

export function ReviewButton({ review, details, revision }: ReviewProps) {
    let count = useSnapshotValue(review, state => state.drafts.length)
    if (details.state != "open" && !count)
        return null
    return (
        <Button className="review-button" variant={count ? "accent" : "secondary"} onPress={() => review.startReview(revision)}>
            {count ? `Review (${count})` : "Review"}
        </Button>
    )
}

/** A dialog can be opened from either column, even with the other folded away. */
export function ReviewDialogs({ pullRequests }: { pullRequests: PullRequests }) {
    let open = useSnapshotValue(pullRequests, snapshot => snapshot.open)
    return Object.values(open).map(({ review, details, revision }) =>
        review && details ? <ReviewDialog key={details.id} review={review} details={details} revision={revision} /> : null
    )
}

export function lineLabel({ path, side, line }: ReviewLine) {
    return `${path}:${line}${side == "old" ? " (deleted)" : ""}`
}

function ReviewDialog({ review, details, revision }: ReviewProps) {
    let state = useSnapshot(review)
    let { editor, drafts } = state
    if (!editor)
        return null

    let { body, error, sending } = editor
    let title = editor.kind == "review" ? "Review changes" : editor.kind == "line" ? "Review comment" : "Comment"
    let action = editor.kind == "review"
        ? "Submit review"
        : editor.kind == "line"
        ? drafts.includes(editor.draft) ? "Save changes" : "Add to review"
        : "Post comment"
    let { problem, canSend } = reviewStatus(state, details, revision)
    let canDecide = details.author?.login != review.login
    return (
        <Modal isOpen onOpenChange={open => open || review.close()} isKeyboardDismissDisabled={sending}>
            <Dialog className="react-aria-Dialog review-dialog" aria-label={title}>
                <DialogHeader isDismissDisabled={sending}>
                    <Heading slot="title">{title}</Heading>
                    <span className="dialog-title-detail">#{details.number} {details.title}</span>
                </DialogHeader>
                <Form
                    onSubmit={event => {
                        event.preventDefault()
                        void review.submit(details, revision)
                    }}
                >
                    {editor.kind == "line" && (
                        <div className="review-context">
                            <strong>{lineLabel(editor.draft)}</strong>
                            <code>{editor.draft.code}</code>
                        </div>
                    )}
                    {editor.kind == "review" && canDecide && (
                        <SegmentedControl
                            aria-label="Review decision"
                            selectedKeys={[editor.event]}
                            disallowEmptySelection
                            isDisabled={sending}
                            onSelectionChange={keys => {
                                let decision = [...keys][0]
                                if (decision == "approve" || decision == "request-changes" || decision == "comment")
                                    review.edit({ ...editor, event: decision })
                            }}
                        >
                            <SegmentedControlItem id="comment">Comment</SegmentedControlItem>
                            <SegmentedControlItem id="approve">Approve</SegmentedControlItem>
                            <SegmentedControlItem id="request-changes">Request changes</SegmentedControlItem>
                        </SegmentedControl>
                    )}
                    <TextArea
                        autoFocus
                        label={editor.kind == "review" ? "Review message" : "Comment"}
                        placeholder="Write in Markdown…"
                        value={body}
                        isDisabled={sending}
                        onChange={body => review.edit({ ...editor, body })}
                    />
                    {editor.kind == "review" && (drafts.length
                        ? (
                            <ol className="review-drafts" aria-label="Pending comments">
                                {drafts.map((draft, index) => (
                                    <li key={index}>
                                        <strong>{lineLabel(draft)}{revision && draft.revision != revision && " · Outdated"}</strong>
                                        <Button variant="quiet" isDisabled={sending} onPress={() => review.remove(draft)}>Remove</Button>
                                        <p>{draft.body}</p>
                                    </li>
                                ))}
                            </ol>
                        )
                        : <p>Click a line number in the diff to add a comment to this review.</p>)}
                    <p className="review-destination">
                        {editor.kind == "line"
                            ? "Only you can see pending comments. Submit before signing out or quitting."
                            : `Posting on GitHub as @${review.login}`}
                    </p>
                    <FormError message={problem ?? error} />
                    <div className="dialog-actions">
                        <Button variant="secondary" isDisabled={sending} onPress={review.close}>Cancel</Button>
                        <Button type="submit" variant="accent" isDisabled={!canSend} isPending={sending} pendingLabel="Posting…">
                            {action}
                        </Button>
                    </div>
                </Form>
            </Dialog>
        </Modal>
    )
}
