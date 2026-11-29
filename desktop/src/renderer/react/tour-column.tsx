import { stackLabel, type TourFile } from "@laneway/tour/format"
import { type TourHost, TourViewer } from "@laneway/tour/viewer"
import { Hint, IconButton } from "@laneway/ui/controls"
import { CloseIcon, CompareIcon, MaximizeIcon, RestoreIcon } from "@laneway/ui/icons"
import { type MouseEvent, useMemo, useRef, useSyncExternalStore } from "react"
import type { AppController } from "./app-controller"
import { CopyPathButton, FileScriptButton, useFileScripts } from "./file-scripts"
import type { TourColumnView } from "./inspection"
import type { TourBranch } from "./tour-branches"

/**
 * A Tour Column: a tour of a stack beside the column of the branch its top pull request proposes. Its files' scripts
 * run in that column's worktree, its hidden lines are read from the tour's commits here, and each pull request whose
 * branch has moved on since the tour says so, with a way to compare.
 */
export function TourColumn({ view, sourceName, root, stacked, controller, maximized, onMaximize, onClose }: {
    view: TourColumnView
    sourceName: string
    /** The source column's worktree, where File Scripts run. */
    root?: string
    stacked: boolean
    controller: AppController
    maximized: boolean
    onMaximize(): void
    onClose(): void
}) {
    let { session, sourceId } = view
    let { columns } = controller
    let standing = useSyncExternalStore(session.subscribe, session.standing)
    // J, K, and Escape act while focus is anywhere in the column, which takes it as it opens.
    let element = useRef<HTMLElement>(null)
    let host = useMemo<TourHost>(() => ({
        screen: session.screen,
        openLink: session.openLink,
        fileTools: (file, line) => <TourFileScripts file={file} line={line} root={root} />,
        readContext: session.readContext,
        stackStatus: pr => {
            let entry = session.branches.find(candidate => candidate.pr == pr)
            return entry && (
                <StackStatus
                    entry={entry}
                    compare={() =>
                        columns.openComparison(sourceId, { kind: "commit", objectId: entry.head }, { kind: "branch", ref: entry.branch!.preferredRef })}
                />
            )
        },
    }), [session, root, columns, sourceId])
    // Like a column header, a double-click maximizes; the header's own controls keep theirs.
    let toggleMaximized = (event: MouseEvent) => {
        if (!(event.target instanceof Element && event.target.closest("button")))
            onMaximize()
    }
    let from = `From ${sourceName}`
    return (
        <aside
            ref={element}
            className="auxiliary-column tour-column"
            data-auxiliary-id={view.id}
            data-source-column-id={sourceId}
            tabIndex={-1}
            style={{ width: view.width }}
            aria-label={`${session.tour.title} tour`}
        >
            <header className="column-header auxiliary-header" onDoubleClick={toggleMaximized}>
                <Hint text={session.tour.title}>
                    <div className="column-title">
                        <div className="column-title-row">
                            <h2 className="column-name">Tour</h2>
                            {!stacked && <small className="auxiliary-source">{from}</small>}
                        </div>
                        {stacked && <small className="column-path auxiliary-source">{from}</small>}
                    </div>
                </Hint>
                <IconButton label={maximized ? "Restore column" : "Maximize column"} onPress={onMaximize}>
                    {maximized ? <RestoreIcon /> : <MaximizeIcon />}
                </IconButton>
                <IconButton
                    label="Close tour"
                    onPress={() => {
                        controller.inspection.closeAuxiliary(view.id)
                        onClose()
                    }}
                >
                    <CloseIcon />
                </IconButton>
            </header>
            <div className="tour-column-body">
                <TourViewer controller={session.controller} host={host} keyScope={element} standing={standing} />
            </div>
        </aside>
    )
}

/** A tour's file runs File Scripts at the line it shows from the source column's worktree, which a deleted file isn't in. */
function TourFileScripts({ file, line, root }: { file: TourFile; line: number; root?: string }) {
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
