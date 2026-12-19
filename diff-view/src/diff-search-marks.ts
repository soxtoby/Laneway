import { type DiffLocation, type DiffSide, matchOffsets } from "./diff-navigation"

/** Highlights literal matches without disturbing Pierre's token spans or whitespace markers. */
export function markSearch(shadow: ShadowRoot, query: string, active?: DiffLocation) {
    if (!query && !shadow.querySelector("mark[data-search]"))
        return
    for (let mark of shadow.querySelectorAll("mark[data-search]"))
        mark.replaceWith(...mark.childNodes)
    shadow.normalize()
    for (let row of query ? shadow.querySelectorAll<HTMLElement>("[data-line][data-line-type]") : []) {
        let side = lineSide(row)
        let line = Number(row.dataset.line)
        let offsets = matchOffsets(row.textContent ?? "", query)
        let walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
        let nodes: { node: Text; start: number }[] = []
        let length = 0
        while (walker.nextNode()) {
            let node = walker.currentNode as Text
            nodes.push({ node, start: length })
            length += node.length
        }
        for (let { node, start } of nodes) {
            let end = start + node.length
            let matches = offsets.filter(offset => offset < end && offset + query.length > start)
            // Splitting from the end leaves earlier offsets intact, even when a match crosses token spans.
            for (let offset of matches.toReversed()) {
                let from = Math.max(0, offset - start)
                let to = Math.min(node.length, offset + query.length - start)
                node.splitText(to)
                let text = node.splitText(from)
                let mark = document.createElement("mark")
                mark.dataset.search = ""
                mark.toggleAttribute("data-current", active?.line == line && active.side == side && active.offset == offset)
                text.replaceWith(mark)
                mark.append(text)
            }
        }
    }
}

export function lineSide(element: Element): DiffSide {
    let kind = element.getAttribute("data-line-type") ?? ""
    return kind.includes("deletion") || !kind.includes("addition") && element.closest("[data-deletions]") ? "deletions" : "additions"
}
