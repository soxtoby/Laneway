import type { FileDiffLoadedChangedFiles, FileDiffMetadata } from "@pierre/diffs"
import { type BlockHeader, blockHeaders, blockLanguage } from "./block-headers"
import type { DiffSide } from "./diff-navigation"
import { lineSide } from "./diff-search-marks"
import type { TestLanguage } from "./test-files"

type Outline = Record<DiffSide, ReturnType<typeof blockHeaders>>
export type HeaderTarget = BlockHeader & { side: DiffSide }
type ReadContext = (signal: AbortSignal) => Promise<FileDiffLoadedChangedFiles>
type RenderRow = (target: HeaderTarget, pane: HTMLElement) => HTMLElement
type Jump = (target: HeaderTarget, topPx: number) => void

export function createStickyHeaders(host: HTMLElement, lineHeightPx: number, renderRow: RenderRow, jump: Jump) {
    let element = document.createElement("div")
    element.className = "block-headers"
    let outline: Outline | undefined
    let pending: AbortController | undefined
    let drawn = ""

    function reset() {
        disconnect()
        outline = undefined
    }

    function disconnect() {
        pending?.abort()
        pending = undefined
        clear()
    }

    function clear() {
        if (drawn) {
            element.replaceChildren()
            drawn = ""
        }
    }

    function syncHorizontal(panes: HTMLElement[]) {
        for (let [index, pane] of panes.entries()) {
            let stack = element.children[index] as HTMLElement | undefined
            if (stack)
                stack.style.setProperty("--block-offset", `${-pane.scrollLeft}px`)
        }
    }

    function update(scroller: HTMLElement, diff: FileDiffMetadata, read?: ReadContext) {
        let language = blockLanguage(diff.name)
        if (!language || !element.isConnected)
            return

        let view = scroller.getBoundingClientRect()
        let bounds = host.getBoundingClientRect()
        let top = view.top + scroller.clientTop
        if (bounds.top > top + view.height || bounds.bottom <= top)
            return disconnect()
        let file = host.closest("[data-diff-path], .history-entry, .file-row, .tour-file")
        let toolbar = file?.querySelector(".diff-toolbar, .history-row, .file-content, .tour-file-head")
        let y = Math.max(top, toolbar?.getBoundingClientRect().bottom ?? top)
        if (bounds.top >= y || bounds.bottom <= y)
            return disconnect()

        // Only the top file needs its omitted lines. A contiguous patch starting at line one already has
        // everything above the view, even if the last block runs beyond the loaded page.
        if (!outline && !pending && read && diff.isPartial && diff.hunks.some(hunk => hunk.collapsedBefore > 0)) {
            pending = new AbortController()
            void load(read, pending.signal, language, scroller, diff)
        }
        if (pending)
            return

        let blocks = outline ??= patchOutline(diff, language)
        // Keep at least two thirds of the view for the diff itself.
        let limit = Math.floor(Math.min((view.bottom - y) / 3, bounds.bottom - y) / lineHeightPx)
        let panes = [...host.shadowRoot!.querySelectorAll<HTMLElement>("[data-code]")]
        let stacks = panes.map(pane => pinned(pane, blocks, y, lineHeightPx, limit))
        if (stacks.every(stack => !stack.length))
            return clear()

        let inset = y - top
        // With wrapping Pierre lays out both gutters in the same grid. The divider takes space from one pane.
        let gutters = panes.map(pane => pane.querySelector("[data-gutter]")!.getBoundingClientRect())
        let right = panes[1]
        let splitPx = right && (right.offsetWidth ? right.getBoundingClientRect() : gutters[1]!).left - bounds.left
        let key = JSON.stringify([inset, splitPx, gutters.map(gutter => gutter.width), stacks.map(stack => stack.map(target => [target.side, target.line]))])
        if (key != drawn) {
            drawn = key
            element.style.top = `${inset}px`
            element.style.gridTemplateColumns = splitPx == undefined ? "1fr" : `${splitPx}px 1fr`
            element.replaceChildren(...stacks.map((stack, index) => {
                let pane = document.createElement("div")
                pane.style.setProperty("--block-gutter", `${gutters[index]!.width}px`)
                pane.append(...stack.map(target => headerButton(target, renderRow(target, panes[index]!), jump)))
                return pane
            }))
            syncHorizontal(panes)
        }
    }

    async function load(read: ReadContext, signal: AbortSignal, language: TestLanguage, scroller: HTMLElement, diff: FileDiffMetadata) {
        // Context may have changed. Keep the patch usable and let explicit navigation report read errors.
        let files = await read(signal).catch(() => undefined)
        if (signal.aborted)
            return
        pending = undefined
        outline = files
            ? {
                additions: blockHeaders(files.newFile.contents, language),
                deletions: blockHeaders(files.oldFile.contents, language),
            }
            : patchOutline(diff, language)
        update(scroller, diff)
    }

    return { element, update, reset, disconnect, clear, syncHorizontal }
}

// A standalone excerpt (such as a single test) starts at its own line number in the file. Never join
// disjoint excerpts, since a block in one may have closed in the gap before the next.
function patchOutline(diff: FileDiffMetadata, language: TestLanguage): Outline {
    if (!diff.isPartial) {
        return {
            additions: blockHeaders(diff.additionLines.join(""), language),
            deletions: blockHeaders(diff.deletionLines.join(""), language),
        }
    }

    let outline: Outline = { additions: new Map(), deletions: new Map() }
    for (let hunk of diff.hunks) {
        let after = diff.additionLines.slice(hunk.additionLineIndex, hunk.additionLineIndex + hunk.additionCount)
        let before = diff.deletionLines.slice(hunk.deletionLineIndex, hunk.deletionLineIndex + hunk.deletionCount)
        for (let [line, headers] of blockHeaders(after.join(""), language, hunk.additionStart))
            outline.additions.set(line, headers)
        for (let [line, headers] of blockHeaders(before.join(""), language, hunk.deletionStart))
            outline.deletions.set(line, headers)
    }
    return outline
}

// Each pinned row takes the place of the line scrolling beneath it. Use Pierre's actual rows so wrapped
// lines, hunk separators and the two sides of a replacement keep their own positions and line numbers.
function pinned(pane: HTMLElement, outline: Outline, y: number, lineHeightPx: number, limit: number) {
    let stack: HeaderTarget[] = []
    let rows = pane.querySelectorAll<HTMLElement>("[data-line][data-line-type]")
    let index = 0
    while (stack.length < limit && index < rows.length) {
        let row = rows[index]!
        let bounds = row.getBoundingClientRect()
        if (bounds.bottom <= y)
            index++
        else {
            let side = lineSide(row)
            let line = Number(row.dataset.line)
            let headers = outline[side].get(line)
            let header = headers?.[stack.length]
            if (!header || bounds.top > y || header.line == line && bounds.top >= y)
                return stack
            if (stack.some((parent, depth) => parent.text != headers?.[depth]?.text))
                return stack
            stack.push({ ...header, side })
            y += lineHeightPx
        }
    }
    return stack
}

function headerButton(target: HeaderTarget, row: HTMLElement, jump: Jump) {
    let button = document.createElement("button")
    button.type = "button"
    button.dataset.blockLine = String(target.line)
    button.setAttribute("aria-label", `Go to ${target.side == "deletions" ? "old" : "new"} line ${target.line}: ${target.text.trim()}`)
    button.append(row)
    button.onclick = event => {
        event.stopPropagation()
        jump(target, button.getBoundingClientRect().top)
    }
    return button
}
