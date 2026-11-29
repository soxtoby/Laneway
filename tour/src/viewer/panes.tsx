import { Hint, IconButton } from "@laneway/ui/controls"
import { CollapseColumnIcon, ExpandColumnIcon, MaximizeIcon, RestoreIcon } from "@laneway/ui/icons"
import { type KeyboardEvent, type PointerEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react"
import { Button as AriaButton } from "react-aria-components"
import { useTour, useTourValue } from "./tour-context"
import { defaultPaneWidths, minimumPaneWidths, type PaneWidths, type TourPane } from "./tour-controller"
import { useWidth } from "./use-width"

// A collapsed pane's strip, and the divider between two panes, in pixels.
export let stripWidth = 44
let dividerWidth = 5

let names: Record<TourPane, string> = { nav: "the pages", main: "the page", side: "where you are" }

export interface PaneLayout {
    /** Each pane's width, or `fill` for the one that takes what the others leave. */
    nav: number | "fill"
    main: number | "fill"
    side: number | "fill"
    /** The panes showing as their strips. */
    strips: TourPane[]
}

/**
 * How the panes share a viewer `width` wide. A maximized pane fills it beside the others' strips. Otherwise the side
 * panes keep the widths the reader gave them, and the page takes the rest. Where that leaves the page narrower than it
 * reads at, the side panes narrow together, keeping their proportions, or the other one first when the reader last
 * sized one. Where one would then be narrower than it reads at, it collapses to its strip instead: the pages first,
 * since their strip still lists them, unless the reader last sized them. A width of 0 is unknown, as in a viewer that
 * isn't laid out, and lays the panes out at their widths.
 */
export function layoutPanes(width: number, panes: PaneWidths): PaneLayout {
    if (panes.maximized) {
        let strip = (pane: TourPane) => pane == panes.maximized ? "fill" : stripWidth
        return {
            nav: strip("nav"),
            main: strip("main"),
            side: strip("side"),
            strips: (["nav", "main", "side"] as const).filter(pane => pane != panes.maximized),
        }
    }
    let widths = { nav: panes.nav, side: panes.side }
    let strips = new Set<"nav" | "side">((["nav", "side"] as const).filter(pane => widths[pane] < minimumPaneWidths[pane]))
    let order = panes.kept == "nav" ? ["side", "nav"] as const : ["nav", "side"] as const
    while (width > 0) {
        let open = order.filter(pane => !strips.has(pane))
        let room = width - 2 * dividerWidth - minimumPaneWidths.main - strips.size * stripWidth
        let wanted = open.reduce((sum, pane) => sum + panes[pane], 0)
        if (wanted <= room)
            break
        let [other, kept] = open
        let sized = { ...widths }
        if (panes.kept && kept == panes.kept) {
            sized[other!] = Math.max(minimumPaneWidths[other!], room - panes[kept])
            sized[kept] = Math.min(panes[kept], room - sized[other!])
        } else {
            for (let pane of open)
                sized[pane] = Math.floor(panes[pane] * room / wanted)
        }
        if (open.every(pane => sized[pane] >= minimumPaneWidths[pane])) {
            widths = sized
            break
        }
        strips.add(open[0]!)
    }
    return {
        nav: strips.has("nav") ? stripWidth : widths.nav,
        main: "fill",
        side: strips.has("side") ? stripWidth : widths.side,
        strips: [...strips],
    }
}

/** A pane's contents, which scroll, in the layout element. */
function contents(layout: HTMLElement | null, pane: TourPane) {
    return layout?.querySelector(`:scope > [data-pane="${pane}"]`)?.firstElementChild ?? undefined
}

/** The grid columns a layout takes: each pane, with a divider between neighbours while none is maximized. */
function gridColumns(layout: PaneLayout, maximized: boolean) {
    let column = (width: number | "fill") => width == "fill" ? "minmax(0, 1fr)" : `${width}px`
    let divider = maximized ? "0" : `${dividerWidth}px`
    return `${column(layout.nav)} ${divider} ${column(layout.main)} ${divider} ${column(layout.side)}`
}

/**
 * The viewer's three panes side by side, each resizable from the divider beside it: the page and where the reader is
 * can fill the viewer, and the pages can collapse. Each shows as a strip where it's too narrow to read, the pages as
 * their numbers and the others by name, and keeps where it was scrolled to.
 */
export function Panes({ nav, main, side }: { nav: ReactNode; main: ReactNode; side: ReactNode }) {
    let { controller } = useTour()
    let panes = useTourValue(snapshot => snapshot.panes)
    let host = useRef<HTMLDivElement>(null)
    let width = useWidth(host)
    // A divider being dragged sizes its pane as it goes; the width saves once the drag ends.
    let [dragged, setDragged] = useState<{ pane: "nav" | "side"; width: number }>()
    let shown = dragged ? { ...panes, [dragged.pane]: dragged.width, kept: dragged.pane } : panes
    let layout = layoutPanes(width, shown)
    let strips = new Set(layout.strips)

    // Where each pane was last scrolled to, which it returns to once it shows again after being a strip: hidden, it
    // forgets.
    let scrolled = useRef(new Map<TourPane, number>())
    let stripped = useRef(new Set<TourPane>())
    let stripKey = layout.strips.join(" ")
    useLayoutEffect(() => {
        let now = new Set(stripKey ? stripKey.split(" ") as TourPane[] : [])
        for (let pane of stripped.current) {
            let element = contents(host.current, pane)
            if (!now.has(pane) && element)
                element.scrollTop = scrolled.current.get(pane) ?? 0
        }
        stripped.current = now
    }, [stripKey])

    // The most a side pane can take: the viewer less the page at its narrowest and the other pane as it shows.
    let widest = (pane: "nav" | "side") => {
        let other = pane == "nav" ? layout.side : layout.nav
        return width > 0 ? Math.max(stripWidth, width - 2 * dividerWidth - minimumPaneWidths.main - (other == "fill" ? stripWidth : other)) : Infinity
    }
    let current = (pane: "nav" | "side") => {
        let shownWidth = layout[pane]
        return shownWidth == "fill" ? defaultPaneWidths[pane] : shownWidth
    }
    let expand = (pane: TourPane) => {
        if (panes.maximized)
            return controller.restorePanes()
        if (pane == "main")
            return
        // It shows at its own width, or its default if it was collapsed, with the other pane giving way to it, which the
        // layout does for the pane last sized; where the page leaves it no room even so, it fills the viewer.
        let room = width - 2 * dividerWidth - minimumPaneWidths.main - stripWidth
        if (width > 0 && room < minimumPaneWidths[pane])
            return controller.toggleMaximizedPane(pane)
        controller.resizePane(pane, panes[pane] < minimumPaneWidths[pane] ? defaultPaneWidths[pane] : panes[pane])
    }

    let pane = (name: TourPane, body: ReactNode, strip: ReactNode) => (
        <div
            className={strips.has(name) ? `tour-pane ${name} stripped` : `tour-pane ${name}`}
            data-pane={name}
            onScrollCapture={event => {
                if (event.target == contents(host.current, name))
                    scrolled.current.set(name, (event.target as HTMLElement).scrollTop)
            }}
        >
            {body}
            {strips.has(name)
                ? (
                    <div className="tour-strip">
                        <IconButton className="tour-pane-button" small label={`Show ${names[name]}`} onPress={() => expand(name)}>
                            {name == "side" ? <CollapseColumnIcon /> : <ExpandColumnIcon />}
                        </IconButton>
                        {strip}
                    </div>
                )
                : name == "nav"
                ? (
                    // The pages have nothing to show filling the tour, so they only collapse to their strip.
                    <IconButton
                        className="tour-pane-button tour-pane-maximize"
                        small
                        label="Collapse the pages"
                        onPress={() => controller.resizePane("nav", 0)}
                    >
                        <CollapseColumnIcon />
                    </IconButton>
                )
                : (
                    <IconButton
                        className="tour-pane-button tour-pane-maximize"
                        small
                        label={panes.maximized == name ? `Restore ${names[name]}` : `Fill the tour with ${names[name]}`}
                        onPress={() => controller.toggleMaximizedPane(name)}
                    >
                        {panes.maximized == name ? <RestoreIcon /> : <MaximizeIcon />}
                    </IconButton>
                )}
        </div>
    )
    let divider = (name: "nav" | "side") =>
        !panes.maximized && (
            <PaneDivider
                pane={name}
                width={current(name)}
                widest={() => widest(name)}
                onDrag={next => setDragged({ pane: name, width: next })}
                onResize={next => {
                    setDragged(undefined)
                    controller.resizePane(name, next)
                }}
            />
        )
    return (
        <div ref={host} className="tour-layout" style={{ gridTemplateColumns: gridColumns(layout, !!panes.maximized) }}>
            {pane("nav", nav, <PageNumbers />)}
            {divider("nav") || <span />}
            {pane("main", main, <CurrentPage />)}
            {divider("side") || <span />}
            {pane("side", side, <span className="tour-strip-name">Where you are</span>)}
        </div>
    )
}

/**
 * Resizes the pane beside it by dragging or the keyboard: the pages from their right edge, where the reader is from
 * its left. Narrower than the pane reads at, it collapses to its strip; a double-click gives it its default width.
 */
function PaneDivider({ pane, width, widest, onDrag, onResize }: {
    pane: "nav" | "side"
    width: number
    widest(): number
    onDrag(width: number): void
    onResize(width: number): void
}) {
    let direction = pane == "nav" ? 1 : -1
    let clamp = (next: number) => Math.max(stripWidth, Math.min(widest(), Math.round(next)))
    let keyDown = (event: KeyboardEvent) => {
        let step = event.shiftKey ? 50 : 10
        let next = event.key == "ArrowLeft" || event.key == "ArrowRight"
            ? width + (event.key == "ArrowRight" ? step : -step) * direction
            : event.key == "Home"
            ? 0
            : event.key == "End"
            ? widest()
            : undefined
        if (next != undefined) {
            event.preventDefault()
            onResize(next == 0 ? 0 : clamp(next))
        }
    }
    let pointerDown = (event: PointerEvent) => {
        event.preventDefault()
        let startX = event.clientX
        let at = (next: globalThis.PointerEvent) => clamp(width + (next.clientX - startX) * direction)
        let move = (next: globalThis.PointerEvent) => onDrag(at(next))
        let end = (next: globalThis.PointerEvent) => {
            window.removeEventListener("pointermove", move)
            onResize(at(next))
        }
        window.addEventListener("pointermove", move)
        window.addEventListener("pointerup", end, { once: true })
    }
    return (
        <div
            className="tour-divider"
            role="separator"
            tabIndex={0}
            aria-label={`Resize ${names[pane]}`}
            aria-orientation="vertical"
            aria-valuemin={0}
            aria-valuemax={2000}
            aria-valuenow={width}
            onKeyDown={keyDown}
            onPointerDown={pointerDown}
            onDoubleClick={() => onResize(Math.min(defaultPaneWidths[pane], widest()))}
        />
    )
}

/** The pages as their numbers, for the pages' strip. */
function PageNumbers() {
    let { controller } = useTour()
    let current = useTourValue(snapshot => snapshot.page)
    let marks = ["◎", ...controller.tour.stops.map((_, index) => String(index + 1)), "≡"]
    let titles = ["Overview", ...controller.tour.stops.map(stop => stop.title), "All files (full diff)"]
    return (
        <nav className="tour-strip-pages" aria-label="Pages">
            {marks.map((mark, index) => (
                <Hint key={index} text={titles[index]!}>
                    <AriaButton
                        className={index == current ? "tour-strip-page on" : "tour-strip-page"}
                        aria-label={titles[index]}
                        aria-current={index == current ? "page" : undefined}
                        onPress={() => controller.goPage(index)}
                    >
                        {mark}
                    </AriaButton>
                </Hint>
            ))}
        </nav>
    )
}

/** The page being read, by its title, for the page's strip. */
function CurrentPage() {
    let { controller } = useTour()
    let page = useTourValue(snapshot => snapshot.page)
    let shown = controller.pages[page]
    let title = shown?.kind == "stop" ? `${page}. ${shown.stop.title}` : shown?.kind == "all" ? "All files" : "Overview"
    return <span className="tour-strip-name">{title}</span>
}
