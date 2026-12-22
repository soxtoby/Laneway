import type { DiffRow } from "@laneway/markdown-diff"
import type { DiffLayout, FileDiffPage, FileVersion, RemoteImageResult } from "@laneway/shared"
import type { ElementContent } from "hast"
import { type Components, toJsxRuntime } from "hast-util-to-jsx-runtime"
import { type ComponentProps, type ComponentType, createContext, Fragment, type ReactNode, useContext, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react"
import { Button as AriaButton } from "react-aria-components"
import { jsx, jsxs } from "react/jsx-runtime"
import { Hint } from "../ui/controls"
import { BrokenPictureIcon, CautionIcon, DangerIcon, ImportantIcon, NoteIcon, TipIcon, WarningIcon } from "../ui/icons"
import { Button } from "../ui/kit/Button"
import { holdSelection } from "../ui/selection"
import { useDiffNavigation } from "./diff-navigation-context"
import { MarkdownCode } from "./fenced-diff"
import { imageMimeType } from "./image-files"
import { type MarkdownVersions, oldDocumentPath, type RenderedMarkdown, renderMarkdown } from "./markdown-files"
import { type PictureSource, pictureSource, usePicture } from "./markdown-pictures"
import { markdownCells, markMarkdown } from "./markdown-search"
import { MarkdownPre, mermaidSource } from "./mermaid"
import { PictureLightbox } from "./picture-lightbox"

export { pictureSet } from "./picture-lightbox"

/** What a rendered Markdown diff reads: the document's versions, the pictures it shows, and where its links go. */
export interface MarkdownReader {
    readMarkdown(page: FileDiffPage, signal: AbortSignal): Promise<MarkdownVersions>
    readMarkdownPicture(page: FileDiffPage, side: "old" | "new", path: string): Promise<FileVersion>
    readRemoteImage(url: string): Promise<RemoteImageResult>
    openLink(url: string): void
    /**
     * Where a link within the repository leads, such as the linked file's page on the web; without this, such a link
     * only shows where it goes.
     */
    resolveLink?(href: string): string | undefined
}

/** What Markdown that belongs to no file reads: the pictures it shows from the web, and where its links go. */
export type MarkdownDocumentReader = Pick<MarkdownReader, "readRemoteImage" | "openLink">

interface MarkdownDiffProps {
    page: FileDiffPage
    layout: DiffLayout
    reader: MarkdownReader
}

type RowItem = { kind: "row"; row: DiffRow; index: number }
type GapItem = { kind: "gap"; start: number; count: number }
type Item = RowItem | GapItem

type MarkdownCell = ReturnType<typeof markdownCells>[number]

type Side = "old" | "new"

let sides = ["deletions", "additions"] as const

// A document that belongs to no file has no page, and reads nothing from the repository.
let MarkdownContext = createContext<{ page?: FileDiffPage; reader?: MarkdownDocumentReader & Partial<MarkdownReader> }>({})

/** Whether what's drawn is inside a link, where a press follows the link. */
let LinkedContext = createContext(false)

// Unchanged blocks kept beside each change while a diff doesn't show its whole file.
let context = 1

/** Which document a page renders; reading another version keeps the current one on screen until it arrives. */
function markdownKey(page: FileDiffPage) {
    return JSON.stringify([page.source, page.file.path, page.file.oldPath, page.view, page.version])
}

/**
 * A Markdown file's diff as the documents render: unified, with deletions beside insertions, or side by side with
 * each version's blocks aligned. Unchanged blocks away from the changes fold away unless the diff shows whole files.
 * An added or deleted document renders as it is.
 */
export function MarkdownDiff({ page, layout, reader }: MarkdownDiffProps) {
    let key = markdownKey(page)
    let [loaded, setLoaded] = useState<Partial<RenderedMarkdown> & { error?: string }>({})
    let [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set())
    let current = useEffectEvent(() => ({ page, reader }))
    let root = useRef<HTMLDivElement>(null)
    let { query, target } = useDiffNavigation(page.file.path)
    let active = target?.block != undefined ? target : undefined
    useEffect(() => {
        if (active && loaded.diff)
            root.current?.querySelector("mark[data-current]")?.scrollIntoView({ block: "center", inline: "nearest" })
    }, [active, loaded, layout])

    // The engine and its parsers load with the first rendered diff rather than with the app.
    useEffect(() => {
        let controller = new AbortController()
        let { page, reader } = current()
        renderMarkdown(reader.readMarkdown(page, controller.signal), controller.signal)
            .then(document => {
                if (!controller.signal.aborted)
                    setLoaded(document)
            })
            .catch(failure => {
                if (!controller.signal.aborted)
                    setLoaded({ error: failure instanceof Error ? failure.message : String(failure) })
            })
        return () => controller.abort()
    }, [key])

    let { diff, single, error } = loaded
    if (error)
        return <p className="diff-message" role="alert">{error}</p>
    if (!diff)
        return <p className="diff-progress" role="status">Reading document…</p>

    let split = layout == "split" && !single
    let items = single || page.entireFile ? diff.rows.map((row, index): Item => ({ kind: "row", row, index })) : collapse(diff.rows, expanded, active?.block)
    let unchanged = !single && diff.rows.every(row => row.change == "unchanged")
    let cell = (item: RowItem, { nodes, side }: MarkdownCell) => (
        <div key={`${item.index}-${side}`} className="markdown-cell" data-change={item.row.change} data-row={item.index} data-side={side}>
            {render(
                markMarkdown(nodes, query ?? "", active?.block == item.index && active.side == side ? active.offset : undefined),
                side == "deletions" ? "old" : "new",
            )}
        </div>
    )
    let gap = (item: GapItem, row?: number) => (
        <Button
            key={`gap-${item.start}`}
            variant="quiet"
            className="markdown-gap"
            style={row == undefined ? undefined : { gridRow: row }}
            onPress={() => setExpanded(new Set([...expanded, item.start]))}
        >
            Show {item.count} unchanged blocks
        </Button>
    )
    return (
        <MarkdownContext value={{ page, reader }}>
            {unchanged && <p className="diff-message">The rendered document is unchanged.</p>}
            <div
                ref={root}
                className="markdown-diff"
                aria-label="Rendered Markdown"
                tabIndex={0}
                data-layout={split ? "split" : "unified"}
                data-whole={single || undefined}
                style={split ? { gridTemplateRows: `repeat(${items.length}, auto)` } : undefined}
                onPointerDown={split ? undefined : holdSelection}
            >
                {split
                    ? (
                        // Each side is a column of its own, which holds a selection made in it, with its blocks in the
                        // rows they share with the other side's, and room left in its column for the gaps across both.
                        <>
                            {sides.map(side => (
                                <div key={side} className="markdown-side" data-side={side} onPointerDown={holdSelection}>
                                    {items.flatMap(item =>
                                        item.kind == "gap"
                                            ? [<div key={`gap-${item.start}`} />]
                                            : markdownCells(item.row, true).filter(each => each.side == side).map(each => cell(item, each))
                                    )}
                                </div>
                            ))}
                            {items.map((item, index) => item.kind == "gap" && gap(item, index + 1))}
                        </>
                    )
                    : items.flatMap(item => item.kind == "gap" ? [gap(item)] : markdownCells(item.row, false).map(each => cell(item, each)))}
            </div>
        </MarkdownContext>
    )
}

type RenderDocument = (source: string) => ElementContent[]

let renderDocument: RenderDocument | undefined
let documentLoading: Promise<void> | undefined
let documentWatchers = new Set<() => void>()

// The engine and its parsers load with the first document shown rather than with the app.
function watchDocumentRenderer(changed: () => void) {
    documentWatchers.add(changed)
    documentLoading ??= import("@laneway/markdown-diff").then(engine => {
        renderDocument = engine.renderMarkdown
        for (let notify of documentWatchers)
            notify()
    }, () => {})
    return () => void documentWatchers.delete(changed)
}

let documentRenderer = () => renderDocument

/**
 * Markdown that belongs to no file, such as a pull request's description, as it renders. Its pictures come from the
 * web alone, and its links open in the system's apps. Until its parser has loaded, and should it fail to load, it shows
 * as its text.
 */
export function MarkdownDocument({ source, reader, label }: { source: string; reader: MarkdownDocumentReader; label: string }) {
    let parse = useSyncExternalStore(watchDocumentRenderer, documentRenderer, documentRenderer)
    return (
        <MarkdownContext value={{ reader }}>
            <div className="markdown-diff" aria-label={label} data-layout="unified" data-whole data-document onPointerDown={holdSelection}>
                <div className="markdown-cell" data-change="unchanged" data-source={parse ? undefined : true}>
                    {parse ? render(parse(source), "new") : source}
                </div>
            </div>
        </MarkdownContext>
    )
}

/**
 * Notes the block at `y` on screen in a rendered Markdown diff, or the first below it. Once the diff has switched layout,
 * where its blocks wrap to other heights, the returned function scrolls the diff's column to put the same point of the
 * block back at `y`, or the block's top back where it was, and returns how far it scrolled.
 */
export function holdBlock(root: Element, y: number) {
    let cell = [...root.querySelectorAll<HTMLElement>(".markdown-cell")].find(cell => {
        let { bottom, height } = cell.getBoundingClientRect()
        return bottom > y && height > 0
    })
    if (!cell)
        return
    let { top, height } = cell.getBoundingClientRect()
    let point = Math.max(y, top)
    let fraction = (point - top) / height
    let row = cell.dataset.row
    return () => {
        let moved = root.querySelector(`.markdown-cell[data-row="${row}"]`)?.getBoundingClientRect()
        let scroller = root.parentElement
        while (scroller && !["auto", "scroll", "overlay"].includes(getComputedStyle(scroller).overflowY))
            scroller = scroller.parentElement
        if (!moved || !scroller)
            return 0
        let from = scroller.scrollTop
        scroller.scrollTop += moved.top + fraction * moved.height - point
        return scroller.scrollTop - from
    }
}

/** The rows to show: each change with the unchanged blocks beside it, and the runs between as gaps unless opened. */
function collapse(rows: DiffRow[], expanded: ReadonlySet<number>, activeBlock?: number): Item[] {
    let near = rows.map((_, index) => rows.slice(Math.max(index - context, 0), index + context + 1).some(row => row.change != "unchanged"))
    let items: Item[] = []
    rows.forEach((row, index) => {
        let last = items.at(-1)
        if (near[index])
            items.push({ kind: "row", row, index })
        else if (last?.kind == "gap")
            last.count++
        else
            items.push({ kind: "gap", start: index, count: 1 })
    })
    // A gap of one block takes as much room as the block, so the block shows instead.
    return items.flatMap(item =>
        item.kind == "gap"
            && (item.count == 1 || expanded.has(item.start) || activeBlock != undefined && activeBlock >= item.start && activeBlock < item.start + item.count)
            ? rows.slice(item.start, item.start + item.count).map((row, offset): Item => ({ kind: "row", row, index: item.start + offset }))
            : [item]
    )
}

let components: Partial<Components> = {
    code: MarkdownCode,
    pre: MarkdownPre,
    a: MarkdownLink,
    div: MarkdownDiv,
    p: MarkdownParagraph,
    img: MarkdownPicture,
    span: MarkdownSpan,
    input: props => <input {...props} readOnly />,
}

function render(nodes: ElementContent[], side: Side): ReactNode {
    return toJsxRuntime({ type: "root", children: nodes.map(node => sided(node, side)) }, { Fragment, jsx, jsxs, components, passKeys: true })
}

// Pictures resolve against the version of the repository they come from: deleted content, and the old side, show
// the old version's pictures. Titles go, since the browser would show them as tooltips over hints.
function sided(node: ElementContent, side: Side): ElementContent {
    if (node.type != "element")
        return node
    let own = node.properties.dataDiff == "removed" ? "old" : side
    let properties = { ...node.properties, title: undefined, ...node.tagName == "img" ? { dataSide: own } : {} }
    if (node.tagName == "code" && typeof node.data?.meta == "string")
        Object.assign(properties, { dataHint: node.data.meta })
    if (node.tagName == "pre")
        Object.assign(properties, { dataMermaid: mermaidSource(node.children[0], side == "old") })
    return { ...node, properties, children: node.children.map(child => sided(child, own)) }
}

// Web and email links open in the system's apps; links within the repository only show where they go.
function MarkdownLink({ href, children, ...props }: ComponentProps<"a">) {
    let { reader } = useContext(MarkdownContext)
    let external = href != undefined && /^(https?|mailto):/i.test(href)
    let target = href == undefined ? undefined : external ? href : reader?.resolveLink?.(href)
    return (
        <Hint text={target ?? href}>
            <a
                {...props}
                href={href}
                onClick={event => {
                    event.preventDefault()
                    if (target)
                        reader?.openLink(target)
                }}
            >
                <LinkedContext value>{children}</LinkedContext>
            </a>
        </Hint>
    )
}

// A picture is pressed to see it on its own, unless it's a link's, which the press follows.
function MarkdownPicture({ src, alt, "data-side": side, ...props }: ComponentProps<"img"> & { "data-side"?: Side }) {
    let { page, reader } = useContext(MarkdownContext)
    let linked = useContext(LinkedContext)
    let [enlarged, setEnlarged] = useState(false)
    let opener = useRef<HTMLButtonElement>(null)
    let version = side ?? "new"
    let documentPath = page ? version == "old" ? oldDocumentPath(page) : page.file.path : ""
    let found = typeof src == "string" ? pictureSource(src, version, documentPath) : undefined
    // A document that belongs to no file has no repository to read a picture from.
    let source = page || found?.kind == "web" ? found : undefined
    let key = source && pictureKey(page, source)
    let picture = usePicture(
        key,
        () => source && reader ? loadPicture(reader, page, source) : Promise.reject(new Error("This picture can't be shown.")),
    )

    if (picture?.state == "ready" && linked)
        return <img {...props} src={picture.url} alt={alt} />
    if (picture?.state == "ready") {
        return (
            <>
                <AriaButton
                    ref={opener}
                    className="markdown-picture-button"
                    aria-label={alt ? `Enlarge ${alt}` : "Enlarge picture"}
                    onPress={() => setEnlarged(true)}
                >
                    <img {...props} src={picture.url} alt={alt} />
                </AriaButton>
                {enlarged && <PictureLightbox url={picture.url} alt={alt} opener={opener} onClose={() => setEnlarged(false)} />}
            </>
        )
    }
    if (picture?.state == "loading")
        return <span className="markdown-picture" role="img" aria-label={alt} data-state="loading" />
    return (
        <Hint text={picture?.state == "failed" ? picture.reason : "Only pictures from the web or this repository can be shown."}>
            <span className="markdown-picture" role="img" aria-label={alt} data-state="failed">
                <BrokenPictureIcon />
                {alt}
            </span>
        </Hint>
    )
}

// Working Changes move on, so their pictures read again with each new version of the diff.
function pictureKey(page: FileDiffPage | undefined, source: PictureSource) {
    let version = page?.source.kind == "working" ? page.version : undefined
    return source.kind == "web" ? `web:${source.url}` : JSON.stringify([page?.source, page?.view, version, source.side, source.path])
}

async function loadPicture(reader: MarkdownDocumentReader & Partial<MarkdownReader>, page: FileDiffPage | undefined, source: PictureSource) {
    if (source.kind == "web") {
        let result = await reader.readRemoteImage(source.url)
        if (!result.ok)
            throw new Error(result.reason)
        return result
    }

    if (!page || !reader.readMarkdownPicture)
        throw new Error("This picture can't be shown.")
    let content = await reader.readMarkdownPicture(page, source.side, source.path)
    if (content.state == "missing")
        throw new Error(`This version doesn't have ${source.path}.`)
    if (content.state != "ready")
        throw new Error(content.state == "lfs" ? "Git LFS hasn't downloaded this picture." : content.reason)
    return { bytes: content.bytes, mimeType: source.path.toLowerCase().endsWith(".svg") ? "image/svg+xml" : imageMimeType(source.path) ?? "" }
}

let calloutIcons: Record<string, ComponentType> = {
    note: NoteIcon,
    info: NoteIcon,
    tip: TipIcon,
    important: ImportantIcon,
    warning: WarningIcon,
    caution: CautionIcon,
    danger: DangerIcon,
}

// The kind of callout a title is in, which picks its icon.
let CalloutContext = createContext<string | undefined>(undefined)

function MarkdownDiv(props: ComponentProps<"div"> & { "data-callout"?: string }) {
    let div = <div {...props} />
    let kind = props["data-callout"]
    return kind ? <CalloutContext value={kind}>{div}</CalloutContext> : div
}

function MarkdownParagraph({ children, ...props }: ComponentProps<"p"> & { "data-callout-title"?: string }) {
    let kind = useContext(CalloutContext)
    let Icon = props["data-callout-title"] != undefined && kind ? calloutIcons[kind] : undefined
    return (
        <p {...props}>
            {Icon && <Icon />}
            {children}
        </p>
    )
}

// Words whose formatting alone changed say what it was.
function MarkdownSpan(props: ComponentProps<"span"> & { "data-diff"?: string; "data-diff-before"?: string }) {
    if (props["data-diff"] != "modified")
        return <span {...props} />
    return (
        <Hint text={formattingHint(props["data-diff-before"])}>
            <span {...props} />
        </Hint>
    )
}

function formattingHint(before: string | undefined) {
    if (before == undefined)
        return "Formatting changed"
    let marks = before.split(" ").filter(Boolean).map(mark => {
        if (mark.startsWith("link="))
            return `a link to ${decoded(mark.slice(5))}`
        if (mark.startsWith("linkReference="))
            return "a reference link"
        return { strong: "bold", emphasis: "italic", delete: "struck through" }[mark] ?? mark
    })
    return `Formatting changed: was ${marks.length ? marks.join(", ") : "plain text"}`
}

function decoded(url: string) {
    try {
        return decodeURI(url)
    } catch {
        return url
    }
}
