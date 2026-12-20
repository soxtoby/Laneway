import type { DiffLayout, FileDiffPage, FileImagePage } from "@laneway/shared"
import { ChevronDownIcon, EntireFileIcon, ImageModeIcon, RenderedMarkdownIcon, SplitDiffIcon, TestsIcon, WhitespaceIcon, WrapLinesIcon } from "@laneway/ui/icons"
import { Button } from "@laneway/ui/kit/Button"
import { Menu, MenuItem, MenuTrigger } from "@laneway/ui/kit/Menu"
import { Tooltip, TooltipTrigger } from "@laneway/ui/kit/Tooltip"
import type { FileDiffLoadedChangedFiles } from "@pierre/diffs"
import { createContext, type ReactNode, type Ref, useContext, useRef, useSyncExternalStore } from "react"
import { Button as AriaButton, ToggleButton } from "react-aria-components"
import { DiffLines } from "./diff-lines"
import { holdLine, holdReadLine } from "./diff-renderer"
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
 * pages and what they draw besides, a page's whole file, its pictures, or its documents, and keeps how each shows.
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
    let markdown = panel?.querySelector(".markdown-diff")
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
    lineMenu?(line: number, point: { x: number; y: number }): void
    /** Shown first, such as a choice of which side of a change to show. */
    views?: ReactNode
    /** Shown under the page's lines, such as what the chosen lines can do. */
    children?: ReactNode
}

/**
 * A file's diff under its row: its lines, a picture's versions, a Markdown document's, or a test file's tests, with the
 * diff's notices, a failed read's retry, the next page, and the progress of a read.
 */
export function DiffPanel({ ref, columnId, id, diff, controller, selectable, lineMenu, views, children }: DiffPanelProps) {
    let { layout } = useContext(DiffScopeContext)
    let wrapLines = useWrapLines(controller)
    let page = diff.page && !selectable ? { ...diff.page, selectable: false } : diff.page
    let image = page != undefined && isImagePath(page.file.path)
    let markdown = page != undefined && isMarkdownPath(page.file.path) && isRendered(diff)
    // A diff without changed lines, as a rename alone is, has no tests to compare.
    let tests = page != undefined && controller.setTestView != undefined && isTestPath(page.file.path) && showsTests(diff)
        && page.lines.some(line => line.kind == "addition" || line.kind == "deletion")
    let summary = page ? visibleSummary(page) : []
    let selection = selectable ? diff.selection : undefined
    return (
        <section ref={ref} className="diff-panel" aria-label={`Diff for ${diff.path}`}>
            {views}
            {diff.notice && <p className="diff-message" role="status">{diff.notice}</p>}
            {diff.error && (
                <p className="diff-message" role="alert">
                    {diff.error} <Button variant="quiet" onPress={() => controller.readDiff(columnId, id)}>Retry diff</Button>
                </p>
            )}
            {page && (
                <>
                    {summary.map(text => <p key={text} className="diff-summary">{text}</p>)}
                    {/* A rendered document can still change where its source changed only in whitespace, as a line break does. */}
                    {!image && !(markdown && page.ignoreWhitespace) && page.lines.length == 0 && page.summary.length == 0 && (
                        <p className="diff-message">{page.ignoreWhitespace ? "No difference except whitespace." : "No net content difference in this view."}</p>
                    )}
                    {image
                        ? <ImageDiff key={imageKey(page)} page={page} mode={diff.imageMode ?? preferredImageMode()} read={controller.readImage} />
                        : markdown
                        ? <MarkdownDiff page={page} layout={layout} reader={controller} />
                        : tests
                        ? (
                            <TestDiff
                                page={page}
                                layout={layout}
                                wrap={wrapLines}
                                showWhitespace={diff.showWhitespace}
                                selected={selection?.lineIds ?? []}
                                select={lineIds => {
                                    if (selectable)
                                        controller.selectLines(columnId, id, lineIds)
                                }}
                                readContext={controller.readContext}
                                lineMenu={lineMenu}
                                showLines={() => controller.setTestView?.(columnId, id, "source")}
                            />
                        )
                        : (
                            <DiffLines
                                page={page}
                                layout={layout}
                                wrap={wrapLines}
                                showWhitespace={diff.showWhitespace}
                                selected={selection?.lineIds ?? []}
                                readContext={controller.readContext}
                                lineMenu={lineMenu}
                                select={lineIds => {
                                    if (selectable)
                                        controller.selectLines(columnId, id, lineIds)
                                }}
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
