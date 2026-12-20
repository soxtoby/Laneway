import { Hint } from "@laneway/ui/controls"
import { Fragment, useId, useRef, useState } from "react"
import { Button as AriaButton } from "react-aria-components"
import { stackKey, stackLabel } from "../../../tour/format"
import { scrollTopOf, useTour, useTourValue } from "./tour-context"
import { prIndex } from "./tour-data"
import { useWidth } from "./use-width"

// A node's box and the room around it, in pixels. A lane wraps onto more rows rather than narrowing its nodes past
// `slotWidth`, so their names stay readable however many files it has.
let nodeHeight = 38
let labelHeight = 15
let rowGap = 8
let laneGap = 18
// The seam between client and server code takes more room, for its labels above and below it.
let seamGap = 34
let slotWidth = 104

interface CodeMapProps {
    /** The files the page's stop covers. */
    inStop: Set<string>
    /** The code the shown screen runs. */
    path?: Set<string>
    /** The file being read, and the one under the pointer. */
    here?: string
    hovered?: string
}

type Rect = { x: number; y: number; w: number; h: number }

/**
 * Where the reader is in the code: the code map's lanes top to bottom, each node a file coloured by the pull request
 * that changes it, with the stop's files, or the shown screen's, standing out and the calls between them moving, and
 * the calls to and from the file being read heaviest, the step's others receding behind them.
 * While a stop or screen is shown, each lane shows its files and the files they call or are called by, and folds the
 * rest into a count that shows them.
 */
export function CodeMap({ inStop, path, here, hovered }: CodeMapProps) {
    let scope = useTour()
    let { controller } = scope
    let tour = controller.tour
    let screenId = useTourValue(snapshot => snapshot.screens.screen)
    let screen = tour.screens.find(candidate => candidate.id == screenId)
    let id = useId()
    let host = useRef<HTMLDivElement>(null)
    let width = useWidth(host)
    let focused = inStop.size > 0 || !!path
    let relevant = (node: string) => !focused || inStop.has(node) || !!path?.has(node)
    let active = (from: string, to: string) => path ? path.has(from) && path.has(to) : inStop.size > 0 && inStop.has(from) && inStop.has(to)

    // Lanes the reader unfolded, until the stop or screen changes.
    let focus = [...inStop, "|", ...path ?? []].join(" ")
    let [unfolded, setUnfolded] = useState<{ focus: string; lanes: string[] }>({ focus, lanes: [] })
    let opened = unfolded.focus == focus ? unfolded.lanes : []
    let near = new Set([...inStop, ...path ?? [], ...here ? [here] : []])
    for (let edge of focused ? tour.edges : []) {
        if (relevant(edge.from))
            near.add(edge.to)
        if (relevant(edge.to))
            near.add(edge.from)
    }

    let perRow = Math.max(1, Math.floor(width / slotWidth))
    let slot = width / perRow
    let rects = new Map<string, Rect>()
    let chips: { lane: string; label: string; count: number; rect: Rect; hovered: boolean }[] = []
    let seamLane = tour.seam ? tour.lanes.findIndex(lane => lane.id == tour.seam!.afterLane) : -1
    let laneTops: number[] = []
    let top = 0
    for (let [laneIndex, lane] of tour.lanes.entries()) {
        laneTops.push(top)
        let nodes = tour.nodes.filter(node => node.lane == lane.id).sort((a, b) => a.row - b.row)
        let shown = focused && !opened.includes(lane.id) ? nodes.filter(node => near.has(node.id)) : nodes
        let folded = nodes.filter(node => !shown.includes(node))
        let items: string[] = [...shown.map(node => node.id), ...folded.length ? [""] : []]
        let rows = Math.max(1, Math.ceil(items.length / perRow))
        items.forEach((item, index) => {
            let row = Math.floor(index / perRow)
            let inRow = Math.min(perRow, items.length - row * perRow)
            let rect = {
                x: (width - inRow * slot) / 2 + (index % perRow) * slot + 4,
                y: top + labelHeight + row * (nodeHeight + rowGap),
                w: slot - 8,
                h: nodeHeight,
            }
            if (item)
                rects.set(item, rect)
            else
                chips.push({ lane: lane.id, label: lane.label, count: folded.length, rect, hovered: folded.some(node => node.id == hovered) })
        })
        top += labelHeight + rows * nodeHeight + (rows - 1) * rowGap + (laneIndex == seamLane ? seamGap : laneGap)
    }
    let height = top - laneGap + 6
    let marker = `${id}-arrow`
    // Which pull request changes a file matters only in a stack of them.
    let stacked = tour.stack.length > 1
    return (
        <section className="tour-mapbox" aria-label="Where you are in the code">
            <h4>Where you are in the code</h4>
            <div ref={host} className="tour-vmap" style={{ height }}>
                {tour.lanes.map((lane, index) => <div key={lane.id} className="tour-vlane" style={{ top: laneTops[index] }}>{lane.label}</div>)}
                {tour.seam && seamLane >= 0 && seamLane < tour.lanes.length - 1 && (
                    <div className="tour-vseam" style={{ top: laneTops[seamLane + 1]! - seamGap / 2 - 1 }}>
                        <span className="up">{tour.seam.left} ↑</span>
                        <span className="down">↓ {tour.seam.right}</span>
                    </div>
                )}
                <svg className={here ? "tour-edges reading" : "tour-edges"} width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
                    <defs>
                        <Arrowhead id={marker} />
                        <Arrowhead id={`${marker}-on`} kind="on" />
                        <Arrowhead id={`${marker}-here`} kind="here" size={8} />
                    </defs>
                    {tour.edges.map(edge => {
                        let a = rects.get(edge.from)
                        let b = rects.get(edge.to)
                        if (!a || !b)
                            return null
                        let d: string
                        if (a.y != b.y) {
                            let down = b.y > a.y
                            let from = { x: a.x + a.w / 2, y: down ? a.y + a.h : a.y }
                            let to = { x: b.x + b.w / 2, y: down ? b.y - 3 : b.y + b.h + 3 }
                            let bend = (to.y - from.y) / 2
                            d = `M${from.x},${from.y} C${from.x},${from.y + bend} ${to.x},${to.y - bend} ${to.x},${to.y}`
                        } else {
                            let from = { x: a.x + a.w / 2, y: a.y + a.h }
                            let to = { x: b.x + b.w / 2, y: b.y + b.h + 3 }
                            d = `M${from.x},${from.y} C${from.x},${from.y + 16} ${to.x},${to.y + 16} ${to.x},${to.y}`
                        }
                        let on = active(edge.from, edge.to)
                        let reading = here != undefined && (edge.from == here || edge.to == here)
                        let classes = [
                            "tour-edge",
                            edge.http ? "http" : "",
                            on ? "active" : "",
                            reading ? "here" : "",
                            !on && !reading && !relevant(edge.from) && !relevant(edge.to) ? "dim" : "",
                        ]
                        return (
                            <path
                                key={`${edge.from}>${edge.to}`}
                                className={classes.filter(Boolean).join(" ")}
                                d={d}
                                markerEnd={`url(#${marker}${reading ? "-here" : on ? "-on" : ""})`}
                            />
                        )
                    })}
                </svg>
                {width > 0 && tour.nodes.map(node => {
                    let rect = rects.get(node.id)
                    if (!rect)
                        return null
                    let state = !focused ? "" : inStop.has(node.id) ? "instop" : path?.has(node.id) ? "onpath" : near.has(node.id) ? "near" : "dim"
                    let classes = [
                        "tour-vnode",
                        `tour-pr-${prIndex(tour, node.pr) ?? "none"}`,
                        state,
                        node.id == hovered ? "hover" : "",
                        node.id == here ? "here" : "",
                    ]
                    return (
                        <Hint key={node.id} text={`${node.label}: ${node.summary}`}>
                            <AriaButton
                                className={classes.filter(Boolean).join(" ")}
                                style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
                                aria-label={node.label}
                                onPress={() => controller.openNode(node.id, scrollTopOf(scope))}
                            >
                                {stacked && node.pr != undefined && <i className="tour-vnode-pr" aria-hidden="true" />}
                                <span className="tour-vnode-name">
                                    <Breakable text={fileName(node.label)} />
                                </span>
                            </AriaButton>
                        </Hint>
                    )
                })}
                {width > 0 && chips.map(chip => {
                    let files = `${chip.count} more ${chip.count == 1 ? "file" : "files"}`
                    return (
                        <Hint key={chip.lane} text={`${files} in ${chip.label}, outside this ${path ? "screen" : "step"}`}>
                            <AriaButton
                                className={chip.hovered ? "tour-vnode tour-vmore hover" : "tour-vnode tour-vmore"}
                                style={{ left: chip.rect.x, top: chip.rect.y, width: chip.rect.w, height: chip.rect.h }}
                                aria-label={`Show ${files} in ${chip.label}`}
                                onPress={() => setUnfolded({ focus, lanes: [...opened, chip.lane] })}
                            >
                                +{chip.count}
                            </AriaButton>
                        </Hint>
                    )
                })}
            </div>
            <div className="tour-vlegend">
                {inStop.size > 0 && (
                    <span>
                        <i className="tour-lg stop" />this step's files
                    </span>
                )}
                <span>
                    <i className="tour-lg here" />file you're reading
                </span>
                {screen && (
                    <span>
                        <i className="tour-lg path" />what "{screen.short}" runs
                    </span>
                )}
                {stacked && tour.stack.map((pr, index) => (
                    <span key={stackKey(pr)}>
                        <i className={`tour-lg dot tour-pr-${index % 6}`} />
                        {stackLabel(stackKey(pr))}
                    </span>
                ))}
                <span>
                    <i className="tour-lg tour-pr-none" />not changed
                </span>
                <span className="tour-vhint">Click a file to read it{inStop.size > 0 ? "; files outside this step open the step that covers them" : ""}.</span>
            </div>
        </section>
    )
}

/** An arrowhead the same size however heavy its line, coloured by the line's `kind`. */
function Arrowhead({ id, kind, size = 7 }: { id: string; kind?: "on" | "here"; size?: number }) {
    return (
        <marker id={id} viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth={size} markerHeight={size} orient="auto">
            <path className={kind ? `tour-arrow ${kind}` : "tour-arrow"} d="M0,0 L10,5 L0,10 z" />
        </marker>
    )
}

/** A file's name without its extension, which every node in a lane of one language shares. */
function fileName(label: string) {
    return /\s/.test(label) ? label : label.replace(/(?<=.)\.[A-Za-z0-9]{1,5}$/, "")
}

/** A label that may wrap between the words of a camelCase name, after an underscore or a dot, and after each slash. */
function Breakable({ text }: { text: string }) {
    let parts = text.split(/(?<=[a-z0-9])(?=[A-Z])|(?<=[/_.])/)
    return parts.map((part, index) => (
        <Fragment key={index}>
            {index > 0 && <wbr />}
            {part}
        </Fragment>
    ))
}
