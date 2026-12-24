import type { DiffLayout, DiffLine } from "@laneway/shared"
import { currentLine } from "./diff-context"

/** A row drawn after a line of the diff, on its new side (`additions`) or its deleted lines' (`deletions`). */
export interface DiffAnnotation {
    side: "additions" | "deletions"
    lineNumber: number
}

/** The slot an annotation's row shows: its host's child with this `slot` attribute. */
export function annotationSlot(annotation: DiffAnnotation) {
    return `annotation-${annotation.side}-${annotation.lineNumber}`
}

interface AnnotationRows {
    rows: number[]
    has: Set<number>
    slots: string[]
}

let emptyRows: AnnotationRows = { rows: [], has: new Set(), slots: [] }

interface LayoutOptions {
    host: HTMLElement
    shadow: ShadowRoot
    resize: ResizeObserver
    lineHeight: number
    resolve(annotation: DiffAnnotation): number | undefined
}

/**
 * Tracks measured heights of wrapped and annotated rows, fits annotation panes to the visible pane width and shared
 * split height, and reports which annotations currently have a drawn row.
 */
export function createDiffAnnotations({ host, shadow, resize, lineHeight, resolve }: LayoutOptions) {
    // The measured heights of rows that wrap or have an annotation's row under them, which place the drawn lines. A row
    // never drawn counts as one line, and as two with an annotation, which is a line tall until it's asked for more.
    let heights: number[] = []
    // The rows with an annotation under them, in order, found when their heights are next needed.
    let cached: AnnotationRows | undefined
    // The annotations' slots its host was last told have a row.
    let placedSlots: string | undefined
    // What the annotations show, which are the host's own children. Side by side, both sides of an annotation's row
    // are held as tall as the taller, so one that shrinks resizes nothing but itself, and is watched for that.
    let contents = new Set<Element>()

    function resolveAll(annotations?: DiffAnnotation[]) {
        if (!cached) {
            let placed = (annotations ?? []).flatMap(annotation => {
                let row = resolve(annotation)
                return row == undefined ? [] : [{ row, slot: annotationSlot(annotation) }]
            })
            let rows = [...new Set(placed.map(({ row }) => row))].sort((a, b) => a - b)
            cached = { rows, has: new Set(rows), slots: placed.map(({ slot }) => slot) }
        }
        return cached
    }

    function rowHeight(row: number, annotations?: DiffAnnotation[]) {
        return heights[row] ?? (resolveAll(annotations).has.has(row) ? 2 * lineHeight : lineHeight)
    }

    return {
        watch() {
            let next = new Set(host.querySelectorAll(":scope > [slot]"))
            for (let content of contents) {
                if (!next.has(content))
                    resize.unobserve(content)
            }
            for (let content of next) {
                if (!contents.has(content))
                    resize.observe(content)
            }
            contents = next
        },

        unwatch() {
            contents = new Set()
        },

        forget() {
            heights = []
            cached = undefined
        },

        // Only rows up to the last one measured are walked; past it every row is one line but those with an annotation,
        // so without wrapping or annotations (when nothing is measured) both of these are plain arithmetic.
        rowAt(offset: number, annotations?: DiffAnnotation[]) {
            let row = 0
            let top = 0
            while (row < heights.length && top + rowHeight(row, annotations) <= offset)
                top += rowHeight(row++, annotations)
            if (row < heights.length)
                return row
            let notedRows = annotations?.length ? resolveAll(annotations).rows : emptyRows.rows
            for (let noted of notedRows) {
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
        },

        rowsHeight(from: number, to: number, annotations?: DiffAnnotation[]) {
            let height = Math.max(0, to - from) * lineHeight
            for (let row = from; row < Math.min(to, heights.length); row++) {
                if (heights[row] != undefined)
                    height += heights[row]! - lineHeight
            }
            let notedRows = annotations?.length ? resolveAll(annotations).rows : emptyRows.rows
            for (let noted of notedRows) {
                if (noted >= from && noted < to && heights[noted] == undefined)
                    height += lineHeight
            }
            return height
        },

        // Pierre draws an annotation's row in each pane, and its own components fit them with a resize manager this
        // renderer doesn't use. Where lines scroll sideways a pane is as wide as its longest line, so an annotation is
        // given the width the pane shows, which Pierre's rules then hold in place as the pane scrolls. Side by side, the
        // panes lay out apart, so a row is made as tall as the taller side's content, and the lines under it stay level.
        fit(layout: DiffLayout) {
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
            if (layout != "split")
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
        },

        // A wrapped row keeps its height once it scrolls out of the drawn lines, so the lines in view don't shift, and so
        // does a row with an annotation under it, whose height is its line's and its annotation's together. Rows not drawn
        // yet count as one line, or two with an annotation, and rows last drawn at another width keep that height, so
        // scrolling up into either moves the lines below them.
        measure(first: number, wrap: boolean) {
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
        },

        reportPlaced(annotations: DiffAnnotation[] | undefined, onPlaced?: (slots: string[]) => void) {
            let { slots } = resolveAll(annotations)
            let key = slots.join(",")
            if (placedSlots != key) {
                placedSlots = key
                onPlaced?.(slots)
            }
        },
    }
}

/** Unified draws an unchanged line once, as the new file's, and Pierre puts its old side's annotation under it. */
export function annotationTarget(
    annotation: DiffAnnotation,
    layout: DiffLayout,
    lines: DiffLine[],
    hasDeletion: boolean,
): { line: number; side: "additions" | "deletions" } {
    let { lineNumber, side } = annotation
    if (layout == "unified" && side == "deletions" && !hasDeletion)
        return { line: currentLine(lines, lineNumber), side: "additions" }
    return { line: lineNumber, side }
}
