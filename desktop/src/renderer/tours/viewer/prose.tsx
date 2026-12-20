import type { ElementContent } from "hast"
import { type Components, toJsxRuntime } from "hast-util-to-jsx-runtime"
import { type ComponentProps, Fragment, useSyncExternalStore } from "react"
import { jsx, jsxs } from "react/jsx-runtime"
import { useTour } from "./tour-context"

// A tour's prose is Markdown: a stop's why and points, a file's summary, and a decision. Its parser loads with the
// first prose shown rather than with the page or app hosting the viewer; until then, and should it fail to load, prose
// shows as its text.

type Render = (source: string) => ElementContent[]

let render: Render | undefined
let loading: Promise<void> | undefined
let listeners = new Set<() => void>()
let rendered = new Map<string, ElementContent[]>()

function subscribe(listener: () => void) {
    listeners.add(listener)
    loading ??= import("@laneway/markdown-diff").then(engine => {
        render = engine.renderMarkdown
        for (let notify of listeners)
            notify()
    }, () => {})
    return () => void listeners.delete(listener)
}

let loaded = () => render

function blocksOf(text: string, parse: Render) {
    let blocks = rendered.get(text) ?? parse(text)
    rendered.set(text, blocks)
    return blocks
}

/**
 * Markdown the tour's author wrote, as blocks, or `inline` within a line, where a lone paragraph gives its contents
 * alone. Its links leave the viewer however its host opens pages, and it shows no pictures.
 */
export function Prose({ text, inline = false, className }: { text: string; inline?: boolean; className?: string }) {
    let parse = useSyncExternalStore(subscribe, loaded, loaded)
    let Element: "span" | "div" = inline ? "span" : "div"
    let classes = className ? `tour-prose ${className}` : "tour-prose"
    if (!parse)
        return <Element className={classes}>{text}</Element>
    let blocks = blocksOf(text, parse)
    let [only] = blocks
    let nodes = inline && blocks.length == 1 && only?.type == "element" && only.tagName == "p" ? only.children : blocks
    return <Element className={classes}>{toJsxRuntime({ type: "root", children: nodes }, { Fragment, jsx, jsxs, components, passKeys: true })}</Element>
}

let components: Partial<Components> = {
    a: ProseLink,
    img: ({ alt }: ComponentProps<"img">) => alt || null,
}

function ProseLink({ href, children }: ComponentProps<"a">) {
    let { host } = useTour()
    let url = href ? URL.parse(href) : null
    if (!url || (url.protocol != "https:" && url.protocol != "http:"))
        return <span>{children}</span>
    return (
        <a
            href={url.href}
            onClick={event => {
                event.preventDefault()
                host.openLink(url.href)
            }}
        >
            {children}
        </a>
    )
}
