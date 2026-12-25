import { publishReceiptStatus, type PublishUpdate, type PublishUpdateStatus } from "@laneway/shared"
import { type RefObject, useLayoutEffect, useRef, useState } from "react"
import { Button as AriaButton } from "react-aria-components"
import { useSnapshot } from "../state/use-snapshot"
import { Hint } from "../ui/controls"
import { DialogHeader } from "../ui/dialog-header"
import { FormError } from "../ui/form-error"
import { ForcePublishIcon, PublishIcon, PublishNewIcon } from "../ui/icons"
import { Button } from "../ui/kit/Button"
import { Dialog, Heading } from "../ui/kit/Dialog"
import { Modal } from "../ui/kit/Modal"
import { ProgressCircle } from "../ui/kit/ProgressCircle"
import { Tooltip, TooltipTrigger } from "../ui/kit/Tooltip"
import type { Publish } from "./publish"

let kindLabels: Record<PublishUpdate["kind"], string> = {
    create: "New",
    update: "Update",
    force: "Force with lease",
    delete: "Delete",
}

// The icon shows the stack's most consequential update: a force, then a new branch, then a fast-forward.
let kindIcons = { force: ForcePublishIcon, create: PublishNewIcon, update: PublishIcon }

let statusLabels: Record<PublishUpdateStatus, string> = {
    published: "Published",
    pending: "Not published",
    stale: "Changed on remote",
    failed: "Failed",
}

// What a publish that stopped short left as it was; its summary gives the way forward.
let notes = {
    stale: "Local branches are unchanged. Laneway doesn't retry on its own: Pull latest brings what changed into this stack, then publish again.",
    partial: "Local branches are unchanged, and what was published stays on the remote.",
    failed: "Local branches and the remote are unchanged.",
}

/**
 * Publish on a local branch's header, for the branch's Active Stack: the branch and each one below it down to their
 * Base. It shows while the branch has something to publish. Its tooltip lists every destination before it is pressed.
 * Its icon differs for a stack that creates a remote branch, and it turns red as Force publish, naming each
 * force-with-lease ref, when any update rewrites remote history; that visible state is the only confirmation, except
 * for the Primary Branch, which asks first.
 */
export function PublishButton({ publish, repositoryId, branch, offered, confirms, busy }: {
    publish: Publish
    repositoryId: string
    /** The branch's local ref. */
    branch: string
    /** The Branch Graph says the branch has something to publish; see `offersPublish`. */
    offered: boolean
    /** The branch is the Primary Branch, whose publish asks first; see `PublishConfirmation`. */
    confirms: boolean
    /** Another operation is running, which can move the stack. */
    busy: boolean
}) {
    let { review, running } = useSnapshot(publish)
    let slot = useRef<HTMLSpanElement>(null)
    useColumnFallback(slot)
    let reviewed = review?.repositoryId == repositoryId ? review.branches[branch] : undefined
    let plan = reviewed?.plan
    let run = running[repositoryId]
    // While its publish runs the button stays, pending, so it keeps focus for the outcome to return to. Its name stays
    // while its icon gives way to progress, which shows beside it.
    let progress = run?.branch == branch ? run.message : undefined
    let pending = progress != undefined
    // A branch can have its tip on another remote, so the plan has the last word on whether there's anything to publish.
    let shown = pending || offered && !(plan && !plan.blocked && !plan.updates.length)
    let kind: keyof typeof kindIcons = (["force", "create"] as const).find(candidate => plan?.updates.some(update => update.kind == candidate)) ?? "update"
    let Icon = kindIcons[kind]
    let label = `${kind == "force" ? "Force publish" : "Publish"} ${
        plan?.updates.length ? plan.updates.map(update => update.branch).join(", ") : branch.slice("refs/heads/".length)
    }`
    let reason = reviewed?.error ?? plan?.blocked ?? (!plan ? "Reading what this would publish…" : run ? "Another publish is running." : undefined)
    let disabled = !pending && (busy || reason != undefined)
    return (
        // The slot stays while the button comes and goes, so focus can fall back from it. Its hint explains a disabled
        // button too.
        <Hint text={shown && !pending ? reason : undefined} forControl>
            <span ref={slot} className="publish-slot">
                {pending && <span className="publish-progress" role="status">{progress}</span>}
                {shown && (
                    <TooltipTrigger isDisabled={disabled || pending}>
                        <AriaButton
                            className="icon-button small publish-button"
                            data-kind={kind}
                            aria-label={label}
                            aria-haspopup={confirms ? "dialog" : undefined}
                            isDisabled={disabled}
                            isPending={pending}
                            onPress={() => confirms ? publish.confirm(repositoryId, branch) : void publish.publish(repositoryId, branch)}
                        >
                            {pending ? <ProgressCircle aria-label="Publishing…" isIndeterminate /> : <Icon />}
                        </AriaButton>
                        <Tooltip className="react-aria-Tooltip publish-tooltip">
                            <span className="publish-tooltip-label">{label}</span>
                            <Destinations updates={plan?.updates ?? []} />
                        </Tooltip>
                    </TooltipTrigger>
                )}
            </span>
        </Hint>
    )
}

/**
 * Focus stays in the column when the button holding it goes or is disabled, as it goes once its branch is
 * published. An outcome that outlives the button it returns focus to still leaves focus on the page when it closes;
 * that is rare enough to leave.
 */
function useColumnFallback(slot: RefObject<HTMLElement | null>) {
    let held = useRef(false)
    useLayoutEffect(() => {
        let active = document.activeElement
        if (held.current && (active == document.body || slot.current?.contains(active) && active?.matches(":disabled")))
            slot.current?.closest<HTMLElement>(".column")?.focus({ preventScroll: true })
        held.current = slot.current?.contains(document.activeElement) ?? false
    })
}

function Destinations({ updates }: { updates: PublishUpdate[] }) {
    return (
        <ul className="publish-destinations" aria-label="Destinations">
            {updates.map(update => (
                <li key={update.ref} data-kind={update.kind}>
                    <span className="publish-kind">{kindLabels[update.kind]}</span>
                    <span>
                        <span className="publish-destination">{update.remote}/{update.branch}</span>
                        {update.setUpstream && <small>{" "}sets upstream</small>}
                    </span>
                </li>
            ))}
        </ul>
    )
}

/**
 * Publishing the Primary Branch asks first, since everyone's work builds on it, and warns when it would force: the
 * remote's commits that the branch lacks would go from the remote for everyone. It keeps the plan it opened with, so a
 * stack planned again meanwhile can't turn it into a Force publish under a focused button; going ahead publishes that
 * plan, which the Engine refuses if the stack changed since.
 */
export function PublishConfirmation({ publish }: { publish: Publish }) {
    let { confirming } = useSnapshot(publish)
    // The closing dialog keeps its content while it animates away.
    let [last, setLast] = useState(confirming)
    if (confirming && confirming != last)
        setLast(confirming)
    let shown = confirming ?? last
    let updates = shown?.plan.updates ?? []
    let forced = updates.filter(update => update.kind == "force")
    let name = shown?.branch.slice("refs/heads/".length)
    let action = forced.length ? "Force publish" : "Publish"
    return (
        <Modal isOpen={confirming != undefined} isDismissable onOpenChange={isOpen => isOpen || publish.cancel()}>
            <Dialog className="react-aria-Dialog publish-confirmation">
                <DialogHeader>
                    <Heading slot="title">{action} {name}</Heading>
                </DialogHeader>
                <p>{name} is the Primary Branch, the line everyone's work builds on.</p>
                <Destinations updates={updates} />
                {forced.map(update => (
                    <p key={update.ref} className="publish-warning" role="alert">
                        {update.remote}/{update.branch} has commits that {update.branch} doesn't. Force publish removes them from{" "}
                        {update.remote}/{update.branch}, and anyone who has pulled them will need to reconcile their work.
                    </p>
                ))}
                <div className="dialog-actions">
                    <Button variant="secondary" onPress={publish.cancel} autoFocus={forced.length > 0}>Cancel</Button>
                    <Button variant="accent" onPress={() => void publish.proceed()} autoFocus={!forced.length}>{action}</Button>
                </div>
            </Dialog>
        </Modal>
    )
}

export function RemoteDeletionDialog({ publish }: { publish: Publish }) {
    let { deletion } = useSnapshot(publish)
    let [last, setLast] = useState(deletion)
    if (deletion && deletion != last)
        setLast(deletion)
    let shown = deletion ?? last
    return (
        <Modal isOpen={!!deletion} onOpenChange={open => open || publish.cancelDeletion()}>
            <Dialog className="react-aria-Dialog publish-confirmation">
                <DialogHeader isDismissDisabled={shown?.busy}>
                    <Heading slot="title">Delete remote branch?</Heading>
                </DialogHeader>
                <p>
                    This deletes <strong>{shown?.tracking.slice("refs/remotes/".length)}</strong>{" "}
                    for everyone. Local branches stay intact. Undo won’t restore the remote branch.
                </p>
                {shown?.primary && <p className="publish-warning" role="alert">This is the Primary Branch.</p>}
                {shown?.otherAuthors && <p className="publish-warning" role="alert">This branch contains commits by other people.</p>}
                {shown?.otherAuthors == undefined && <p>Laneway couldn’t determine who contributed to this branch.</p>}
                <FormError message={shown?.error} />
                <div className="dialog-actions">
                    <Button variant="secondary" onPress={publish.cancelDeletion} isDisabled={shown?.busy} autoFocus>
                        {shown?.error ? "Close" : "Cancel"}
                    </Button>
                    {!shown?.error && (
                        <Button variant="accent" onPress={() => void publish.deleteRemote()} isPending={shown?.busy} pendingLabel="Deleting…">
                            Delete remote branch
                        </Button>
                    )}
                </div>
            </Dialog>
        </Modal>
    )
}

/**
 * A publish that didn't simply succeed: what each update did, what stayed as it was, and the way forward. A stale
 * lease leads to Pull latest, never a retry; anything else left unpublished publishes again from its branch's header.
 */
export function PublishDialog({ publish, repositoryId }: { publish: Publish; repositoryId?: string }) {
    let { outcomes } = useSnapshot(publish)
    // Only the active repository's outcome shows, so Pull latest carries its open stacks; another repository's waits.
    let shown = repositoryId == undefined ? undefined : outcomes[repositoryId]
    let open = shown && repositoryId != undefined ? { repositoryId, ...shown } : undefined
    // The closing dialog keeps its content while it animates away.
    let [last, setLast] = useState(open)
    if (open && (open.repositoryId != last?.repositoryId || open.result != last.result || open.error != last.error))
        setLast(open)
    let outcome = open ?? last
    let result = outcome?.result
    let receipt = result?.receipt
    let status = receipt && publishReceiptStatus(receipt)
    // Callbacks read the outcome only once it exists: the React Compiler compares what they read at every render.
    let close = () => {
        if (outcome)
            publish.close(outcome.repositoryId)
    }
    return (
        <Modal isOpen={open != undefined} isDismissable onOpenChange={isOpen => isOpen || close()}>
            <Dialog className="react-aria-Dialog publish-outcome" aria-label="Publish outcome">
                <DialogHeader>
                    <Heading slot="title">Publish</Heading>
                </DialogHeader>
                {outcome?.error && <p className="publish-error" role="alert">{outcome.error}</p>}
                {result && <p className="publish-summary">{result.message}</p>}
                {receipt && (
                    <ul className="publish-updates">
                        {receipt.updates.map(update => (
                            <li key={update.ref}>
                                <span className="publish-status" data-status={update.status}>{statusLabels[update.status]}</span>
                                <span className="publish-destination">{update.remote}/{update.branch}</span>
                                <small>{kindLabels[update.kind]}</small>
                                {update.message && <p className="publish-message">{update.message}</p>}
                            </li>
                        ))}
                    </ul>
                )}
                {status && status != "published" && <p className="publish-note">{notes[status]}</p>}
                <div className="dialog-actions">
                    {status == "stale" && outcome && <Button variant="accent" onPress={() => publish.pull(outcome.repositoryId)} autoFocus>Pull latest</Button>}
                    <Button variant={status == "stale" ? "secondary" : "accent"} onPress={close} autoFocus={status != "stale"}>
                        Close
                    </Button>
                </div>
            </Dialog>
        </Modal>
    )
}
