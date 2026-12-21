import { renderMermaidSVG } from "beautiful-mermaid"
import DOMPurify from "dompurify"

let nextId = 0

export function diagram(source: string) {
    // Otherwise the parser consumes the dashes in A-->B as part of the node ID.
    if (/^\s*(flowchart|graph|stateDiagram)\b/i.test(source))
        source = source.replace(/"[^"\n]*"|\[[^\]\n]*\]|\([^()\n]*\)|\{[^}\n]*\}|\|[^|\n]*\||(?<=\w)-->/g, token => token == "-->" ? " -->" : token)

    // Repository content is untrusted. Keep geometry and text only, with local marker references.
    let fragment = DOMPurify.sanitize(renderMermaidSVG(source, { padding: 20 }), {
        RETURN_DOM_FRAGMENT: true,
        ALLOWED_TAGS: ["svg", "defs", "marker", "g", "rect", "circle", "ellipse", "polygon", "polyline", "path", "line", "text", "tspan"],
        ALLOWED_ATTR: [
            "viewBox",
            "width",
            "height",
            "class",
            "id",
            "x",
            "y",
            "x1",
            "y1",
            "x2",
            "y2",
            "dx",
            "dy",
            "cx",
            "cy",
            "r",
            "rx",
            "ry",
            "points",
            "d",
            "transform",
            "fill",
            "stroke",
            "stroke-width",
            "stroke-dasharray",
            "stroke-linejoin",
            "stroke-linecap",
            "marker-start",
            "marker-end",
            "markerWidth",
            "markerHeight",
            "orient",
            "refX",
            "refY",
            "font-size",
            "font-weight",
            "text-anchor",
        ],
    })
    let svg = fragment?.querySelector("svg")
    if (!svg || !svg.querySelector("[data-id]"))
        throw new Error("Empty diagram")
    let prefix = `diagram-${nextId++}-`
    for (let element of svg.querySelectorAll("*")) {
        // SVG arrowheads scale with the stroke. Cap heavy links at the highlighted width.
        if (element.matches(".edge") && parseFloat(element.getAttribute("stroke-width") ?? "") > 1.6)
            element.setAttribute("stroke-width", "1.6")
        if (element.id)
            element.id = prefix + element.id
        for (let name of ["marker-start", "marker-end", "stroke", "fill"]) {
            let value = element.getAttribute(name)
            if (!value)
                continue
            if (/^url\(#[\w-]+\)$/.test(value))
                element.setAttribute(name, value.replace("#", "#" + prefix))
            else if (!/^(none|currentColor|#[\da-f]+|var\(--[\w-]+\))$/i.test(value))
                element.removeAttribute(name)
        }
    }

    svg.setAttribute("role", "group")
    svg.setAttribute("aria-label", "Mermaid diagram")
    let nodes = svg.querySelectorAll<SVGGElement>("g[data-id]")
    let edges = svg.querySelectorAll<SVGElement>("[data-from], [data-entity1]")
    let hovered: string | undefined
    let focused: string | undefined
    function highlight() {
        let id = hovered ?? focused
        let near = new Set([id])
        for (let edge of edges) {
            let from = edge.dataset.from ?? edge.dataset.entity1
            let to = edge.dataset.to ?? edge.dataset.entity2
            let active = !!id && (from == id || to == id)
            edge.classList.toggle("active", active)
            edge.classList.toggle("dim", !!id && !active)
            if (active)
                near.add(from).add(to)
        }
        for (let node of nodes) {
            node.classList.toggle("active", node.dataset.id == id)
            node.classList.toggle("dim", !!id && !near.has(node.dataset.id))
        }
    }
    for (let node of nodes) {
        node.tabIndex = 0
        node.onpointerenter = () => {
            hovered = node.dataset.id
            highlight()
        }
        node.onpointerleave = () => {
            hovered = undefined
            highlight()
        }
        node.onfocus = () => {
            focused = node.dataset.id
            highlight()
        }
        node.onblur = () => {
            focused = undefined
            highlight()
        }
    }
    return svg
}
