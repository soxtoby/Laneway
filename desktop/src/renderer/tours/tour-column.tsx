import { type KeyboardEvent, type MouseEvent, useMemo, useRef, useState, useSyncExternalStore } from "react"
import type { TourFile } from "../../tour/format"
import type { AppController } from "../app/app-controller"
import type { ColumnInspection } from "../inspection/inspection"
import { CopyPathButton, FileScriptButton, useFileScripts } from "../scripts/file-scripts"
import { Hint, IconButton } from "../ui/controls"
import { CloseIcon, FetchIcon, MaximizeIcon, RestoreIcon, TourIcon } from "../ui/icons"
import { ProgressCircle } from "../ui/kit/ProgressCircle"
import type { TourColumnView, TourSession } from "./tours"
import { type TourHost, TourStack, TourViewer } from "./viewer/tour-viewer"

/**
 * A Tour Column: a tour in a column of its own, headed by its title and its change's files and lines changed. Its
 * files' scripts run in `root`, and its hidden lines are read from the tour's commits here.
 */
export function TourColumn({ view, root, controller, maximized }: {
    view: TourColumnView
    /** The worktree where File Scripts run. */
    root: string
    controller: AppController
    maximized: boolean
}) {
    let { session } = view
    let { tours } = controller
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
    }), [session, root])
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
                <RegenerateTour session={session} controller={controller} />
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

/** A tour's file runs File Scripts at the line it shows from the worktree it has, which a deleted file isn't in. */
function TourFileScripts({ file, line, root }: { file: TourFile; line: number; root: string }) {
    let scripts = useFileScripts(root)
    return file.status == "deleted" ? <CopyPathButton path={file.path} /> : <FileScriptButton path={file.path} line={line} scripts={scripts} />
}
