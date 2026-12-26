import { type DiffLayout, type FileDiffPage, type FileImagePage, hasPatchLine, type PatchLines, patchLinesFromDiff } from "@laneway/shared"
import type { FileDiffLoadedChangedFiles } from "@pierre/diffs"
import { createContext, Fragment, type ReactNode, type Ref, useContext, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { Button as AriaButton, ToggleButton } from "react-aria-components"
import { ChevronDownIcon, EntireFileIcon, ImageModeIcon, RenderedMarkdownIcon, SplitDiffIcon, TestsIcon, WhitespaceIcon, WrapLinesIcon } from "../ui/icons"
import { Button } from "../ui/kit/Button"
import { Menu, MenuItem, MenuTrigger } from "../ui/kit/Menu"
import { Tooltip, TooltipTrigger } from "../ui/kit/Tooltip"
import { AudioDiff } from "./audio-diff"
import { isAudioPath } from "./audio-files"
import { DiffLines } from "./diff-lines"
import type { LineNoteAction, NoteAction } from "./diff-patch"
import { annotationSlot, type DiffAnnotation, type DiffLinesProps, holdLine, holdReadLine } from "./diff-renderer"
import { ImageDiff, imageKey } from "./image-diff"
import { type ImageDiffMode, imageModes, isComparableImage, isImagePath, preferredImageMode, visibleSummary } from "./image-files"
import { holdBlock, MarkdownDiff, type MarkdownReader } from "./markdown-diff"
import { isMarkdownPath, type MarkdownView, preferredMarkdownView } from "./markdown-files"
import { holdTest, TestDiff } from "./test-diff"
import { isTestPath, preferredTestView, rememberTestView, type TestView } from "./test-files"

/** How a column lays out its diffs, saved with the column. */
export interface DiffScope {
    layout: DiffLayout
    setLayout(layout: DiffLayout): void
}

export let DiffScopeContext = createContext<DiffScope>({ layout: "unified", setLayout: () => {} })

/**
 * In a list that draws only the rows near the view, keeps the row with this key drawn wherever the list moves it, so
 * its diff can hold its place, until the returned function lets it go.
 */
export let HeldRowContext = createContext<((key: string) => () => void) | undefined>(undefined)

/** One file's diff as the controller that reads it holds it: the page read, or being read, and how it shows. */
export interface DiffState {
    path: string
    page?: FileDiffPage
    loading: boolean
    error?: string
    notice?: string
    showWhitespace: boolean
    /** How a changed picture is compared; unset until chosen, when the session's preferred mode applies. */
    imageMode?: ImageDiffMode
    /** How a Markdown file's diff shows; unset until chosen, when the session's preferred view applies. */
    markdownView?: MarkdownView
    /** How a test file's diff shows; unset until chosen, when the session's preferred view applies. */
    testView?: TestView
    /** The lines chosen in it, by their IDs. */
    selection?: { lineIds: number[] }
}

/**
 * The controller holding the diffs a view shows, each by the column that shows it and its key there. It reads their
 * pages and what they draw besides, a page's whole file, its pictures or sounds, or its documents, and keeps how each shows.
 */
export interface DiffController extends MarkdownReader {
    subscribe(listener: () => void): () => void
    /** Whether every diff wraps its long lines, and whether every diff it reads compares them without whitespace. */
    snapshot(): { wrapLines: boolean; ignoreWhitespace?: boolean }
    /** Reads the diff again, or with `more` its next page. */
    readDiff(columnId: string, key: string, more?: boolean): void
    cancelDiff(columnId: string, key: string): void
    /** Reads the whole file around a page, so hidden lines between hunks can be shown. */
    readContext(page: FileDiffPage, signal: AbortSignal): Promise<FileDiffLoadedChangedFiles>
    /** Reads the standard `--unified=3` line ranges for a comparison file; absent where diffs aren't reviewable. */
    readPatchLines?(page: FileDiffPage, signal: AbortSignal): Promise<PatchLines>
    /** Reads both versions of a picture or an audio file. */
    readImage(page: FileDiffPage, signal: AbortSignal, fetchLfs?: boolean): Promise<FileImagePage>
    selectLines(columnId: string, key: string, lineIds: number[]): void
    setImageMode(columnId: string, key: string, mode: ImageDiffMode): void
    setMarkdownView(columnId: string, key: string, view: MarkdownView): void
    /** Shows a test file's tests or its lines; absent where diffs don't show tests. */
    setTestView?(columnId: string, key: string, view: TestView): void
    toggleWrapLines(): void
    toggleWhitespace(columnId: string, key: string): void
    /**
     * Reads every diff again comparing lines without their whitespace, or with it, settling once they have all been read;
     * absent where diffs aren't read.
     */
    toggleIgnoreWhitespace?(): Promise<void>
}

export type { NoteAction } from "./diff-patch"

/**
 * Something said about a file's diff, such as a comment on one of its lines. It shows in a row under the line it is
 * about, and above the diff where the diff draws no such line: for one about the whole file, for a line the diff
 * folds away until that line is shown, and for a diff showing something other than its lines.
 */
export interface DiffNote {
    id: string
    /** The line it is about on `side`, the new file's or the old one's; with neither, it is about the file. */
    line?: number
    side?: "old" | "new"
    /** What it shows, told whether it sits under its line. */
    content(placed: boolean): ReactNode
}

interface DiffProps {
    columnId: string
    /** The diff's key in its column. */
    id: string
    diff: DiffState
    controller: DiffController
}

/** What a diff's controls change: how it shows, which a view of diffs that reads nothing itself can keep too. */
export type DiffDisplay = Pick<
    DiffController,
    "subscribe" | "snapshot" | "setImageMode" | "setMarkdownView" | "setTestView" | "toggleWrapLines" | "toggleWhitespace" | "toggleIgnoreWhitespace"
>

interface DiffControlsProps extends Omit<DiffProps, "controller"> {
    controller: DiffDisplay
    /** Whether the diff column shows files whole, which only its toolbars switch. */
    entireFiles?: { shown: boolean; toggle(): void }
    /** Whether a Markdown file's documents can be read to render; they can unless said otherwise. */
    renders?: boolean
}

function useWrapLines(controller: DiffDisplay) {
    return useSyncExternalStore(controller.subscribe, () => controller.snapshot().wrapLines)
}

/**
 * A diff's controls in its file's row: side by side or unified, wrapping every diff's lines, and showing whitespace,
 * with a chevron for ignoring whitespace in every diff where the controller reads diffs. A Markdown file's diff can show
 * the rendered documents instead, where wrapping and whitespace don't apply, and a test file's diff its tests, where
 * the controller shows them; choosing either is remembered for every such diff after.
 */
export function DiffControls({ columnId, id, diff, controller, entireFiles, renders = true }: DiffControlsProps) {
    let { layout, setLayout } = useContext(DiffScopeContext)
    let wrapLines = useWrapLines(controller)
    let ignoreWhitespace = useSyncExternalStore(controller.subscribe, () => controller.snapshot().ignoreWhitespace ?? false)
    let toggleIgnoreWhitespace = controller.toggleIgnoreWhitespace
    let holdRow = useContext(HeldRowContext)
    let controls = useRef<HTMLDivElement>(null)
    let switchLayout = (chosen: DiffLayout) => {
        if (chosen != layout)
            holdPlace(controls.current, () => setLayout(chosen), holdRow)
    }
    let switchIgnoreWhitespace = () => {
        if (toggleIgnoreWhitespace)
            holdPlace(controls.current, toggleIgnoreWhitespace, holdRow, true)
    }
    // Pictures swap the line layouts for their comparison modes; added and deleted ones have nothing to compare.
    if (isImagePath(diff.path)) {
        let mode = diff.imageMode ?? preferredImageMode()
        let comparable = diff.page ? isComparableImage(diff.page.file) : true
        return comparable && (
            <div className="diff-controls">
                <ImageModeToggle mode={mode} onChange={chosen => controller.setImageMode(columnId, id, chosen)} />
            </div>
        )
    }
    // Nothing about how lines show applies to audio players.
    if (isAudioPath(diff.path))
        return null
    let markdown = renders && isMarkdownPath(diff.path)
    let rendered = markdown && isRendered(diff)
    let setTestView = controller.setTestView
    let tests = setTestView != undefined && isTestPath(diff.path)
    let chooseTestView = (view: TestView) => {
        rememberTestView(view)
        setTestView?.(columnId, id, view)
    }
    return (
        <div ref={controls} className="diff-controls">
            <TooltipTrigger>
                <ToggleButton
                    className="icon-button small"
                    aria-label="Side by side"
                    isSelected={layout == "split"}
                    onChange={selected => switchLayout(selected ? "split" : "unified")}
                >
                    <SplitDiffIcon />
                </ToggleButton>
                <Tooltip>Side by side</Tooltip>
            </TooltipTrigger>
            {markdown && (
                <TooltipTrigger>
                    <ToggleButton
                        className="icon-button small"
                        aria-label="Show rendered Markdown"
                        isSelected={rendered}
                        onChange={selected => controller.setMarkdownView(columnId, id, selected ? "rendered" : "source")}
                    >
                        <RenderedMarkdownIcon />
                    </ToggleButton>
                    <Tooltip>Show rendered Markdown</Tooltip>
                </TooltipTrigger>
            )}
            {tests && (
                <TooltipTrigger>
                    <ToggleButton
                        className="icon-button small"
                        aria-label="Show tests"
                        isSelected={showsTests(diff)}
                        onChange={selected => chooseTestView(selected ? "tests" : "source")}
                    >
                        <TestsIcon />
                    </ToggleButton>
                    <Tooltip>Show tests</Tooltip>
                </TooltipTrigger>
            )}
            {entireFiles && (
                <TooltipTrigger>
                    <ToggleButton className="icon-button small" aria-label="Show entire files" isSelected={entireFiles.shown} onChange={entireFiles.toggle}>
                        <EntireFileIcon />
                    </ToggleButton>
                    <Tooltip>Show entire files</Tooltip>
                </TooltipTrigger>
            )}
            {!rendered && (
                <>
                    <TooltipTrigger>
                        <ToggleButton className="icon-button small" aria-label="Wrap lines" isSelected={wrapLines} onChange={controller.toggleWrapLines}>
                            <WrapLinesIcon />
                        </ToggleButton>
                        <Tooltip>Wrap lines</Tooltip>
                    </TooltipTrigger>
                    <span className="whitespace-split">
                        <TooltipTrigger>
                            <ToggleButton
                                className="icon-button small"
                                aria-label="Show whitespace"
                                isSelected={diff.showWhitespace}
                                onChange={() => controller.toggleWhitespace(columnId, id)}
                            >
                                <WhitespaceIcon />
                            </ToggleButton>
                            <Tooltip>Show whitespace</Tooltip>
                        </TooltipTrigger>
                        {toggleIgnoreWhitespace && <IgnoreWhitespaceMenu ignored={ignoreWhitespace} toggle={switchIgnoreWhitespace} />}
                    </span>
                </>
            )}
        </div>
    )
}

/**
 * The chevron beside showing whitespace, as a split button's, with ignoring whitespace in every diff. It is on while
 * ignoring is, since ignoring hides changes in every diff. Choosing closes the menu, so the Escape that would close it
 * can't let go of the place ignoring whitespace holds.
 */
function IgnoreWhitespaceMenu({ ignored, toggle }: { ignored: boolean; toggle(): void }) {
    return (
        <MenuTrigger>
            <TooltipTrigger>
                <AriaButton className="icon-button small whitespace-more" aria-label="Whitespace options" data-selected={ignored || undefined}>
                    <ChevronDownIcon />
                </AriaButton>
                <Tooltip>Whitespace options</Tooltip>
            </TooltipTrigger>
            <Menu
                aria-label="Whitespace options"
                selectionMode="multiple"
                shouldCloseOnSelect
                selectedKeys={ignored ? ["ignore"] : []}
                onSelectionChange={keys => {
                    if ((keys == "all" || keys.has("ignore")) != ignored)
                        toggle()
                }}
            >
                <MenuItem id="ignore">Ignore whitespace</MenuItem>
            </Menu>
        </MenuTrigger>
    )
}

/**
 * Switching layout draws every diff in the column at another height, so the diff whose controls `change` it holds its
 * place: the line or rendered block just under its header stays where it is, whether the header is pinned over the
 * diff or sits above it. A file list moves the rows below a diff only once it has measured the diff's new height, a
 * frame or more later, so the place is held each frame until it stays put, or until the user takes over, and the
 * list keeps the diff's row drawn meanwhile, though it may move far from the view.
 *
 * A change that `reread`s every diff another way, as ignoring whitespace does, draws other lines once each diff's new
 * page arrives, so the line is held by its number in the file, from when that page draws until the change settles
 * and the line stays put. A diff with no line to hold, such as one that differs only in whitespace, holds the top of
 * its panel.
 *
 * A test file's diff holds the line in the open test under its header, or else the test's row there.
 *
 * The header is the controls' closest `.file-content`, `.diff-toolbar`, or `.history-row`, with the diff's panel
 * beside it, and the row a list keeps drawn is the closest with `data-row-key`.
 */
function holdPlace(controls: Element | null, change: () => unknown, holdRow?: (key: string) => () => void, reread = false) {
    // The controls sit in the diff's header (its file's row, its toolbar in a diff column, or its history entry's row),
    // beside its panel.
    let header = controls?.closest(".file-content, .diff-toolbar, .history-row")
    let panel = header?.parentElement?.querySelector(".diff-panel")
    let y = header?.getBoundingClientRect().bottom ?? 0
    let tests = panel?.querySelector(".test-diff")
    let lines = panel?.querySelector(".pierre-diff")
    // A note's text renders as a document of its own, which isn't the diff's.
    let markdown = panel?.querySelector(".markdown-diff:not([data-document])")
    let restore: (() => number | undefined) | undefined = reread
        ? (tests ? holdTest(tests, y, true) : lines ? holdReadLine(lines, y) : markdown ? holdBlock(markdown, y) : undefined)
            ?? (panel ? holdTop(panel) : undefined)
        : tests
        ? holdTest(tests, y, false)
        : lines
        ? holdLine(lines, y)
        : markdown
        ? holdBlock(markdown, y)
        : undefined
    if (!restore) {
        void change()
        return
    }
    let held = new AbortController()
    let key = header?.closest<HTMLElement>("[data-row-key]")?.dataset.rowKey
    if (key != undefined && holdRow)
        held.signal.addEventListener("abort", holdRow(key))
    let settled = false
    void Promise.resolve(change()).finally(() => settled = true)
    let still = 0
    let frames = 0
    let frame = requestAnimationFrame(function hold() {
        let moved = restore()
        still = moved != undefined && Math.abs(moved) < 1 ? still + 1 : 0
        if ((!settled || still < settledFrames) && ++frames < (reread ? rereadFrames : heldFrames))
            frame = requestAnimationFrame(hold)
        else
            held.abort()
    })
    for (let type of ["wheel", "pointerdown", "keydown"]) {
        addEventListener(type, () => {
            cancelAnimationFrame(frame)
            held.abort()
        }, { capture: true, passive: true, signal: held.signal })
    }
}

// Keeps a diff's panel where it is in its column.
function holdTop(panel: Element) {
    let top = panel.getBoundingClientRect().top
    return () => {
        let scroller = panel.parentElement
        while (scroller && !["auto", "scroll", "overlay"].includes(getComputedStyle(scroller).overflowY))
            scroller = scroller.parentElement
        if (!scroller || !panel.isConnected)
            return 0
        let from = scroller.scrollTop
        scroller.scrollTop += panel.getBoundingClientRect().top - top
        return scroller.scrollTop - from
    }
}

// A place held after a switch of layout is let go once it has stayed put this many frames, or after the most; one held
// while diffs are read again waits longer for them.
let settledFrames = 4
let heldFrames = 60
let rereadFrames = 600

/** How a changed picture compares: its versions side by side, or stacked to swipe, fade, or difference. */
export function ImageModeToggle({ mode, onChange }: { mode: ImageDiffMode; onChange(mode: ImageDiffMode): void }) {
    return (
        <div className="diff-layout-toggle" role="group" aria-label="Image comparison mode">
            {imageModes.map(choice => (
                <TooltipTrigger key={choice.mode}>
                    <ToggleButton
                        className="icon-button small"
                        aria-label={choice.label}
                        isSelected={mode == choice.mode}
                        onChange={() => onChange(choice.mode)}
                    >
                        <ImageModeIcon mode={choice.mode} />
                    </ToggleButton>
                    <Tooltip>{choice.label}</Tooltip>
                </TooltipTrigger>
            ))}
        </div>
    )
}

interface DiffPanelProps extends DiffProps {
    ref?: Ref<HTMLElement>
    /** Whether its lines can be chosen; a page whose lines can be chosen elsewhere is drawn without the choice. */
    selectable: boolean
    /** Opens a line's menu where it was right-clicked, given the line's number in the file as it is now. */
    lineMenu?: DiffLinesProps["lineMenu"]
    noteAction?: NoteAction
    /** Shown first, such as a choice of which side of a change to show. */
    views?: ReactNode
    /** What is said about the file, among its lines. */
    notes?: DiffNote[]
    /** Shown under the page's lines, such as what the chosen lines can do. */
    children?: ReactNode
}

/**
 * A file's diff under its row: its lines, a picture's or an audio file's versions, a Markdown document's, or a test file's tests, with the
 * diff's notices, a failed read's retry, the next page, and the progress of a read.
 */
export function DiffPanel({ ref, columnId, id, diff, controller, selectable, lineMenu, noteAction, views, notes, children }: DiffPanelProps) {
    let { layout } = useContext(DiffScopeContext)
    let wrapLines = useWrapLines(controller)
    let page = diff.page && !selectable ? { ...diff.page, selectable: false } : diff.page
    let unchanged = page?.file.status == "unchanged"
    let image = page != undefined && !unchanged && isImagePath(page.file.path)
    let audio = page != undefined && !unchanged && isAudioPath(page.file.path)
    let lineless = image || audio
    let markdown = page != undefined && isMarkdownPath(page.file.path) && isRendered(diff)
    // A diff without changed lines, as a rename alone is, has no tests to compare.
    let tests = page != undefined && controller.setTestView != undefined && isTestPath(page.file.path) && showsTests(diff)
        && page.lines.some(line => line.kind == "addition" || line.kind == "deletion")
    let summary = page ? visibleSummary(page) : []
    let selection = selectable ? diff.selection : undefined
    let path = diff.page?.file.path
    let patch = usePatchLines(diff.page, !!noteAction && !lineless && !markdown, controller.readPatchLines)
    let lineNoteAction = useMemo<LineNoteAction | undefined>(
        () =>
            noteAction && patch && path != undefined
                ? {
                    accepts: (side, line) => hasPatchLine(patch, side, line),
                    add: (side, line, code) => noteAction({ path, side, line, code }),
                }
                : undefined,
        [noteAction, patch, path],
    )
    let lineProps = {
        layout,
        wrap: wrapLines,
        showWhitespace: diff.showWhitespace,
        selected: selection?.lineIds ?? [],
        select(lineIds: number[]) {
            if (selectable)
                controller.selectLines(columnId, id, lineIds)
        },
        readContext: controller.readContext,
        lineMenu,
    }
    // The lines know which of them are drawn once they are: a line a gap folds away gets its row when the gap opens.
    let [drawn, setDrawn] = useState<string[]>()
    let { rows, apart } = placeNotes(notes ?? [], page && !unchanged && !lineless && !markdown && !tests ? page : undefined, drawn)
    return (
        <section ref={ref} className="diff-panel" aria-label={`Diff for ${diff.path}`}>
            {views}
            {diff.notice && <p className="diff-message" role="status">{diff.notice}</p>}
            {diff.error && (
                <p className="diff-message" role="alert">
                    {diff.error} <Button variant="quiet" onPress={() => controller.readDiff(columnId, id)}>Retry diff</Button>
                </p>
            )}
            {(page || diff.error) && apart.length > 0 && (
                <div className="diff-notes" data-apart>
                    {apart.map(note => <Fragment key={note.id}>{note.content(false)}</Fragment>)}
                </div>
            )}
            {page && (
                <>
                    {summary.map(text => <p key={text} className="diff-summary">{text}</p>)}
                    {/* A rendered document can still change where its source changed only in whitespace, as a line break does. */}
                    {!lineless && !(markdown && page.ignoreWhitespace) && page.lines.length == 0 && page.summary.length == 0 && (
                        <p className="diff-message">{page.ignoreWhitespace ? "No difference except whitespace." : "No net content difference in this view."}</p>
                    )}
                    {image
                        ? <ImageDiff key={imageKey(page)} page={page} mode={diff.imageMode ?? preferredImageMode()} read={controller.readImage} />
                        : audio
                        ? <AudioDiff key={imageKey(page)} page={page} read={controller.readImage} />
                        : markdown
                        ? <MarkdownDiff page={page} layout={layout} reader={controller} />
                        : tests
                        ? <TestDiff {...lineProps} page={page} noteAction={lineNoteAction} showLines={() => controller.setTestView?.(columnId, id, "source")} />
                        : (
                            <DiffLines
                                {...lineProps}
                                page={page}
                                noteAction={lineNoteAction}
                                annotations={rows.length ? rows : undefined}
                                onAnnotationsPlaced={setDrawn}
                            />
                        )}
                    {children}
                    {page.nextOffset != undefined && (
                        <Button variant="quiet" isDisabled={diff.loading} onPress={() => controller.readDiff(columnId, id, true)}>Load more</Button>
                    )}
                </>
            )}
            {diff.loading && (
                <p className="diff-progress" role="status">
                    Reading diff… <Button variant="quiet" onPress={() => controller.cancelDiff(columnId, id)}>Cancel</Button>
                </p>
            )}
        </section>
    )
}

/**
 * Line ranges in the original `--unified=3` patch for a reviewable diff. A complete compact diff already is that
 * patch; whole-file, ignore-whitespace, and multi-page diffs read the ranges once per file.
 */
function usePatchLines(page: FileDiffPage | undefined, active: boolean, read?: DiffController["readPatchLines"]) {
    let needsRead = active && !!page && page.file.status != "unchanged" && (!!page.entireFile || !!page.ignoreWhitespace || page.nextOffset != undefined)
    let key = needsRead && page?.source.kind == "comparison"
        ? `${page.source.fromObjectId}:${page.source.toObjectId}:${page.file.oldPath ?? ""}:${page.file.path}`
        : undefined
    let [loaded, setLoaded] = useState<{ key: string; patch: PatchLines }>()
    let current = useEffectEvent(() => ({ page, read }))
    useEffect(() => {
        if (!key)
            return
        let { page, read } = current()
        if (!page || !read)
            return
        let controller = new AbortController()
        void read(page, controller.signal)
            .then(patch => {
                if (!controller.signal.aborted)
                    setLoaded({ key, patch })
            })
            .catch(() => {})
        return () => controller.abort()
    }, [key])
    if (!active || !page || page.file.status == "unchanged")
        return undefined
    if (!needsRead)
        return patchLinesFromDiff(page.lines)
    return key != undefined && loaded?.key == key ? loaded.patch : undefined
}

/**
 * Where each note shows: in the row under its line, which the notes on one line share, or apart from the lines while
 * its line isn't drawn. `page` is the page whose lines are drawn, and `drawn` the rows its lines last said they have,
 * by their slots; until they say, a line of the page's hunks counts as drawn. Every note about a line has a row to
 * show in, so the lines can say when it's drawn.
 */
function placeNotes(notes: DiffNote[], page?: FileDiffPage, drawn?: string[]) {
    let lines = new Map<string, DiffAnnotation & { notes: DiffNote[] }>()
    let apart: DiffNote[] = []
    for (let note of notes) {
        let { line, side } = note
        if (!page?.lines.length || line == undefined || side == undefined) {
            apart.push(note)
            continue
        }
        let row = lines.get(`${side}:${line}`) ?? { side: side == "old" ? "deletions" as const : "additions" as const, lineNumber: line, notes: [] }
        lines.set(`${side}:${line}`, row)
        row.notes.push(note)
    }
    let rows = [...lines.values()].map(({ notes, ...row }) => {
        let placed = drawn ? drawn.includes(annotationSlot(row)) : rowOf(notes[0]!, page) >= 0
        if (!placed)
            apart.push(...notes)
        return {
            ...row,
            content: placed && <div className="diff-notes">{notes.map(note => <Fragment key={note.id}>{note.content(true)}</Fragment>)}</div>,
        }
    })
    return { rows, apart }
}

/** Which of `page`'s lines a note is about, or -1 where it draws no such line. */
function rowOf({ line, side }: DiffNote, page?: FileDiffPage) {
    if (!page || page.file.status == "unchanged" || line == undefined || side == undefined)
        return -1
    return page.lines.findIndex(drawn =>
        side == "old"
            ? drawn.oldLine == line && (drawn.kind == "deletion" || drawn.kind == "context")
            : drawn.newLine == line && (drawn.kind == "addition" || drawn.kind == "context")
    )
}

/** A file's notes in the order its diff shows them: those apart from its lines as they come, then the others down its lines. */
export function notesInOrder(notes: DiffNote[], page?: FileDiffPage) {
    let rows = new Map(notes.map(note => [note, rowOf(note, page)]))
    return [...notes].sort((a, b) => rows.get(a)! - rows.get(b)!)
}

function isRendered(diff: DiffState) {
    return (diff.markdownView ?? preferredMarkdownView()) == "rendered"
}

function showsTests(diff: DiffState) {
    return (diff.testView ?? preferredTestView()) == "tests"
}

/** Wraps a diff so presses, clicks, and text selection inside it stay out of the row it sits in. */
export function DiffRegion({ children }: { children: ReactNode }) {
    let stop = (event: { stopPropagation(): void }) => event.stopPropagation()
    return (
        <div className="file-diff" onPointerDown={stop} onPointerUp={stop} onMouseDown={stop} onClick={stop} onDoubleClick={stop}>
            {children}
        </div>
    )
}
