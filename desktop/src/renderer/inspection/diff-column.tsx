import type { ChangedFile, DiffSource, FileDiffPage, FileListView } from "@laneway/shared"
import { Fragment, type KeyboardEvent, memo, type MouseEvent, type ReactNode, useCallback, useRef } from "react"
import { Button as AriaButton } from "react-aria-components"
import { eagerFiles, NearbyContext, scrollingKeys, useArrival, useNear, useNearby, useScrollSpy } from "../diffs/diff-files"
import { DiffNavigationContext } from "../diffs/diff-navigation-context"
import { DiffControls, type DiffNote, type NoteAction, notesInOrder } from "../diffs/diff-panel"
import { FileScriptButton, type FileScriptRunner, scriptsOn, useFileScripts } from "../scripts/file-scripts"
import { Hint, IconButton } from "../ui/controls"
import { useRowMenu } from "../ui/dense-row"
import { ChevronDownIcon, CloseIcon, CollapseAllIcon, ExpandAllIcon, FileStatusIcon, MaximizeIcon, RestoreIcon, SearchIcon } from "../ui/icons"
import { Button } from "../ui/kit/Button"
import { ChevronRight } from "../ui/kit/icons"
import { MenuItem } from "../ui/kit/Menu"
import { useDiffColumnNavigation } from "./diff-navigation"
import { ColumnDiffPanel } from "./diff-panel"
import { fileKind, orderedFiles } from "./file-list-view"
import { FileLabel, FileMenuItems, FilePath } from "./file-tree"
import { type ColumnInspection, type DiffColumnView, diffKey, type FileDiffState, type Inspection, matchesFilter } from "./inspection"

interface DiffColumnProps {
    view: DiffColumnView
    /** The name of the column it came from. */
    sourceName: string
    /** Whether the source column's header has a second line, under which this header puts where it came from. */
    stacked: boolean
    /** What the column it came from shows, whose diffs this column draws. */
    inspected?: ColumnInspection
    /** Whether its diffs' lines can be chosen, to move or discard. */
    eligible: boolean
    /** How the source column lists its files, whose order and groups this column follows. */
    listView: FileListView
    inspection: Inspection
    /** The worktree the files live in, enabling "Copy full path" and the repository's File Scripts. */
    root?: string
    /** Whether its source column is maximized, which it shares the row's view with. */
    maximized: boolean
    onMaximize(): void
    tourButton?: ReactNode
    /** What its source says about its files' lines. */
    notes?: DiffColumnNotes
    /** Closing returns focus to the source column. */
    onClose(): void
}

/**
 * What a diff column's source says about its files, which the column draws among their lines, as a Pull Request
 * Column's review comments are. Its keys are given the IDs of the notes on the column's files, in the order the column
 * shows them.
 */
export interface DiffColumnNotes {
    actions?: ReactNode
    /** Which lines of the displayed revision accept new notes. */
    noteAction?: NoteAction
    /** Each file's notes, by its path; a file with none has no entry. */
    files: Record<string, DiffNote[]>
    /** Takes a key pressed in the column that nothing in it handled. */
    keyDown(event: KeyboardEvent, shown: string[]): void
}

/** The IDs of the notes on a column's files, in the order the column shows them, given each file's page once it's read. */
function notesShown(notes: DiffColumnNotes | undefined, paths: string[], page: (path: string) => FileDiffPage | undefined) {
    return notes ? paths.flatMap(path => notesInOrder(notes.files[path] ?? [], page(path)).map(note => note.id)) : []
}

/**
 * One list's whole diff beside the Workspace Column or Commit Diff column it came from: every file's diff, each under a
 * toolbar that folds it.
 * Choosing a file in the source column scrolls its diff up under the header, and the file at the top is marked there
 * as the column scrolls.
 */
export let minimumDiffColumnWidth = 380

export function DiffColumn(
    { view, sourceName, stacked, inspected, eligible, listView, inspection, root, maximized, onMaximize, tourButton, notes, onClose }: DiffColumnProps,
) {
    let scroller = useRef<HTMLDivElement>(null)
    let files = inspected?.files[view.group]
    // Its source column's filter narrows it as it does the source's own list.
    let filter = inspected?.filter
    let listed = files?.inventory?.files.filter(file => !file.ignored && (!filter || matchesFilter(filter, file))) ?? []
    // Its files follow their order and groups in the source list; each diff's path stands in for its folders.
    let ordered = orderedFiles(listed, listView)
    // An opened thread can belong to a file the comparison no longer changes. Keep it out of the source list.
    for (let path of Object.keys(notes?.files ?? {})) {
        let file = inspected?.diffs[diffKey(view.group, path)]?.unchanged
        if (file && (!filter || matchesFilter(filter, file)))
            ordered.push({ file, group: listView.grouping == "none" ? undefined : "Outside changes" })
    }
    let paths = ordered.map(entry => entry.file.path)
    let shownNotes = notesShown(notes, paths, path => inspected?.diffs[diffKey(view.group, path)]?.page)
    let first = Math.max(0, ordered.findIndex(entry => entry.file.path == view.focus?.path))
    // A generated file's diff isn't opened until it is asked for, so Find and Go to line pass over it until then.
    let waiting = (path: string) => !inspected?.diffs[diffKey(view.group, path)] && fileKind(path) == "generated"
    let stopAiming = useArrival(scroller, view.focus, paths, path => !!inspected?.diffs[diffKey(view.group, path)]?.loading)
    let spy = useScrollSpy(scroller, view.focus, path => inspection.scrolledTo(view.id, path))
    let navigation = useDiffColumnNavigation(
        view,
        paths.filter(path => !waiting(path)),
        inspected,
        inspection,
        scroller,
        stopAiming,
    )
    // Once the user scrolls the column, it stops chasing the chosen file and marks whatever reaches the top.
    let scrolledByUser = () => {
        stopAiming()
        spy.release()
        navigation.navigation.goTo(undefined)
    }
    // Only keys that scroll it count: Escape, Tab, and keys a diff's own controls handle leave it aiming.
    let keyed = (event: KeyboardEvent) => {
        if (event.defaultPrevented)
            return
        if (scrollingKeys.includes(event.key))
            scrolledByUser()
        else
            notes?.keyDown(event, shownNotes)
    }
    let title = diffColumnTitle(view, sourceName)
    let viewId = view.id
    let fold = useCallback((paths: string[], folded: boolean) => {
        // Folding moves the files, so the column stops chasing the one it scrolled to.
        stopAiming()
        inspection.foldDiffs(viewId, paths, folded)
    }, [stopAiming, inspection, viewId])
    let foldFile = useCallback((path: string, folded: boolean) => fold([path], folded), [fold])
    let collapsed = new Set(view.collapsed)
    let nearby = useNearby(scroller)
    let scripts = useFileScripts(root)
    // Like a column header, a double-click maximizes; the header's own controls keep theirs.
    let toggleMaximized = (event: MouseEvent) => {
        if (!(event.target instanceof Element && event.target.closest("button")))
            onMaximize()
    }
    return (
        <aside
            className="auxiliary-column diff-column"
            data-auxiliary-id={view.id}
            data-source-column-id={view.sourceId}
            tabIndex={-1}
            style={{ width: view.width }}
            aria-label={`${sourceName} diff`}
            onWheel={scrolledByUser}
            onPointerDown={scrolledByUser}
            onKeyDown={keyed}
            onKeyDownCapture={navigation.keyDown}
        >
            <header className="column-header auxiliary-header" onDoubleClick={toggleMaximized}>
                <Hint text={title}>
                    <div className="column-title">
                        <div className="column-title-row">
                            <h2 className="column-name">{title}</h2>
                            {!stacked && <small className="auxiliary-source">From {sourceName}</small>}
                        </div>
                        {stacked && <small className="column-path auxiliary-source">From {sourceName}</small>}
                    </div>
                </Hint>
                {notes?.actions}
                {tourButton}
                <IconButton label="Find in diffs (Ctrl+F)" onPress={() => navigation.open("find")}>
                    <SearchIcon />
                </IconButton>
                <IconButton label="Expand all" onPress={() => fold(paths, false)}>
                    <ExpandAllIcon />
                </IconButton>
                <IconButton label="Collapse all" onPress={() => fold(paths, true)}>
                    <CollapseAllIcon />
                </IconButton>
                <IconButton label={maximized ? "Restore column" : "Maximize column"} onPress={onMaximize}>
                    {maximized ? <RestoreIcon /> : <MaximizeIcon />}
                </IconButton>
                <IconButton
                    label="Close diff column"
                    onPress={() => {
                        inspection.closeAuxiliary(view.id)
                        onClose()
                    }}
                >
                    <CloseIcon />
                </IconButton>
            </header>
            <div className="diff-column-body">
                {navigation.bar}
                <DiffNavigationContext value={navigation.navigation}>
                    <NearbyContext value={nearby}>
                        <div ref={scroller} className="diff-column-files" data-grouped={listView.grouping != "none" || undefined} onScroll={spy.update}>
                            {files?.error && <p className="column-placeholder" role="alert">{files.error}</p>}
                            {files?.loading && !files.inventory && <p className="column-placeholder" role="status">Reading changes…</p>}
                            {ordered.map(({ file, group }, index) => {
                                let id = diffKey(view.group, file.path)
                                let diff = inspected?.diffs[id]
                                return (
                                    <Fragment key={file.path}>
                                        {group != ordered[index - 1]?.group && (
                                            <h3 className="diff-column-group">
                                                {group}
                                                <span className="file-group-count">{ordered.filter(entry => entry.group == group).length}</span>
                                            </h3>
                                        )}
                                        {(diff || waiting(file.path)) && (
                                            <DiffColumnFile
                                                columnId={view.id}
                                                ownerId={view.ownerId}
                                                eligible={eligible}
                                                entireFiles={view.entireFiles}
                                                collapsed={collapsed.has(file.path)}
                                                file={file}
                                                id={id}
                                                diff={diff}
                                                listSource={diff?.page ? undefined : files?.source}
                                                inspection={inspection}
                                                root={root}
                                                scripts={scriptsOn(file, scripts)}
                                                onFold={foldFile}
                                                lineNavigation={file.path == navigation.linePath ? navigation.lineBar : undefined}
                                                notes={notes?.files[file.path]}
                                                noteAction={diff?.unchanged ? undefined : notes?.noteAction}
                                                eager={index >= first && index < first + eagerFiles}
                                            />
                                        )}
                                    </Fragment>
                                )
                            })}
                        </div>
                    </NearbyContext>
                </DiffNavigationContext>
            </div>
        </aside>
    )
}

interface DiffColumnFileProps {
    /** The diff column's ID. */
    columnId: string
    /** The column state whose diffs it shows. */
    ownerId: string
    eligible: boolean
    entireFiles: boolean
    collapsed: boolean
    file: ChangedFile
    id: string
    /** Absent for a generated file whose diff hasn't been asked for. */
    diff?: FileDiffState
    /** Where the list was read, for a file without a diff page to say so; given only then, so rows keep their props. */
    listSource?: DiffSource
    inspection: Inspection
    root?: string
    /** The File Scripts its file runs, from its toolbar and from a line of its diff. */
    scripts?: FileScriptRunner
    lineNavigation?: ReactNode
    /** What is said about the file, among its lines. */
    notes?: DiffNote[]
    noteAction?: DiffColumnNotes["noteAction"]
    onFold(path: string, folded: boolean): void
}

/**
 * One file's toolbar and diff, or for a generated file, an offer to show its diff. It re-renders only when its own diff
 * or fold changes, since a large column's every other file would otherwise re-render each time any diff loads. Its
 * toolbar draws its controls once the file nears the view; before then the file shows as they would leave it.
 */
const DiffColumnFile = memo(function DiffColumnFile(props: DiffColumnFileProps & { eager: boolean }) {
    let { columnId, ownerId, eligible, collapsed, file, id, diff, inspection, scripts, eager, lineNavigation, notes } = props
    let section = useRef<HTMLDivElement>(null)
    let near = useNear(section, eager)
    // A review must never show the previous revision's rendered document or tests while the next ones load.
    let revision = props.noteAction && JSON.stringify(diff?.page?.source)
    return (
        <div ref={section} className="diff-column-file" data-diff-path={file.path}>
            {near
                ? <DiffToolbar {...props} />
                : (
                    <header className="diff-toolbar">
                        <span className="diff-file-toggle">
                            {collapsed ? <ChevronRight /> : <ChevronDownIcon />}
                            <FileStatusIcon status={file.conflicted ? "conflicted" : file.status} />
                            <FilePath file={file} showFolder />
                        </span>
                    </header>
                )}
            {lineNavigation && <div className="diff-file-navigation">{lineNavigation}</div>}
            {!collapsed && (!near && diff?.loading && !diff.page
                ? <section className="diff-panel" aria-label={`Diff for ${file.path}`} />
                : diff
                ? (
                    <ColumnDiffPanel
                        key={revision}
                        columnId={ownerId}
                        id={id}
                        diff={diff}
                        inspection={inspection}
                        eligible={eligible}
                        lineMenu={{ scripts }}
                        notes={notes}
                        noteAction={props.noteAction}
                    />
                )
                : (
                    <section className="diff-panel" aria-label={`Diff for ${file.path}`}>
                        <p className="diff-message">
                            Generated file diffs aren't shown by default.{" "}
                            <Button variant="quiet" onPress={() => inspection.showGeneratedDiff(columnId, file.path)}>Show diff</Button>
                        </p>
                    </section>
                ))}
        </div>
    )
})

function DiffToolbar({ columnId, ownerId, entireFiles, collapsed, file, id, diff, listSource, inspection, root, scripts, onFold }: DiffColumnFileProps) {
    // The file's history reads from where the list was read: its worktree or its commit.
    let source = diff?.page?.source ?? listSource
    let history = source?.kind == "working"
        ? { kind: "worktree" as const, worktreePath: source.worktreePath }
        : source?.kind == "commit"
        ? { kind: "commit" as const, objectId: source.objectId }
        : undefined
    let menu = {
        label: `Actions for ${file.path}`,
        items: () => (
            <FileMenuItems
                file={file}
                root={root}
                scripts={scripts}
                items={history && (() => <MenuItem onAction={() => inspection.openHistory(columnId, history, file.path)}>File history</MenuItem>)}
            />
        ),
    }
    let { row, openMenu } = useRowMenu<HTMLElement>(menu)
    return (
        <header ref={row} className="diff-toolbar" onContextMenu={openMenu}>
            <AriaButton
                className="diff-file-toggle"
                aria-label={`${collapsed ? "Expand" : "Collapse"} ${file.path}`}
                aria-expanded={!collapsed}
                onPress={() => onFold(file.path, !collapsed)}
            >
                {collapsed ? <ChevronRight /> : <ChevronDownIcon />}
                <FileStatusIcon status={file.conflicted ? "conflicted" : file.status} />
                <FileLabel file={file} showFolder />
            </AriaButton>
            <FileScriptButton path={file.path} scripts={scripts} />
            {diff?.unchanged
                ? <small>{diff.page?.lines.length ? "Unchanged" : "Outside changes"}</small>
                : diff && (
                    <DiffControls
                        columnId={ownerId}
                        id={id}
                        diff={diff}
                        controller={inspection}
                        entireFiles={{ shown: entireFiles, toggle: () => inspection.toggleEntireFiles(columnId) }}
                    />
                )}
        </header>
    )
}

/** What a diff column shows: a Working Changes list, a commit, or another list of its source column's. */
export function diffColumnTitle(view: DiffColumnView, sourceName: string) {
    switch (view.group) {
        case "working":
            return `Working Changes · ${sourceName}`
        case "working-staged":
            return `Staged · ${sourceName}`
        case "working-unstaged":
            return `Unstaged · ${sourceName}`
        default:
            return view.subject ? `Commit · ${view.subject}` : `Diff · ${sourceName}`
    }
}
