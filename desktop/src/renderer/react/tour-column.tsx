import { stackLabel, type TourFile } from "@laneway/tour/format"
import { type TourHost, TourStack, TourViewer } from "@laneway/tour/viewer"
import { Hint, IconButton } from "@laneway/ui/controls"
import { CloseIcon, CompareIcon, MaximizeIcon, RestoreIcon, TourIcon } from "@laneway/ui/icons"
import { type KeyboardEvent, type MouseEvent, useMemo, useRef, useSyncExternalStore } from "react"
import type { AppController } from "./app-controller"
import { CopyPathButton, FileScriptButton, useFileScripts } from "./file-scripts"
import type { TourBranch } from "./tour-branches"
import type { TourColumnView } from "./tours"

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
                <IconButton label={maximized ? "Restore column" : "Maximize column"} onPress={toggleMaximized}>
                    {maximized ? <RestoreIcon /> : <MaximizeIcon />}
                </IconButton>
                <IconButton label="Close tour" onPress={() => tours.close(view.id)}>
                    <CloseIcon />
                </IconButton>
            </header>
            <div className="tour-column-body">
                <TourViewer controller={session.controller} host={host} keyScope={element} standing={standing} heading={false} />
            </div>
        </aside>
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
