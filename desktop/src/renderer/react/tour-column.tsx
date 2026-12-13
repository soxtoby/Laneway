import type { TourPublishResult } from "@laneway/shared"
import { stackLabel, type TourFile } from "@laneway/tour/format"
import { type TourHost, TourStack, TourViewer } from "@laneway/tour/viewer"
import { Hint, IconButton } from "@laneway/ui/controls"
import { CloseIcon, CompareIcon, FetchIcon, MaximizeIcon, RestoreIcon, TourIcon } from "@laneway/ui/icons"
import { Button } from "@laneway/ui/kit/Button"
import { Dialog, Heading } from "@laneway/ui/kit/Dialog"
import { Modal } from "@laneway/ui/kit/Modal"
import { ProgressCircle } from "@laneway/ui/kit/ProgressCircle"
import { type KeyboardEvent, type MouseEvent, useMemo, useRef, useState, useSyncExternalStore } from "react"
import type { AppController } from "./app-controller"
import { DialogHeader } from "./dialog-header"
import { CopyPathButton, FileScriptButton, useFileScripts } from "./file-scripts"
import type { ColumnInspection } from "./inspection"
import { errorMessage } from "./notice"
import type { TourBranch } from "./tour-branches"
import type { TourColumnView, TourSession } from "./tours"

/**
 * A Tour Column: a tour in a column of its own, headed by its title and its stack, each pull request with its files and
 * lines changed, and where its branch here has moved since the tour, with a way to compare. Its files' scripts run in
 * `root`, and its hidden lines are read from the tour's commits here.
 */
export function TourColumn({ view, root, controller, maximized }: {
    view: TourColumnView
    /** The worktree where File Scripts run. */
    root: string
    controller: AppController
    maximized: boolean
}) {
    let { session } = view
    let { columns, tours } = controller
    let standing = useSyncExternalStore(session.subscribe, session.standing)
    // J, K, and Escape act while focus is anywhere in the column, which takes it as it opens.
    let element = useRef<HTMLElement>(null)
    let host = useMemo<TourHost>(() => ({
        screen: session.screen,
        openLink: session.openLink,
        fileTools: (file, line) => <TourFileScripts file={file} line={line} root={root} />,
        readContext: session.readContext,
        readImage: session.readImage,
        readMarkdownPicture: session.readMarkdownPicture,
        readRemoteImage: session.readRemoteImage,
        stackStatus: pr => {
            let entry = session.branches.find(candidate => candidate.pr == pr)
            return entry && (
                <StackStatus
                    entry={entry}
                    compare={() =>
                        columns.openComparison(undefined, { kind: "commit", objectId: entry.head }, { kind: "branch", ref: entry.branch!.preferredRef })}
                />
            )
        },
    }), [session, root, columns])
    let toggleMaximized = () => tours.toggleMaximized(view.id)
    // Like a column header, a double-click maximizes; the header's own controls keep theirs.
    let doubleClicked = (event: MouseEvent) => {
        if (!(event.target instanceof Element && event.target.closest("button")))
            toggleMaximized()
    }
    // Escape restores the column once the tour has no use for it, such as going back to where the map was followed from.
    let keyDown = (event: KeyboardEvent) => {
        if (event.key == "Escape" && maximized && !event.defaultPrevented) {
            event.preventDefault()
            toggleMaximized()
        }
    }
    return (
        <aside
            ref={element}
            className="tour-column"
            data-tour-column-id={view.id}
            tabIndex={-1}
            style={{ width: view.width }}
            aria-label={`${session.tour.title} tour`}
            onKeyDown={keyDown}
            onFocus={() => tours.select(view.id)}
        >
            <header className="column-header tour-column-header" onDoubleClick={doubleClicked}>
                <div className="column-title">
                    <div className="column-title-row">
                        <TourIcon className="tour-column-icon" />
                        <Hint text={session.tour.title}>
                            <h2 className="column-name">{session.tour.title}</h2>
                        </Hint>
                    </div>
                    <div className="column-path tour-column-stack">
                        <TourStack tour={session.tour} host={host} />
                    </div>
                </div>
                {session.generated && <RegenerateTour session={session} controller={controller} />}
                <PublishTour key={session.tourId} session={session} controller={controller} />
                <IconButton label={maximized ? "Restore column" : "Maximize column"} onPress={toggleMaximized}>
                    {maximized ? <RestoreIcon /> : <MaximizeIcon />}
                </IconButton>
                <IconButton label="Close tour" onPress={() => tours.close(view.id)}>
                    <CloseIcon />
                </IconButton>
            </header>
            <div className="tour-column-body">
                <TourViewer key={session.tourId} controller={session.controller} host={host} keyScope={element} standing={standing} heading={false} />
            </div>
        </aside>
    )
}

export function GenerateTourButton({ controller, repositoryId, afterId, inspected, group }: {
    controller: AppController
    repositoryId: string
    afterId: string
    inspected?: ColumnInspection
    group: string
}) {
    let [generating, setGenerating] = useState(false)
    let files = inspected?.files[group]
    let inventory = files?.inventory
    let disabled = generating || !!files?.loading || !inventory?.files.some(file => !file.ignored)
    let generate = async () => {
        if (!inventory || generating)
            return
        let { settingsController, tours } = controller
        let provider = settingsController.snapshot().settings.tours?.ai?.provider
        setGenerating(true)
        try {
            await tours.open(repositoryId, {
                afterId,
                request: {
                    source: inventory.source,
                    version: inventory.version,
                    provider,
                    view: group == "working-staged" ? "staged" : group == "working-unstaged" ? "unstaged" : "combined",
                    includeIgnored: inspected?.showIgnored ?? false,
                },
            })
        } finally {
            setGenerating(false)
        }
    }
    return (
        <IconButton
            label={generating ? "Opening tour…" : inspected?.filter ? "Open or generate tour of the entire diff" : "Open or generate tour"}
            isDisabled={disabled}
            onPress={() => void generate()}
        >
            {generating ? <ProgressCircle aria-label="Opening tour…" isIndeterminate /> : <TourIcon />}
        </IconButton>
    )
}

function RegenerateTour({ session, controller }: { session: TourSession; controller: AppController }) {
    let [pending, setPending] = useState(false)
    let regenerate = async () => {
        let provider = controller.settingsController.snapshot().settings.tours?.ai?.provider
        if (!provider)
            return controller.settingsController.openTours()
        setPending(true)
        try {
            await controller.tours.open(session.repositoryId, { request: { regenerate: session.tourId, provider } })
        } finally {
            setPending(false)
        }
    }
    return (
        <IconButton label={pending ? "Regenerating tour…" : "Regenerate tour"} isDisabled={pending} onPress={() => void regenerate()}>
            {pending ? <ProgressCircle aria-label="Regenerating tour…" isIndeterminate /> : <FetchIcon />}
        </IconButton>
    )
}

function PublishTour({ session, controller }: { session: TourSession; controller: AppController }) {
    let [open, setOpen] = useState(false)
    let [pending, setPending] = useState(false)
    let [server, setServer] = useState<string>()
    let [result, setResult] = useState<TourPublishResult>()
    let [copied, setCopied] = useState(false)
    let show = () => {
        let next = controller.settingsController.snapshot().settings.tours?.server
        if (next != server)
            setResult(undefined)
        setServer(next)
        setCopied(false)
        setOpen(true)
    }
    let publish = async () => {
        setPending(true)
        setCopied(false)
        try {
            setResult(await session.publish(server))
        } catch (error) {
            setResult({ state: "error", message: errorMessage(error) })
        } finally {
            setPending(false)
        }
    }
    let copy = async (value: string) => {
        try {
            await navigator.clipboard.writeText(value)
            setCopied(true)
        } catch (error) {
            controller.notify({ code: "tour.copy.failed", message: errorMessage(error) })
        }
    }
    let repository = session.tour.repository.url
    return (
        <>
            <Button variant="secondary" onPress={show}>{result?.state == "published" ? "Share tour" : "Publish tour"}</Button>
            <Modal isOpen={open} onOpenChange={value => !pending && setOpen(value)}>
                <Dialog className="react-aria-Dialog entry-dialog publish-tour">
                    <DialogHeader isDismissDisabled={pending}>
                        <Heading slot="title">{result?.state == "published" ? "Share tour" : "Publish tour"}</Heading>
                    </DialogHeader>
                    <strong>{session.tour.title}</strong>
                    <p>{server ? `Hosted by ${server}` : "Hosted securely by laneway.dev"}</p>
                    {!repository
                        ? <p role="alert">Publishing needs a GitHub repository. Set a GitHub origin and generate the tour again.</p>
                        : result?.state == "published"
                        ? (
                            <>
                                <p role="status">Published. {result.standing == "unchecked" && "GitHub could not verify every commit."}</p>
                                <p>{result.url}</p>
                            </>
                        )
                        : (
                            <>
                                <p>The full tour, including patches, excerpts and screenshots, will be available to anyone who can read {repository}.</p>
                                {result?.state == "sign-in" && (
                                    <>
                                        <p>
                                            Enter <strong>{result.code}</strong> on GitHub, then continue publishing.
                                        </p>
                                        <div className="dialog-actions">
                                            <Button variant="secondary" onPress={() => void copy(result.code)}>{copied ? "Copied" : "Copy code"}</Button>
                                            <Button variant="secondary" onPress={() => session.openLink(result.page)}>Open GitHub</Button>
                                        </div>
                                    </>
                                )}
                                {result?.state == "error" && <p role="alert">{result.message}</p>}
                            </>
                        )}
                    <div className="dialog-actions">
                        <Button variant="quiet" isDisabled={pending} onPress={() => setOpen(false)}>Close</Button>
                        {result?.state == "published"
                            ? (
                                <>
                                    <Button variant="secondary" onPress={() => session.openLink(result.url)}>Open tour</Button>
                                    <Button variant="accent" onPress={() => void copy(result.url)}>{copied ? "Copied" : "Copy link"}</Button>
                                </>
                            )
                            : repository && (
                                <Button variant="accent" isDisabled={pending} onPress={() => void publish()}>
                                    {pending ? "Publishing…" : result?.state == "sign-in" ? "Continue publishing" : "Publish"}
                                </Button>
                            )}
                    </div>
                </Dialog>
            </Modal>
        </>
    )
}

/** A tour's file runs File Scripts at the line it shows from the worktree it has, which a deleted file isn't in. */
function TourFileScripts({ file, line, root }: { file: TourFile; line: number; root: string }) {
    let scripts = useFileScripts(root)
    return file.status == "deleted" ? <CopyPathButton path={file.path} /> : <FileScriptButton path={file.path} line={line} scripts={scripts} />
}

/** Where a pull request's branch stands since the tour, when it isn't where the tour shows it. */
function StackStatus({ entry, compare }: { entry: TourBranch; compare(): void }) {
    if (entry.state == "current")
        return null
    let name = entry.branch?.name
    let text = entry.state == "missing"
        ? "Not in this repository"
        : entry.state == "rewritten"
        ? "Rewritten since this tour"
        : entry.since
        ? `${entry.since}${entry.more ? "+" : ""} ${entry.since == 1 && !entry.more ? "commit" : "commits"} since this tour`
        : "Moved since this tour"
    let detail = entry.state == "missing"
        ? `No branch here holds ${stackLabel(entry.pr)} as this tour shows it.`
        : entry.state == "rewritten"
        ? `${name} no longer holds the commit this tour shows.`
        : `${name} has moved on from the commit this tour shows.`
    return (
        <span className="tour-stack-status" data-state={entry.state}>
            <Hint text={detail}>
                <span className="tour-stack-status-text">{text}</span>
            </Hint>
            {entry.branch && !entry.gone && (
                <IconButton label={`Compare this tour's ${stackLabel(entry.pr)} with ${name}`} small onPress={compare}>
                    <CompareIcon />
                </IconButton>
            )}
        </span>
    )
}
