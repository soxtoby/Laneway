import type { DiffRow } from "@laneway/markdown-diff"
import type { DiffLayout } from "@laneway/shared"
import type { ElementContent } from "hast"
import { type DiffLocation, type DiffSide, matchOffsets } from "./diff-navigation"
import type { RenderedMarkdown } from "./markdown-files"

/** Search the same blocks and text that the document draws, including folded blocks. */
export function searchMarkdown(document: RenderedMarkdown, path: string, layout: DiffLayout, query: string): DiffLocation[] {
    return document.diff.rows.flatMap((row, block) =>
        markdownCells(row, layout == "split" && !document.single)
            .filter(cell => row.change != "unchanged" || cell.side == "additions")
            .flatMap(cell => matchOffsets(renderedText(cell.nodes), query).map(offset => ({ path, line: block + 1, block, side: cell.side, offset })))
    )
}

export function markdownCells(row: DiffRow, split: boolean): { nodes: ElementContent[]; side: DiffSide }[] {
    return split
        ? [{ nodes: row.old ?? [], side: "deletions" }, { nodes: row.new ?? [], side: "additions" }]
        : [{ nodes: row.unified, side: row.change == "removed" ? "deletions" : "additions" }]
}

/** Mark a match across inline elements without replacing their formatting or link behavior. */
export function markMarkdown(nodes: ElementContent[], query: string, activeOffset?: number): ElementContent[] {
    if (!query)
        return nodes
    let offsets = matchOffsets(renderedText(nodes), query)
    let position = 0
    return nodes.flatMap(mark)

    function mark(node: ElementContent): ElementContent[] {
        if (node.type == "element")
            return [{ ...node, children: node.children.flatMap(mark) }]
        if (node.type != "text")
            return [node]
        let start = position
        position += node.value.length
        let result: ElementContent[] = []
        let cursor = 0
        for (let offset of offsets.filter(offset => offset < position && offset + query.length > start)) {
            let from = Math.max(0, offset - start)
            let to = Math.min(node.value.length, offset + query.length - start)
            result.push({ type: "text", value: node.value.slice(cursor, from) }, {
                type: "element",
                tagName: "mark",
                properties: { dataSearch: "", ...offset == activeOffset ? { dataCurrent: "" } : {} },
                children: [{ type: "text", value: node.value.slice(from, to) }],
            })
            cursor = to
        }
        result.push({ type: "text", value: node.value.slice(cursor) })
        return result
    }
}

function renderedText(nodes: ElementContent[]): string {
    return nodes.map(node => node.type == "text" ? node.value : node.type == "element" ? renderedText(node.children) : "").join("")
}
