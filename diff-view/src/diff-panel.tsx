import type { DiffLayout, FileDiffPage, FileImagePage } from "@laneway/shared"
import { EntireFileIcon, ImageModeIcon, RenderedMarkdownIcon, SplitDiffIcon, UnifiedDiffIcon, WhitespaceIcon, WrapLinesIcon } from "@laneway/ui/icons"
import { Button } from "@laneway/ui/kit/Button"
import { Tooltip, TooltipTrigger } from "@laneway/ui/kit/Tooltip"
import type { FileDiffLoadedChangedFiles } from "@pierre/diffs"
import { createContext, type ReactNode, type Ref, useContext, useRef, useSyncExternalStore } from "react"
import { ToggleButton } from "react-aria-components"
import { DiffLines } from "./diff-lines"
import { holdLine } from "./diff-renderer"
import { ImageDiff, imageKey } from "./image-diff"
import { type ImageDiffMode, imageModes, isComparableImage, isImagePath, preferredImageMode, visibleSummary } from "./image-files"
import { holdBlock, MarkdownDiff, type MarkdownReader } from "./markdown-diff"
import { isMarkdownPath, type MarkdownView, preferredMarkdownView } from "./markdown-files"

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
    /** The lines chosen in it, by their IDs. */
    selection?: { lineIds: number[] }
}

/**
 * The controller holding the diffs a view shows, each by the column that shows it and its key there. It reads their
 * pages and what they draw besides, a page's whole file, its pictures, or its documents, and keeps how each shows.
 */
export interface DiffController extends MarkdownReader {
    subscribe(listener: () => void): () => void
    /** Whether every diff wraps its long lines. */
    snapshot(): { wrapLines: boolean }
    /** Reads the diff again, or with `more` its next page. */
    readDiff(columnId: string, key: string, more?: boolean): void
    cancelDiff(columnId: string, key: string): void
    /** Reads the whole file around a page, so hidden lines between hunks can be shown. */
    readContext(page: FileDiffPage, signal: AbortSignal): Promise<FileDiffLoadedChangedFiles>
    readImage(page: FileDiffPage, signal: AbortSignal, fetchLfs?: boolean): Promise<FileImagePage>
    selectLines(columnId: string, key: string, lineIds: number[]): void
    setImageMode(columnId: string, key: string, mode: ImageDiffMode): void
    setMarkdownView(columnId: string, key: string, view: MarkdownView): void
    toggleWrapLines(): void
    toggleWhitespace(columnId: string, key: string): void
}

interface DiffProps {
    columnId: string
    /** The diff's key in its column. */
    id: string
    diff: DiffState
    controller: DiffController
}

/** What a diff's controls change: how it shows, which a view of diffs that reads nothing itself can keep too. */
export type DiffDisplay = Pick<DiffController, "subscribe" | "snapshot" | "setImageMode" | "setMarkdownView" | "toggleWrapLines" | "toggleWhitespace">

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
 * A diff's controls in its file's row: unified or side by side, wrapping every diff's lines, and showing whitespace.
 * A Markdown file's diff can show the rendered documents instead, where wrapping and whitespace don't apply.
 */
export function DiffControls({ columnId, id, diff, controller, entireFiles, renders = true }: DiffControlsProps) {
    let { layout, setLayout } = useContext(DiffScopeContext)
    let wrapLines = useWrapLines(controller)
    let holdRow = useContext(HeldRowContext)
    let layoutToggle = useRef<HTMLDivElement>(null)
    let switchLayout = (chosen: DiffLayout) => {
        if (chosen != layout)
            holdPlace(layoutToggle.current, () => setLayout(chosen), holdRow)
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
    return (
        <div className="diff-controls">
            <div ref={layoutToggle} className="diff-layout-toggle" role="group" aria-label="Diff layout">
                <TooltipTrigger>
                    <ToggleButton className="icon-button small" aria-label="Unified" isSelected={layout == "unified"} onChange={() => switchLayout("unified")}>
                        <UnifiedDiffIcon />
                    </ToggleButton>
                    <Tooltip>Unified</Tooltip>
                </TooltipTrigger>
                <TooltipTrigger>
                    <ToggleButton className="icon-button small" aria-label="Side by side" isSelected={layout == "split"} onChange={() => switchLayout("split")}>
                        <SplitDiffIcon />
                    </ToggleButton>
                    <Tooltip>Side by side</Tooltip>
                </TooltipTrigger>
            </div>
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
                </>
            )}
        </div>
    )
}

/**
 * Switching layout draws every diff in the column at another height, so the diff whose controls `change` it holds its
 * place: the line or rendered block just under its header stays where it is, whether the header is pinned over the
 * diff or sits above it. A file list moves the rows below a diff only once it has measured the diff's new height, a
 * frame or more later, so the place is held each frame until it stays put, or until the user takes over, and the
 * list keeps the diff's row drawn meanwhile, though it may move far from the view.
 *
 * The header is the controls' closest `.file-content`, `.diff-toolbar`, or `.history-row`, with the diff's panel
 * beside it, and the row a list keeps drawn is the closest with `data-row-key`.
 */
function holdPlace(controls: Element | null, change: () => void, holdRow?: (key: string) => () => void) {
    // The controls sit in the diff's header (its file's row, its toolbar in a diff column, or its history entry's row),
    // beside its panel.
    let header = controls?.closest(".file-content, .diff-toolbar, .history-row")
    let panel = header?.parentElement?.querySelector(".diff-panel")
    let y = header?.getBoundingClientRect().bottom ?? 0
    let lines = panel?.querySelector(".pierre-diff")
    let markdown = panel?.querySelector(".markdown-diff")
    let restore = lines ? holdLine(lines, y) : markdown ? holdBlock(markdown, y) : undefined
    if (!restore) {
        change()
        return
    }
    let held = new AbortController()
    let key = header?.closest<HTMLElement>("[data-row-key]")?.dataset.rowKey
    if (key != undefined && holdRow)
        held.signal.addEventListener("abort", holdRow(key))
    change()
    let still = 0
    let frames = 0
    let frame = requestAnimationFrame(function hold() {
        still = Math.abs(restore()) < 1 ? still + 1 : 0
        if (still < settledFrames && ++frames < heldFrames)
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

// A place held after a switch of layout is let go once it has stayed put this many frames, or after the most.
let settledFrames = 4
let heldFrames = 60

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
 * A file's diff under its row: its lines, a picture's versions, or a Markdown document's, with the diff's notices, a
 * failed read's retry, the next page, and the progress of a read.
 */
export function DiffPanel({ ref, columnId, id, diff, controller, selectable, lineMenu, views, children }: DiffPanelProps) {
    let { layout } = useContext(DiffScopeContext)
    let wrapLines = useWrapLines(controller)
    let page = diff.page && !selectable ? { ...diff.page, selectable: false } : diff.page
    let image = page != undefined && isImagePath(page.file.path)
    let markdown = page != undefined && isMarkdownPath(page.file.path) && isRendered(diff)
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
                    {!image && page.lines.length == 0 && page.summary.length == 0 && <p className="diff-message">No net content difference in this view.</p>}
                    {image
                        ? <ImageDiff key={imageKey(page)} page={page} mode={diff.imageMode ?? preferredImageMode()} read={controller.readImage} />
                        : markdown
                        ? <MarkdownDiff page={page} layout={layout} reader={controller} />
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

/** Wraps a diff so presses, clicks, and text selection inside it stay out of the row it sits in. */
export function DiffRegion({ children }: { children: ReactNode }) {
    let stop = (event: { stopPropagation(): void }) => event.stopPropagation()
    return (
        <div className="file-diff" onPointerDown={stop} onPointerUp={stop} onMouseDown={stop} onClick={stop} onDoubleClick={stop}>
            {children}
        </div>
    )
}
