import type { DiffLayout, DiffLine, FileDiffPage } from "@laneway/shared"
import { canUseWASM, createGutterItem, DEFAULT_THEMES, DiffHunksRenderer, type FileDiffLoadedChangedFiles, getFiletypeFromFileName, getHighlighterIfLoaded, getHighlighterOptions, type HighlighterTypes, type Hunk, preloadHighlighter, renderFileWithHighlighter, wrapCoreCSS, wrapThemeCSS } from "@pierre/diffs"
import { expandAllNode } from "../ui/icon-nodes"
import { contextDiff, currentLine, diffLinePosition, drawnRow, visibleDiffLines } from "./diff-context"
import type { DiffLocation } from "./diff-navigation"
import type { LineNoteAction, pierrePatch } from "./diff-patch"
import { lineSide, markSearch } from "./diff-search-marks"
import { createStickyHeaders, type HeaderTarget } from "./sticky-headers"

export interface DiffLinesProps {
    page: FileDiffPage
    layout: DiffLayout
    /** Wraps long lines instead of scrolling them sideways. */
    wrap: boolean
    showWhitespace: boolean
    /** The page's selected line IDs. */
    selected: number[]
    search?: { query: string; active?: DiffLocation }
    select(ids: number[]): void
    /** Reads the whole file around the page, so hidden lines between hunks can be shown. */
    readContext?(page: FileDiffPage, signal: AbortSignal): Promise<FileDiffLoadedChangedFiles>
    /** Opens a line's menu where it was right-clicked, given the line's number in the file as it is now. */
    lineMenu?(line: number, point: { x: number; y: number }, addNote?: () => void): void
    /** Only lines in the original patch offer an action, before File Scripts map deletions to replacements. */
    noteAction?: LineNoteAction
    /**
     * Rows drawn after lines of the diff, each showing what its host puts in the slot `annotationSlot` names, and as
     * tall as that is: what it shows can grow and shrink while it's drawn. One on a line the diff doesn't draw, such
     * as a line a gap between hunks folds away, has no row until the line is drawn.
     */
    annotations?: DiffAnnotation[]
    /** Told the slots of the annotations that have a row, once the lines are drawn and whenever those change. */
    onAnnotationsPlaced?(slots: string[]): void
    /**
     * How a gap between hunks shows: by default as the hidden lines, to show once the whole file is read; `counted`
     * says how many there are, with nothing to show; `plain` is a divider alone.
     */
    separators?: "counted" | "plain"
    /** Lines whose numbers are marked: the new file's lines, and the old file's deleted ones. */
    marked?: { new: number[]; old: number[] }
    /**
     * Names in the diff that lead somewhere, underlined and followed when clicked. `line` is the line in the new
     * file that the name is on, or none on the old side.
     */
    links?: { linked(name: string, line?: number): boolean; follow(name: string, line?: number): void }
}

/** A row drawn after a line of the diff, on its new side (`additions`) or its deleted lines' (`deletions`). */
export interface DiffAnnotation {
    side: "additions" | "deletions"
    lineNumber: number
}

/** The slot an annotation's row shows: its host's child with this `slot` attribute. */
export function annotationSlot(annotation: DiffAnnotation) {
    return `annotation-${annotation.side}-${annotation.lineNumber}`
}

/** A drawn line, by its row in the whole file in each layout, and where its top was on screen. */
interface HeldLine {
    unified: number
    split: number
    top: number
}

/** A drawn line, by its number in the file as it is now, the page it was drawn from, and where its top was on screen. */
interface ReadLine {
    page: FileDiffPage
    line: number
    top: number
}

let renderers = new WeakMap<Element, ReturnType<typeof createDiffRenderer>>()

/** The side last pressed or focused inside this diff's shadow root; a bare host has no preferred side. */
export function focusedDiffSide(host: Element) {
    return renderers.get(host)?.focusedSide()
}

/**
 * Notes the line drawn at `y` on screen in the diff drawn into `host`, or the first drawn below it. Once the diff has
 * switched layout, the returned function scrolls the diff's column to put that line back where it was, and returns how
 * far it scrolled.
 */
export function holdLine(host: Element, y: number) {
    let line = renderers.get(host)?.lineAt(y)
    return line && (() => renderers.get(host)?.showLine(line) ?? 0)
}

/**
 * Notes the line drawn at `y` on screen in the diff drawn into `host`, or the first drawn below it, for a diff about to
 * be read again another way, as ignoring whitespace reads it. Once its new page has drawn, the returned function scrolls
 * the diff's column to put that line back where it was, and returns how far it scrolled; until then it returns nothing.
 */
export function holdReadLine(host: Element, y: number) {
    let line = renderers.get(host)?.readLineAt(y)
    return line && (() => renderers.get(host)?.showReadLine(line) ?? 0)
}

// Rendered lines are 24px tall, unless they wrap; only those near the scrolling column's viewport are drawn.
let lineHeight = 24
let renderedLines = 80
// How long a line the eye is drawn to stays marked.
let revealMs = 1800
let noAnnotationRows = { rows: [] as number[], has: new Set<number>(), slots: [] as string[] }

/**
 * Pierre's Highlights, which runs as WebAssembly, tokenizes many times faster than Shiki's regular expressions; Shiki
 * stands in wherever WebAssembly can't compile. A page runs one kind of highlighter, so conflicts use this one too.
 */
export let highlighter: HighlighterTypes = canUseWASM() ? "highlights" : "shiki-js"

interface Language {
    loaded: Promise<void>
    failed?: boolean
}

// Each language's highlighting loads once for every diff. One that fails to load is left to Pierre.
let languages = new Map<string, Language>()

export function loadLanguage(name: string) {
    let language = languages.get(name)
    if (!language) {
        let loading: Language = {
            loaded: preloadHighlighter(getHighlighterOptions(name, { theme: DEFAULT_THEMES, preferredHighlighter: highlighter })).catch(() => {
                loading.failed = true
            }),
        }
        language = loading
        languages.set(name, language)
    }
    return language
}

// Pierre's shadow root takes no page stylesheets, so its rules come from the theme's variables here.
let diffCSS = `:host { --diffs-font-family: var(--font-family-mono); --diffs-font-size: 12px; --diffs-line-height: 24px;
        --diffs-scrollbar-gutter-override: 0px; }
    [data-code] { padding-top: 0; scrollbar-width: none; }
    [data-overflow=wrap] { padding-top: 0; }
    [data-separator=line-info-basic] { height: 24px; }
    [data-content] [data-separator] [data-separator-wrapper] { display: flex; align-items: center; }
    [data-whitespace] { position: relative; }
    [data-whitespace]::before { position: absolute; left: 0; color: var(--text-color-placeholder); pointer-events: none; user-select: none; }
    [data-whitespace=space]::before { content: "·"; }
    [data-whitespace=tab]::before { content: "→"; }
    [data-whitespace=line-ending] { margin-left: .5ch; }
    [data-whitespace=line-ending]::before { position: static; line-height: 0; }
    [data-whitespace=line-ending][data-ending=CR]::before { content: "←"; }
    [data-whitespace=line-ending][data-ending=LF]::before { content: "↓"; }
    [data-whitespace=line-ending][data-ending=CRLF]::before { content: "↵"; }
    .selected { background: var(--diff-selection) !important; }
    [data-gutter] button { all: unset; cursor: pointer; width: 100%; text-align: right; }
    [data-gutter] .add-note { position: relative; }
    [data-gutter] .add-note:is(:hover, :focus-visible, [data-hovered])::before {
        content: "+"; position: absolute; inset: 2px auto auto -5px; width: 19px; text-align: center;
        font: bold 16px/19px var(--font-family); background: var(--tint); color: var(--highlight-foreground); border-radius: var(--radius-sm);
    }
    [data-gutter] button:focus-visible, .expand-context:focus-visible { outline: 2px solid var(--focus-ring-color); }
    .expand-context { all: unset; display: inline-flex; align-items: center; gap: 6px; font: inherit; color: var(--text-color-placeholder);
        cursor: pointer; border-radius: 3px; padding: 0 4px; }
    .expand-context:hover { background: var(--diff-selection); }
    .expand-context:disabled { opacity: .4; cursor: default; }
    .hidden-context { padding: 0 4px; color: var(--text-color-placeholder); }
    .block-headers { position: sticky; height: 0; display: grid; z-index: 4; user-select: none; }
    .block-headers > div { min-width: 0; align-self: start; }
    .block-headers > div:not(:empty) { box-shadow: 0 1px var(--border-color); }
    .block-headers button { all: unset; display: block; width: 100%; height: var(--diffs-line-height); cursor: pointer; overflow: clip; }
    .block-headers button:focus-visible { outline: 2px solid var(--focus-ring-color); outline-offset: -2px; }
    .block-row { pointer-events: none; }
    :host(.block-row) [data-diff] { display: block; padding: 0; }
    :host(.block-row) [data-code] { display: flex; padding: 0; overflow: clip; }
    :host(.block-row) [data-gutter] { flex: none; display: block; box-sizing: border-box; width: var(--block-gutter); }
    :host(.block-row) [data-content] { flex: 1; display: block; overflow: clip; }
    :host(.block-row) [data-line] { white-space: pre; min-width: max-content; left: var(--block-offset); }
    [data-marked] { box-shadow: inset -4px 0 0 var(--diff-mark); color: var(--diff-mark); font-weight: 700; }
    [data-link] { text-decoration: underline dotted; text-decoration-thickness: 1px; text-underline-offset: 3px; cursor: pointer; }
    [data-link]:hover { text-decoration-style: solid; text-decoration-thickness: 1.5px; }
    [data-line-annotation] { grid-column: 1 / -1; }
    [data-revealed] { animation: diff-revealed ${revealMs}ms ease-out; }
    mark[data-search] { background: color-mix(in oklab, var(--diff-mark) 35%, transparent); color: inherit; }
    mark[data-current] { background: var(--highlight-background); color: var(--highlight-foreground); outline: 1px solid var(--text-color); }
    @keyframes diff-revealed { from { background-color: color-mix(in oklab, var(--diff-mark) 35%, transparent); } }`

/**
 * Draws a diff page with Pierre into a shadow root on `host`, only the lines near the scrolling column's viewport,
 * and keeps one scrollbar pinned under the visible diff in step with every pane. Gutter buttons choose lines, and a
 * gap between hunks shows its hidden lines once the whole file is read.
 *
 * It follows the page only while connected. A diff hidden with its repository disconnects, keeping what it drew, so
 * showing the repository again draws nothing it doesn't have to.
 */
export function createDiffRenderer(host: HTMLElement, scrollbar: HTMLElement, initial: DiffLinesProps, onContextError: (message?: string) => void) {
    let props = initial
    // What the diff follows outside its own elements while connected, which disconnecting lets go of.
    let connection: AbortController | undefined
    let shadow = host.attachShadow({ mode: "open" })
    let sheet = new CSSStyleSheet()
    shadow.adoptedStyleSheets = [sheet]
    let viewer = new DiffHunksRenderer(undefined, annotationSlot, () => render(true))
    let scrollbarTrack = scrollbar.firstElementChild as HTMLElement
    let start = 0
    let scrollContainer: HTMLElement | null = null
    let previous: FileDiffPage | undefined
    let diff: ReturnType<typeof pierrePatch>
    let index: Map<string, DiffLine> | undefined
    let contextFiles: FileDiffLoadedChangedFiles | undefined
    let contextRead: AbortController | undefined
    let headers = createStickyHeaders(host, lineHeight, renderHeader, jumpToHeader)
    let rendered = ""
    // What the drawn lines show, other than where they start; empty while a spacer stands in for them.
    let drawn = ""
    let spacer = document.createElement("div")
    // The language it waits for before it can draw.
    let waiting: Language | undefined
    // The measured heights of rows that wrap or have an annotation's row under them, which place the drawn lines. A row
    // never drawn counts as one line, and as two with an annotation, which is a line tall until it's asked for more.
    let heights: number[] = []
    // The rows with an annotation under them, in order, found when their heights are next needed.
    let annotationRows: typeof noAnnotationRows | undefined
    // The annotations' slots its host was last told have a row.
    let placedAnnotations: string | undefined
    // The row the drawn lines start at.
    let drawnFrom = 0
    // The layout the heights were measured in.
    let measuredFor = ""
    // What the rendered lines were last decorated for; decoration is skipped while this holds.
    let decorated = ""
    let horizontalOffset = 0
    let syncedOffsets = new WeakMap<HTMLElement, number>()
    // The line last put back in place after a switch of layout.
    let placed: HeldLine | undefined
    // The annotations Pierre was last given.
    let annotated = ""
    // The line the eye was last drawn to, and when.
    let revealed: { line: number; side: "additions" | "deletions"; at: number } | undefined
    // Scrolling moves the drawn lines only for a diff near the view; the observer notices one coming near.
    let scroll = () => {
        if (near)
            render()
    }
    // Whether the diff is within the viewport's height of the column's view. The observer notices it coming near or
    // going away for any reason, such as the files above it folding, and measures every diff in the column at once
    // after layout, where measuring each here would lay out the column again for each diff.
    let approach: IntersectionObserver | undefined
    let following: AbortController | undefined
    let near = false
    let dark = matchMedia("(prefers-color-scheme: dark)")
    let side: "additions" | "deletions" | undefined
    let focusSide = (event: Event) => {
        let element = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-line], [data-column-number], [data-code]") : null
        side = element ? lineSide(element) : undefined
    }
    shadow.addEventListener("pointerdown", focusSide)
    shadow.addEventListener("focusin", focusSide)

    // Pierre's own pane scrollbars sit under the drawn window of lines, often out of view; the pinned one drives them all.
    shadow.addEventListener("scroll", event => {
        let pane = event.target
        if (pane instanceof HTMLElement && pane.hasAttribute("data-code"))
            syncHorizontal(pane)
    }, { capture: true, passive: true })

    function sourceLine(element: HTMLElement, number: number, includeContext = true) {
        let type = element.dataset.lineType ?? ""
        if (type.includes("deletion"))
            return index?.get(`deletion:${number}`)
        if (type.includes("addition"))
            return index?.get(`addition:${number}`)
        if (includeContext)
            return index?.get(`context:${isOldSide(element) ? "old" : "new"}:${number}`)
    }

    function noteTarget(element: HTMLElement) {
        let number = Number(element.dataset.line ?? element.dataset.columnNumber)
        if (!(number > 0))
            return undefined
        let type = element.dataset.lineType ?? ""
        if (type.includes("deletion")) {
            return {
                side: "old" as const,
                line: number,
                kind: "deletion" as const,
                text: () => index?.get(`deletion:${number}`)?.text ?? diff?.deletionLines[number - 1]?.replace(/\n$/, "") ?? "",
            }
        }
        if (type.includes("addition")) {
            return {
                side: "new" as const,
                line: number,
                kind: "addition" as const,
                text: () => index?.get(`addition:${number}`)?.text ?? diff?.additionLines[number - 1]?.replace(/\n$/, "") ?? "",
            }
        }
        let old = isOldSide(element)
        let source = index?.get(`context:${old ? "old" : "new"}:${number}`)
        let newLine = old ? source?.newLine ?? currentLine(props.page.lines, number) : number
        return {
            side: "new" as const,
            line: newLine,
            kind: "context" as const,
            text: () => source?.text ?? (old ? diff?.deletionLines[number - 1] : diff?.additionLines[newLine - 1])?.replace(/\n$/, "") ?? "",
        }
    }

    // Pierre draws the code and its gutter in separate columns with matching row indices.
    function hoverNote(event: Event) {
        if (!props.noteAction || !(event.target instanceof Element))
            return
        let line = event.target.closest<HTMLElement>("[data-line]")
        if (!line || event instanceof PointerEvent && event.relatedTarget instanceof Node && line.contains(event.relatedTarget))
            return
        let button = line.closest("[data-code]")?.querySelector(`[data-column-number][data-line-index="${line.dataset.lineIndex}"] .add-note`)
        button?.toggleAttribute("data-hovered", event.type == "pointerover")
    }
    shadow.addEventListener("pointerover", hoverNote)
    shadow.addEventListener("pointerout", hoverNote)

    // A right-click on a line or its number opens the line's menu. Pierre redraws its lines, so the root listens for
    // them all, and keeps the click from the menu of a row the diff sits in.
    shadow.addEventListener("contextmenu", event => {
        let element = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-line], [data-column-number]") : null
        let number = Number(element?.dataset.line ?? element?.dataset.columnNumber)
        if (!element || !props.lineMenu || !(event instanceof MouseEvent) || !(number > 0))
            return
        event.preventDefault()
        event.stopPropagation()
        // A deleted line, and any line on the old side, has an old line's number, which is all a deleted file's lines have.
        let moved = isOldSide(element) && props.page.file.status != "deleted"
        let target = props.noteAction && noteTarget(element)
        let addNote = target && props.noteAction?.accepts(target.side, target.line)
            ? () => props.noteAction?.add(target.side, target.line, target.text())
            : undefined
        props.lineMenu(
            moved ? currentLine(props.page.lines, number) : number,
            { x: event.clientX, y: event.clientY },
            addNote,
        )
    })
    // A click on a linked name follows it, unless the pointer was selecting text.
    shadow.addEventListener("click", event => {
        let link = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-link]") : null
        if (!link || !props.links || !(document.getSelection()?.isCollapsed ?? true))
            return
        event.stopPropagation()
        props.links.follow(link.textContent.trim(), newLineOf(link.closest<HTMLElement>("[data-line]")))
    })
    scrollbar.hidden = true
    scrollbar.addEventListener("scroll", () => {
        if (scrollbar.scrollLeft == horizontalOffset)
            return
        horizontalOffset = scrollbar.scrollLeft
        syncHorizontal()
    }, { passive: true })
    // A narrower host changes how far the panes overflow, which only this measurement notices. It measures on the next
    // frame: showing the pinned scrollbar or drawing other lines here resizes the column's file list inside the
    // browser's ResizeObserver loop, which reports it as undelivered notifications.
    let resizeFrame = 0
    let resize = new ResizeObserver(() => {
        cancelAnimationFrame(resizeFrame)
        resizeFrame = requestAnimationFrame(() => {
            render()
            // An annotation that grows or shrinks, as a folded comment does when it opens, resizes itself and at most
            // the host, so its row is fitted and measured here.
            if (drawn && annotated) {
                fitAnnotations()
                measureRows(drawnFrom)
            }
            measureScrollbar()
        })
    })

    // What the annotations show, which are the host's own children. Side by side, both sides of an annotation's row
    // are held as tall as the taller, so one that shrinks resizes nothing but itself, and is watched for that.
    let annotationContents = new Set<Element>()
    function watchAnnotations() {
        let contents = new Set(host.querySelectorAll(":scope > [slot]"))
        for (let content of annotationContents) {
            if (!contents.has(content))
                resize.unobserve(content)
        }
        for (let content of contents) {
            if (!annotationContents.has(content))
                resize.observe(content)
        }
        annotationContents = contents
    }

    function connect() {
        connection = new AbortController()
        dark.addEventListener("change", () => render(), { signal: connection.signal })
        resize.observe(host)
        watchAnnotations()
        // Shown again, it keeps the lines it drew; the observer's first report, which comes after layout, draws others
        // if the diff has moved.
        if (scrollContainer?.isConnected && scrollContainer.contains(host))
            follow(scrollContainer)
        else
            render()
    }

    function disconnect() {
        connection?.abort()
        unfollow()
        resize.disconnect()
        annotationContents = new Set()
        cancelAnimationFrame(resizeFrame)
        contextRead?.abort()
        headers.disconnect()
    }

    function render(force = false) {
        // Follow the actual vertical viewport. The ancestor walk reads computed styles, so it only repeats once
        // the host has moved into another scrolling container.
        if (!scrollContainer?.isConnected || !scrollContainer.contains(host)) {
            let container = host.parentElement
            while (container && !["auto", "scroll", "overlay"].includes(getComputedStyle(container).overflowY))
                container = container.parentElement
            if (container != scrollContainer) {
                scrollContainer = container
                near = false
                // A diff drawn again once it has gone, as when a highlight finishes late, follows nothing.
                if (connection && !connection.signal.aborted)
                    follow(container)
            }
        }
        let { page, layout, wrap } = props
        let annotations = props.annotations?.map(annotationSlot).join(",") ?? ""
        if (measuredFor != `${layout}:${wrap}:${annotations}`) {
            forgetHeights()
            measuredFor = `${layout}:${wrap}:${annotations}`
            watchAnnotations()
        }
        // A diff away from the column's view isn't drawn, nor highlighted, until it nears; nor is one a glide is
        // passing on its way to a chosen file (`data-gliding` on the column), which a scroll event redraws as it slows.
        let shown = !scrollContainer || near && !scrollContainer.hasAttribute("data-gliding")
        if (scrollContainer && near) {
            let offset = scrollContainer.getBoundingClientRect().top + scrollContainer.clientTop - host.getBoundingClientRect().top
            start = Math.max(0, rowAt(offset) - 10)
        }
        if (previous != page) {
            if (previous?.version != page.version || previous?.lines != page.lines) {
                contextRead?.abort()
                contextRead = undefined
                contextFiles = undefined
                index = indexLines(page.lines)
                headers.reset()
                onContextError(undefined)
                viewer.setExpandedHunksMap(new Map())
                forgetHeights()
            }
            diff = contextDiff(page, diff?.isPartial ? undefined : contextFiles)
            previous = page
            rendered = ""
            drawn = ""
        }
        if (!diff) {
            shadow.replaceChildren()
            rendered = ""
            drawn = ""
            return
        }

        let appearance = dark.matches ? "dark" as const : "light" as const
        let total = visibleDiffLines(diff, layout, viewer.getExpandedHunksMap())
        let first = Math.min(start, Math.max(0, total - 60))
        let content = `${layout}:${wrap}:${appearance}:${props.showWhitespace}:${props.separators}:${!!props.noteAction}:${annotations}`
        let key = `${content}:${first}`
        if (!shown)
            headers.disconnect()
        if (!force && rendered == key) {
            decorate()
            if (shown && scrollContainer)
                headers.update(scrollContainer, diff, props.readContext && readContext)
            return
        }
        if (!shown) {
            // Lines drawn for what it still shows stay until it nears; otherwise a spacer holds its place.
            if (force)
                rendered = ""
            if (drawn != content)
                hold(rowsHeight(0, total))
            return
        }

        viewer.setOptions({
            diffStyle: layout,
            themeType: appearance,
            preferredHighlighter: highlighter,
            disableFileHeader: true,
            hunkSeparators: props.separators == "plain" ? "simple" : "line-info-basic",
            collapsedContextThreshold: 0,
            lineDiffType: "char",
            maxLineDiffLength: 10000,
            overflow: wrap ? "wrap" : "scroll",
        })
        // Until its language has loaded, each call to Pierre queues another highlight of the whole diff, which runs even
        // once the diff has gone. So the diff holds its place, and draws once the language loads if it is still near.
        let name = diff.lang ?? getFiletypeFromFileName(diff.name)
        let language = getHighlighterIfLoaded({ theme: DEFAULT_THEMES, lang: name }) ? undefined : loadLanguage(name)
        if (language && !language.failed) {
            if (!drawn)
                hold(rowsHeight(0, total))
            if (waiting != language) {
                let loading = language
                waiting = loading
                void loading.loaded.then(() => {
                    if (waiting == loading) {
                        waiting = undefined
                        render()
                    }
                })
            }
            return
        }
        if (annotated != annotations) {
            viewer.setLineAnnotations(props.annotations ?? [])
            annotated = annotations
        }
        let result = viewer.renderDiff(diff, { startingLine: first, totalLines: renderedLines, bufferBefore: 0, bufferAfter: 0 })
        if (!result) {
            if (!drawn)
                hold(rowsHeight(0, total))
            return
        }
        sheet.replaceSync(wrapCoreCSS("") + wrapThemeCSS(result.themeStyles, appearance) + diffCSS)
        // An annotation can be far taller than the line it counted as while it wasn't drawn, as a comment opened out
        // of view is. So when other lines of the same diff are drawn, the line at the top of the view stays put.
        let top = annotations && drawn == content ? topLine() : undefined
        let before = document.createElement("div")
        before.style.height = `${rowsHeight(0, first)}px`
        let after = document.createElement("div")
        after.style.height = `${rowsHeight(first + renderedLines, total)}px`
        shadow.replaceChildren(headers.element, before, astNode(viewer.renderFullAST(result)), after)

        for (let code of shadow.querySelectorAll<HTMLElement>("[data-code]")) {
            let type = code.hasAttribute("data-deletions") ? "deletions" : code.hasAttribute("data-additions") ? "additions" : "unified"
            let gaps = result.hunkData.filter(gap => gap.type == type)
            for (let column of code.querySelectorAll<HTMLElement>("[data-content], [data-gutter]")) {
                for (let [position, wrapper] of [...column.querySelectorAll<HTMLElement>("[data-separator-wrapper]")].entries()) {
                    let gap = gaps[position]
                    wrapper.dataset.hunkIndex = String(gap?.hunkIndex)
                    wrapper.dataset.hiddenLines = String(gap?.lines ?? 0)
                    wrapper.replaceChildren()
                }
            }
        }

        if (drawn != content)
            headers.clear()
        rendered = key
        drawn = content
        drawnFrom = first
        decorate(true)
        // Lines are drawn again as the column scrolls to them and as their highlighting finishes, so the one the eye
        // was drawn to picks its mark up where it had got to.
        let since = revealed ? performance.now() - revealed.at : revealMs
        if (revealed && since < revealMs)
            mark(lineElement(revealed.line, revealed.side), since)
        else
            revealed = undefined
        if (annotations) {
            fitAnnotations()
            let { slots } = rowsWithAnnotations()
            if (placedAnnotations != slots.join(",")) {
                placedAnnotations = slots.join(",")
                props.onAnnotationsPlaced?.(slots)
            }
        }
        if (wrap || annotations)
            measureRows(first)
        if (top && scrollContainer) {
            let line = [...shadow.querySelectorAll<HTMLElement>("[data-line][data-line-index]")].find(line => lineKey(line) == top.key)
            let moved = line ? line.getBoundingClientRect().top - top.top : 0
            if (Math.abs(moved) >= 1)
                scrollContainer.scrollTop += moved
        }
        measureScrollbar()
        syncHorizontal()
        if (scrollContainer)
            headers.update(scrollContainer, diff, props.readContext && readContext)
    }

    function headerLocation({ line, side }: HeaderTarget): DiffLocation {
        // A deletion can sit in an unchanged block. Unified context appears only on the new side.
        if (props.layout == "unified" && side == "deletions" && !index?.has(`deletion:${line}`)) {
            line = currentLine(props.page.lines, line)
            side = "additions"
        }
        return { path: props.page.file.path, line, side }
    }

    function renderHeader(target: HeaderTarget, pane: HTMLElement) {
        let { line, side } = headerLocation(target)
        let startingLine = rowOf(line, side)
        let result = startingLine == undefined ? undefined : viewer.renderDiff(diff, { startingLine, totalLines: 1, bufferBefore: 0, bufferAfter: 0 })
        let column = props.layout == "unified" ? "unified" as const : side
        let row = result?.[`${column}ContentAST`]?.find(node => node.type == "element" && node.properties["data-line"] != null)
        let number = result?.[`${column}GutterAST`]?.find(node => node.type == "element" && node.properties["data-column-number"] != null)

        let content = document.createElement("div")
        content.dataset.content = ""
        content.append(row ? astNode(row) : foldedHeader(line, target.text))
        let gutter = document.createElement("div")
        gutter.dataset.gutter = ""
        gutter.append(astNode(number ?? createGutterItem("context", line, "")))

        // Share Pierre's theme and pane geometry, but keep duplicate lines out of search, selection and row measurements.
        let wrapper = document.createElement("span")
        wrapper.className = "block-row"
        let root = wrapper.attachShadow({ mode: "open" })
        root.adoptedStyleSheets = [sheet]
        let pre = pane.parentElement!.cloneNode(false)
        let code = pane.cloneNode(false)
        code.appendChild(gutter)
        code.appendChild(content)
        pre.appendChild(code)
        root.append(pre)
        if (index)
            decorateRows(root)
        return wrapper
    }

    // A folded line has no row in Pierre's patch. Highlight just its text without opening the gap.
    function foldedHeader(line: number, text: string) {
        let fileName = props.page.file.path
        let loaded = getHighlighterIfLoaded({ theme: DEFAULT_THEMES, lang: getFiletypeFromFileName(fileName) })
        let highlighted = loaded && renderFileWithHighlighter({ name: fileName, contents: text }, loaded, {
            theme: DEFAULT_THEMES,
            tokenizeMaxLineLength: 1000,
            useTokenTransformer: false,
        }).code[0]
        let context = highlighted ? astNode(highlighted) as HTMLElement : document.createElement("div")
        if (!highlighted)
            context.textContent = text
        context.dataset.line = String(line)
        context.dataset.lineType = "context"
        return context
    }

    function jumpToHeader(target: HeaderTarget, topPx: number) {
        if (!connection || connection.signal.aborted)
            return
        let signal = connection.signal
        void navigate(headerLocation(target), signal, topPx).catch(error => {
            if (!signal.aborted)
                onContextError(error instanceof Error ? error.message : String(error))
        })
    }

    // Follows the column that scrolls the diff: scrolling it moves the drawn lines, and its observer notices the diff
    // coming near its view or going away.
    function follow(container: HTMLElement | null) {
        unfollow()
        if (!container)
            return
        following = new AbortController()
        container.addEventListener("scroll", scroll, { signal: following.signal, passive: true })
        approach = new IntersectionObserver(entries => {
            near = entries.at(-1)?.isIntersecting ?? near
            render()
        }, { root: container, rootMargin: "100% 0px" })
        approach.observe(host)
    }

    function unfollow() {
        following?.abort()
        approach?.disconnect()
        approach = undefined
    }

    // Stands in for undrawn lines at their unwrapped height, without the scrollbar of lines that aren't there.
    function hold(height: number) {
        if (shadow.childNodes.length != 1 || shadow.firstChild != spacer)
            shadow.replaceChildren(spacer)
        let size = `${height}px`
        if (spacer.style.height != size)
            spacer.style.height = size
        rendered = ""
        drawn = ""
        if (!scrollbar.hidden)
            scrollbar.hidden = true
    }

    function lineKey(line: HTMLElement) {
        return `${line.dataset.lineType}:${line.dataset.lineIndex}`
    }

    // The first drawn line that reaches into the column's view, and where it is.
    function topLine() {
        let view = scrollContainer?.getBoundingClientRect().top
        if (view == undefined)
            return undefined
        for (let line of shadow.querySelectorAll<HTMLElement>("[data-line][data-line-index]")) {
            let { top, bottom } = line.getBoundingClientRect()
            if (bottom > view)
                return { key: lineKey(line), top }
        }
        return undefined
    }

    function forgetHeights() {
        heights = []
        annotationRows = undefined
    }

    // The rows annotations sit under. One on a line the diff doesn't draw has no row.
    function rowsWithAnnotations() {
        if (!annotationRows && diff) {
            let placed = (props.annotations ?? []).flatMap(annotation => {
                let { lineNumber, side } = annotation
                // Unified draws an unchanged line once, as the new file's, and Pierre puts its old side's annotation under it.
                let row = props.layout == "unified" && side == "deletions" && !index?.has(`deletion:${lineNumber}`)
                    ? rowOf(currentLine(props.page.lines, lineNumber), "additions")
                    : rowOf(lineNumber, side)
                return row == undefined ? [] : [{ row, slot: annotationSlot(annotation) }]
            })
            let rows = [...new Set(placed.map(({ row }) => row))]
            annotationRows = { rows: rows.sort((a, b) => a - b), has: new Set(rows), slots: placed.map(({ slot }) => slot) }
        }
        return annotationRows ?? noAnnotationRows
    }

    function rowHeight(row: number) {
        return heights[row] ?? (rowsWithAnnotations().has.has(row) ? 2 * lineHeight : lineHeight)
    }

    // Only rows up to the last one measured are walked; past it every row is one line but those with an annotation, so
    // without wrapping or annotations (when nothing is measured) both of these are plain arithmetic.
    function rowAt(offset: number) {
        let row = 0
        let top = 0
        while (row < heights.length && top + rowHeight(row) <= offset)
            top += rowHeight(row++)
        if (row < heights.length)
            return row
        for (let noted of rowsWithAnnotations().rows) {
            if (noted < row)
                continue
            let notedTop = top + (noted - row) * lineHeight
            if (offset < notedTop)
                break
            if (offset < notedTop + 2 * lineHeight)
                return noted
            top = notedTop + 2 * lineHeight
            row = noted + 1
        }
        return row + Math.floor((offset - top) / lineHeight)
    }

    function rowsHeight(from: number, to: number) {
        let height = Math.max(0, to - from) * lineHeight
        for (let row = from; row < Math.min(to, heights.length); row++) {
            if (heights[row] != undefined)
                height += heights[row]! - lineHeight
        }
        for (let noted of rowsWithAnnotations().rows) {
            if (noted >= from && noted < to && heights[noted] == undefined)
                height += lineHeight
        }
        return height
    }

    // Pierre draws an annotation's row in each pane, and its own components fit them with a resize manager this
    // renderer doesn't use. Where lines scroll sideways a pane is as wide as its longest line, so an annotation is
    // given the width the pane shows, which Pierre's rules then hold in place as the pane scrolls. Side by side, the
    // panes lay out apart, so a row is made as tall as the taller side's content, and the lines under it stay level.
    function fitAnnotations() {
        let sides = new Map<string, HTMLElement[]>()
        for (let row of shadow.querySelectorAll<HTMLElement>("[data-line-annotation]"))
            sides.set(row.dataset.lineAnnotation!, [...sides.get(row.dataset.lineAnnotation!) ?? [], row])
        let set = (element: HTMLElement, name: string, value: string) => {
            if (element.style.getPropertyValue(name) != value)
                element.style.setProperty(name, value)
        }
        // The panes are read before any is written, so they lay out once for their widths.
        let panes = [...shadow.querySelectorAll<HTMLElement>("[data-code]")].map(pane => {
            let gutter = pane.querySelector<HTMLElement>("[data-gutter]")?.getBoundingClientRect().width ?? 0
            return { pane, gutter: `${gutter}px`, content: `${Math.max(0, pane.clientWidth - gutter)}px` }
        })
        for (let { pane, gutter, content } of panes) {
            set(pane, "--diffs-column-number-width", gutter)
            set(pane, "--diffs-column-content-width", content)
        }
        if (props.layout != "split")
            return
        // An annotation wraps to its width, so its height is read only once it has that, and the panes lay out again.
        let rows = [...sides.values()].map(row => ({
            row,
            height: `${Math.max(...row.map(side => side.firstElementChild?.getBoundingClientRect().height ?? 0))}px`,
        }))
        for (let { row, height } of rows) {
            for (let side of row)
                set(side, "--diffs-annotation-min-height", height)
        }
    }

    // A wrapped row keeps its height once it scrolls out of the drawn lines, so the lines in view don't shift, and so
    // does a row with an annotation under it, whose height is its line's and its annotation's together. Rows not drawn
    // yet count as one line, or two with an annotation, and rows last drawn at another width keep that height, so
    // scrolling up into either moves the lines below them.
    function measureRows(first: number) {
        let { wrap } = props
        for (let content of shadow.querySelectorAll("[data-content]")) {
            let row = first
            let line = lineHeight
            for (let element of content.children) {
                if (element.hasAttribute("data-content-buffer"))
                    row += Number(element.getAttribute("data-buffer-size"))
                else if (element.hasAttribute("data-line")) {
                    // Both sides of a split row share one grid row, so either side's line measures it. A line that
                    // can't wrap is a line tall, and only wrapped lines are measured.
                    line = wrap ? element.getBoundingClientRect().height : lineHeight
                    if (wrap && line > 0)
                        heights[row] = line
                    row++
                } else if (element.hasAttribute("data-line-annotation") && row > first) {
                    // Both sides of a split row have the annotation's row too, the other side's empty and as tall.
                    heights[row - 1] = (line || lineHeight) + element.getBoundingClientRect().height
                }
            }
        }
    }

    // Finding headers can read the versions without expanding any gaps. Hydrate Pierre's patch only when
    // opening a gap, so reading headers alone never changes the lines or separators on screen.
    async function readContext(signal: AbortSignal) {
        if (contextFiles)
            return contextFiles
        let page = props.page
        let files = await props.readContext!(page, signal)
        signal.throwIfAborted()
        if (props.page.version != page.version || props.page.lines != page.lines)
            throw new Error("The diff changed. Try again.")
        contextFiles = files
        return files
    }

    async function expandContext(position: number, count: number) {
        if (!diff || contextRead || !props.readContext)
            return
        let page = props.page
        let controller = new AbortController()
        contextRead = controller
        onContextError(undefined)
        render(true)
        try {
            if (diff.isPartial) {
                let files = await readContext(controller.signal)
                controller.signal.throwIfAborted()
                diff = contextDiff(page, files)
            }
            // The last gap expands forward from the final hunk; earlier gaps expand from their start.
            viewer.expandHunk(position, "up", count)
            forgetHeights()
        } catch (error) {
            if (!controller.signal.aborted)
                onContextError(error instanceof Error ? error.message : String(error))
        } finally {
            if (contextRead == controller) {
                contextRead = undefined
                render(true)
            }
        }
    }

    function syncHorizontal(source?: HTMLElement) {
        if (source) {
            if (syncedOffsets.get(source) == source.scrollLeft)
                return
            horizontalOffset = source.scrollLeft
        }
        let panes = [...shadow.querySelectorAll<HTMLElement>("[data-code]")]
        for (let pane of panes) {
            pane.scrollLeft = horizontalOffset
            // Remember the clamped offset, so the resulting scroll event can't pull a wider pane back to the narrower one's limit.
            syncedOffsets.set(pane, pane.scrollLeft)
        }
        headers.syncHorizontal(panes)
        if (source != scrollbar)
            scrollbar.scrollLeft = horizontalOffset
    }

    // Runs only when the drawn lines or the host's size change: every write here invalidates layout for the other
    // diffs in the column, which then pay for a reflow on their next measurement.
    function measureScrollbar() {
        if (!drawn)
            return
        let range = Math.max(0, ...[...shadow.querySelectorAll<HTMLElement>("[data-code]")].map(pane => pane.scrollWidth - pane.clientWidth))
        let hidden = range == 0
        if (scrollbar.hidden != hidden)
            scrollbar.hidden = hidden
        // The scrollbar's own range matches the widest pane's.
        let width = `${scrollbar.clientWidth + range}px`
        if (scrollbarTrack.style.width != width)
            scrollbarTrack.style.width = width
        if (scrollbar.scrollLeft != horizontalOffset)
            scrollbar.scrollLeft = horizontalOffset
    }

    function decorate(redrawn = false) {
        let { page, selected } = props
        if (!index)
            return
        // Drawn lines only need decorating again when the selection or marks they show change.
        let marked = props.marked && `${props.marked.new.join(",")}/${props.marked.old.join(",")}`
        let stamp = `${page.selectable}:${selected.join(",")}:${props.showWhitespace}:${!!contextRead}:${marked}:${!!props.links}:${
            JSON.stringify(props.search)
        }`
        if (!redrawn && decorated == stamp)
            return
        if (decorated != stamp)
            headers.clear()
        decorated = stamp
        decorateRows(shadow)

        for (let header of shadow.querySelectorAll<HTMLElement>("[data-separator-wrapper]")) {
            if (header.closest("[data-gutter]"))
                continue
            let position = Number(header.dataset.hunkIndex)
            let count = Number(header.dataset.hiddenLines ?? 0)
            if (count > 0 && props.separators == "counted") {
                if (!header.querySelector(".hidden-context"))
                    header.append(Object.assign(document.createElement("span"), { className: "hidden-context", textContent: hiddenLines(count) }))
            } else if (count > 0) {
                let expand = header.querySelector<HTMLButtonElement>(".expand-context")
                if (!expand) {
                    expand = document.createElement("button")
                    expand.type = "button"
                    expand.className = "expand-context"
                    expand.textContent = hiddenLines(count)
                    expand.setAttribute("aria-label", `Show ${expand.textContent}`)
                    expand.prepend(expandContextIcon())
                    expand.onclick = event => {
                        event.stopPropagation()
                        void expandContext(position, count)
                    }
                    header.append(expand)
                }
                expand.disabled = !!contextRead || !props.readContext
                expand.setAttribute("aria-busy", String(!!contextRead))
            }
        }
    }

    function decorateRows(root: ShadowRoot) {
        let { page, selected } = props
        if (props.showWhitespace)
            markWhitespace(root)
        if (props.marked)
            markLines(root, props.marked)
        if (props.links)
            markLinks(root, props.links)
        markSearch(root, props.search?.query ?? "", props.search?.active)

        let reviewable = root == shadow && !page.selectable && !!props.noteAction
        for (let element of root.querySelectorAll<HTMLElement>("[data-line], [data-column-number]")) {
            let gutter = element.hasAttribute("data-column-number")
            let number = Number(element.dataset.line ?? element.dataset.columnNumber)
            if (gutter && reviewable) {
                let target = noteTarget(element)
                if (!target || !props.noteAction?.accepts(target.side, target.line))
                    continue
                if (!element.querySelector("button")) {
                    let button = document.createElement("button")
                    button.type = "button"
                    button.textContent = String(number)
                    button.className = "add-note"
                    button.setAttribute("aria-label", `Add review comment on ${target.kind} line ${number}`)
                    button.onclick = event => {
                        event.stopPropagation()
                        props.noteAction?.add(target.side, target.line, target.text())
                    }
                    element.replaceChildren(button)
                }
                continue
            }
            let line = sourceLine(element, number, false)
            if (!line)
                continue
            element.classList.toggle("selected", selected.includes(line.id))
            if (!gutter) {
                element.classList.add("diff-line", line.kind)
                element.dataset.lineId = String(line.id)
            } else if (root == shadow && page.selectable) {
                let button = element.querySelector("button")
                if (!button) {
                    button = document.createElement("button")
                    button.type = "button"
                    button.textContent = String(number)
                    button.setAttribute("aria-label", `Select ${line.kind} line ${number}`)
                    button.onclick = event => {
                        event.stopPropagation()
                        props.select([line.id])
                    }
                    element.replaceChildren(button)
                }
                button.setAttribute("aria-pressed", String(selected.includes(line.id)))
            }
        }
    }

    // A line number is marked by its line in the new file, or, on the old side, by the deleted line it is.
    function markLines(root: ShadowRoot, marked: { new: number[]; old: number[] }) {
        let added = new Set(marked.new)
        let deleted = new Set(marked.old)
        for (let element of root.querySelectorAll<HTMLElement>("[data-column-number]")) {
            let number = Number(element.dataset.columnNumber)
            let old = isOldSide(element)
            let kind = element.dataset.lineType ?? ""
            element.toggleAttribute("data-marked", old ? kind.includes("deletion") && deleted.has(number) : added.has(number))
        }
    }

    // Pierre gives each token its own span, so a name is a span holding nothing but text, and marked whitespace, that
    // reads as one. A token can carry the whitespace around it, such as a line's indentation, which the link leaves out.
    function markLinks(root: ShadowRoot, links: NonNullable<DiffLinesProps["links"]>) {
        for (let row of root.querySelectorAll<HTMLElement>("[data-line][data-line-type]")) {
            let line = newLineOf(row)
            for (let span of row.querySelectorAll<HTMLElement>("span:not([data-link])")) {
                let name = span.textContent.trim()
                let token = [...span.children].every(child => child.hasAttribute("data-whitespace"))
                if (!token || !/^[A-Za-z_$][\w$]*$/.test(name) || !links.linked(name, line))
                    continue
                if (span.textContent == name) {
                    span.setAttribute("data-link", "")
                    continue
                }
                let text = [...span.childNodes].find((node): node is Text => node.nodeType == Node.TEXT_NODE && (node as Text).data.includes(name))
                if (!text)
                    continue
                let named = text.splitText(text.data.indexOf(name))
                named.splitText(name.length)
                let link = document.createElement("span")
                link.setAttribute("data-link", "")
                named.replaceWith(link)
                link.append(named)
            }
        }
    }

    // Spaces and tabs become marked spans, and each line ends with a mark for its line ending.
    function markWhitespace(root: ShadowRoot) {
        for (let line of root.querySelectorAll<HTMLElement>("[data-line]")) {
            let walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
            let whitespace: Text[] = []
            while (walker.nextNode()) {
                let node = walker.currentNode as Text
                if (/[ \t]/.test(node.data) && !node.parentElement?.closest("[data-whitespace]"))
                    whitespace.push(node)
            }
            for (let node of whitespace) {
                node.replaceWith(
                    ...node.data.split(/([ \t])/).map(text => {
                        if (text != " " && text != "\t")
                            return document.createTextNode(text)
                        let marker = document.createElement("span")
                        marker.dataset.whitespace = text == "\t" ? "tab" : "space"
                        marker.textContent = text
                        return marker
                    }),
                )
            }
            let number = Number(line.dataset.line)
            let text = sourceLine(line, number)?.text
            if (text == undefined && diff && !diff.isPartial)
                text = (isOldSide(line) ? diff.deletionLines : diff.additionLines)[number - 1]?.replace(/\n$/, "")
            let ending = `${text?.endsWith("\r") ? "CR" : ""}${line.nextElementSibling?.hasAttribute("data-no-newline") ? "" : "LF"}`
            if (ending && !line.querySelector("[data-whitespace=line-ending]")) {
                let marker = document.createElement("span")
                marker.dataset.whitespace = "line-ending"
                marker.dataset.ending = ending
                marker.setAttribute("aria-hidden", "true")
                marker.title = ending
                // Highlighted lines keep their newline text; the mark goes before it to stay on the same row.
                let texts = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
                let last: Text | undefined
                while (texts.nextNode()) {
                    if (texts.currentNode.textContent)
                        last = texts.currentNode as Text
                }
                let suffix = last?.data.match(/[\r\n]+$/)
                if (last && suffix)
                    last.parentNode!.insertBefore(marker, last.splitText(last.length - suffix[0].length))
                else
                    line.append(marker)
            }
        }
    }

    function lineAt(y: number) {
        let held: HeldLine | undefined
        for (let line of shadow.querySelectorAll<HTMLElement>("[data-line][data-line-index]")) {
            let { top, bottom } = line.getBoundingClientRect()
            if (bottom > y && bottom > top && (!held || top < held.top)) {
                let [unified = 0, split = 0] = line.dataset.lineIndex!.split(",").map(Number)
                held = { unified, split, top }
            }
        }
        // A side by side row holds a deletion and an addition, so a line just put back there is held again, and
        // switching back returns to it rather than to its row's deletion.
        let split = props.layout == "split"
        if (held && placed && (split ? placed.split == held.split : placed.unified == held.unified) && Math.abs(placed.top - held.top) < 1)
            return placed
        return held
    }

    // Scrolls the column to put the line back where it was, and returns how far. Lines are drawn only near the view, so
    // a line that isn't drawn is scrolled to by its row first, then by where it's drawn.
    function showLine(line: HeldLine) {
        if (!diff || !scrollContainer)
            return 0
        placed = line
        let split = props.layout == "split"
        let index = split ? line.split : line.unified
        let row = drawnRow(diff, props.layout, viewer.getExpandedHunksMap(), index)
        let from = scrollContainer.scrollTop
        for (let attempt = 0; attempt < 4; attempt++) {
            render()
            let drawnLine = [...shadow.querySelectorAll<HTMLElement>("[data-line][data-line-index]")]
                .find(element => Number(element.dataset.lineIndex!.split(",")[split ? 1 : 0]) == index)
            let top = drawnLine?.getBoundingClientRect().top ?? host.getBoundingClientRect().top + rowsHeight(0, row)
            if (Math.abs(top - line.top) < 1)
                break
            scrollContainer.scrollTop += top - line.top
        }
        return scrollContainer.scrollTop - from
    }

    // A row's line by its number in the file as it is now, which a page read another way still has: a deleted line's is
    // the added line's a split diff draws beside it.
    function readLineAt(y: number): ReadLine | undefined {
        let found: { row: HTMLElement; top: number } | undefined
        for (let row of shadow.querySelectorAll<HTMLElement>("[data-line][data-line-type]")) {
            let { top, bottom } = row.getBoundingClientRect()
            if (bottom > y && bottom > top && (!found || top < found.top))
                found = { row, top }
        }
        if (!found)
            return undefined
        let number = Number(found.row.dataset.line)
        let moved = isOldSide(found.row) && props.page.file.status != "deleted"
        return { page: props.page, line: moved ? currentLine(props.page.lines, number) : number, top: found.top }
    }

    // Scrolls the column to put a line back where it was once the page it was held on has given way to another, and
    // returns how far. A line the new page folds away gives way to the first line drawn after it; a page with no lines
    // to draw puts the top of its panel, where it says so, where the line was.
    function showReadLine(held: ReadLine) {
        if (props.page == held.page)
            return undefined
        if (!scrollContainer)
            return 0
        // A deleted file's lines are numbered only on its old side.
        let side = props.page.file.status == "deleted" ? "deletions" as const : "additions" as const
        let target = diff && drawnLineFor(held.line, side)
        let row = target == undefined ? undefined : rowOf(target, side)
        let from = scrollContainer.scrollTop
        for (let attempt = 0; attempt < 4; attempt++) {
            render()
            let element = target == undefined
                ? undefined
                : [...shadow.querySelectorAll<HTMLElement>(`[data-line="${target}"][data-line-type]`)]
                    .find(candidate => isOldSide(candidate) == (side == "deletions"))
            let top = element?.getBoundingClientRect().top
                ?? (row == undefined
                    ? (host.closest(".diff-panel") ?? host).getBoundingClientRect().top
                    : host.getBoundingClientRect().top + rowsHeight(0, row))
            if (Math.abs(top - held.top) < 1)
                break
            scrollContainer.scrollTop += top - held.top
        }
        return scrollContainer.scrollTop - from
    }

    // The line of the file that the diff draws where `line` is, on one side: itself, or where it's folded away, the
    // first line of the next hunk, or the last line of the last.
    function drawnLineFor(line: number, side: "additions" | "deletions") {
        if (!diff || rowOf(line, side) != undefined)
            return line
        let start = (hunk: Hunk) => side == "additions" ? hunk.additionStart : hunk.deletionStart
        let count = (hunk: Hunk) => side == "additions" ? hunk.additionCount : hunk.deletionCount
        let next = diff.hunks.find(hunk => count(hunk) > 0 && start(hunk) > line)
        let last = diff.hunks.findLast(hunk => count(hunk) > 0)
        return next ? start(next) : last ? start(last) + count(last) - 1 : undefined
    }

    // Draws a line at the clicked header's position or in the middle of the view, returning the row it's drawn in. A line
    // that isn't drawn is scrolled toward by its row, counted from the page, then found where it's drawn.
    function reveal(line: number, side: "additions" | "deletions", topPx?: number) {
        near = true
        let find = () => lineElement(line, side)
        for (let attempt = 0; attempt < 4; attempt++) {
            render()
            let element = find()
            if (element) {
                if (topPx != undefined && scrollContainer) {
                    let distancePx = Math.floor(element.getBoundingClientRect().top - topPx)
                    let previousTopPx = scrollContainer.scrollTop
                    scrollContainer.scrollTop += distancePx
                    if (scrollContainer.scrollTop == previousTopPx)
                        return element
                    continue
                }
                element.scrollIntoView({ block: "center" })
                // The lines the scroll brings in are drawn and, where they wrap, measured, which moves this one: it is
                // put in the middle again among them.
                let top = element.getBoundingClientRect().top
                render()
                let settled = find() ?? element
                if (attempt < 3 && Math.abs(settled.getBoundingClientRect().top - top) >= 1)
                    continue
                revealed = { line, side, at: performance.now() }
                mark(settled)
                return settled
            }
            let row = rowOf(line, side)
            if (!scrollContainer || row == undefined)
                return undefined
            let view = scrollContainer.getBoundingClientRect()
            scrollContainer.scrollTop += host.getBoundingClientRect().top + rowsHeight(0, row) - (topPx ?? view.top + view.height / 2)
        }
        return find()
    }

    function lineElement(line: number, side: "additions" | "deletions") {
        return [...shadow.querySelectorAll<HTMLElement>(`[data-line="${line}"][data-line-type]`)].find(element => isOldSide(element) == (side == "deletions"))
    }

    // Starts the animation that draws the eye to a row, or carries it on from `sinceMs` in.
    function mark(element: HTMLElement | undefined, sinceMs = 0) {
        if (!element)
            return
        element.removeAttribute("data-revealed")
        void element.offsetWidth
        element.style.animationDelay = `${-sinceMs}ms`
        element.setAttribute("data-revealed", "")
    }

    // Pierre's row mapping accounts for split replacements, expanded context, and different old/new line numbers.
    function rowOf(line: number, side: "additions" | "deletions") {
        if (!diff)
            return undefined
        let position = diffLinePosition(diff, props.layout, line, side)
        let expanded = viewer.getExpandedHunksMap()
        let gap = position?.gap
        let region = gap && expanded.get(gap.position)
        let hidden = gap && gap.offset >= (region?.fromStart ?? 0) && gap.offset < gap.count - (region?.fromEnd ?? 0)
        return position && !hidden ? drawnRow(diff, props.layout, expanded, position.index) : undefined
    }

    async function navigate(location: DiffLocation, signal: AbortSignal, topPx?: number) {
        let page = props.page
        render()
        // Unified draws an unchanged line once, as the new file's, so a place on its old side is the line it became.
        if (props.layout == "unified" && location.side == "deletions" && !index?.has(`deletion:${location.line}`))
            location = { ...location, line: currentLine(page.lines, location.line), side: "additions" }
        if (rowOf(location.line, location.side) == undefined && props.readContext && diff?.isPartial) {
            let files = await readContext(signal)
            signal.throwIfAborted()
            diff = contextDiff(page, files)
        }
        signal.throwIfAborted()
        if (diff && !diff.isPartial && rowOf(location.line, location.side) == undefined) {
            let lines = location.side == "additions" ? diff.additionLines : diff.deletionLines
            if (location.line > lines.length)
                throw new Error(`Line ${location.line} is outside this file's ${location.side == "additions" ? "new" : "old"} side (${lines.length} lines).`)
            let gap = diffLinePosition(diff, props.layout, location.line, location.side)?.gap
            if (gap)
                viewer.expandHunk(gap.position, "up", gap.count)
            forgetHeights()
            rendered = ""
        }
        near = true
        render()
        await waiting?.loaded
        signal.throwIfAborted()
        let element = reveal(location.line, location.side, topPx)
        if (!element)
            throw new Error(`Line ${location.line} is not available on this file's ${location.side == "additions" ? "new" : "old"} side.`)
        let match = element.querySelector<HTMLElement>("mark[data-current]")
        if (topPx == undefined)
            match?.scrollIntoView({ block: "nearest", inline: "nearest" })
        side = location.side
        return element
    }

    let renderer = {
        update(next: DiffLinesProps) {
            // The same props come again as the diff shows again, or just after it first draws.
            if (next == props)
                return
            props = next
            render()
        },
        connect,
        disconnect,
        lineAt,
        showLine,
        readLineAt,
        showReadLine,
        reveal,
        navigate,
        focusedSide: () => side,
    }
    renderers.set(host, renderer)
    return renderer
}

// Built imperatively because Pierre owns this part of the page; it draws the expand-all icon.
function expandContextIcon() {
    let namespace = "http://www.w3.org/2000/svg"
    let icon = document.createElementNS(namespace, "svg")
    let attributes = {
        "aria-hidden": "true",
        width: "16",
        height: "16",
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "2.25",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
    }
    for (let [name, value] of Object.entries(attributes))
        icon.setAttribute(name, value)
    for (let [tag, shapeAttributes] of expandAllNode) {
        let shape = document.createElementNS(namespace, tag)
        for (let [name, value] of Object.entries(shapeAttributes))
            shape.setAttribute(name, String(value))
        icon.append(shape)
    }
    return icon
}

/** Whether a drawn line or its number is the old file's: a deleted line, or any line in a split diff's old pane. */
function isOldSide(element: HTMLElement) {
    return lineSide(element) == "deletions"
}

/** A drawn row's line in the new file, or none for a row on the old side. */
function newLineOf(row: HTMLElement | null) {
    return row && !isOldSide(row) ? Number(row.dataset.line) || undefined : undefined
}

function hiddenLines(count: number) {
    return `${count} hidden ${count == 1 ? "line" : "lines"}`
}

/** Build once per page so decorating rendered lines never scans the whole page. */
function indexLines(rows: DiffLine[]) {
    let lines = new Map<string, DiffLine>()
    let record = (key: string, line: DiffLine) => {
        if (!lines.has(key))
            lines.set(key, line)
    }
    for (let line of rows) {
        if (line.kind == "addition")
            record(`addition:${line.newLine}`, line)
        else if (line.kind == "deletion")
            record(`deletion:${line.oldLine}`, line)
        else if (line.kind == "context") {
            record(`context:old:${line.oldLine}`, line)
            record(`context:new:${line.newLine ?? line.oldLine}`, line)
        }
    }
    return lines
}

// Pierre's HAST goes in through DOM and CSSOM calls: the strict Content Security Policy rejects style attributes
// and style elements written as markup.
function astNode(node: ReturnType<DiffHunksRenderer["renderFullAST"]>["children"][number]): Node {
    if (node.type == "text")
        return document.createTextNode(node.value)
    if (node.type == "comment")
        return document.createComment(node.value)
    let element = document.createElement(node.tagName)
    for (let [key, value] of Object.entries(node.properties)) {
        if (value == null || value === false)
            continue
        if (key == "style")
            element.style.cssText = String(value)
        else
            element.setAttribute(key == "className" ? "class" : key, Array.isArray(value) ? value.join(" ") : value === true ? "" : String(value))
    }
    element.append(...node.children.map(astNode))
    return element
}
