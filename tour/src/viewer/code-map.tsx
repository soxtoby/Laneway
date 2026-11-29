import { Hint } from "@laneway/ui/controls"
import { Fragment, useEffect, useId, useRef, useState } from "react"
import { Button as AriaButton } from "react-aria-components"
import { stackKey, stackLabel } from "../format"
import { scrollTopOf, useTour, useTourValue } from "./tour-context"
import { prIndex } from "./tour-data"

// A node's box and the room around it, in pixels.
let nodeHeight = 38
let labelHeight = 15
let laneGap = 18
let laneHeight = labelHeight + nodeHeight + laneGap

interface CodeMapProps {
    /** The files the page's stop covers. */
    inStop: Set<string>
    /** The code the shown screen runs. */
    path?: Set<string>
    /** The file being read, and the one under the pointer. */
    here?: string
    hovered?: string
}

/**
 * Where the reader is in the code: the code map's lanes top to bottom, each node a file coloured by the pull request
 * that changes it, with the stop's files, or the shown screen's, standing out and the calls between them moving.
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
    let perLane = Math.max(1, ...tour.lanes.map(lane => tour.nodes.filter(node => node.lane == lane.id).length))
    let slot = width / perLane
    let rects = new Map<string, { x: number; y: number; w: number; h: number; lane: number }>()
    tour.lanes.forEach((lane, laneIndex) => {
        let nodes = tour.nodes.filter(node => node.lane == lane.id).sort((a, b) => a.row - b.row)
        let offset = (width - nodes.length * slot) / 2
        nodes.forEach((node, index) =>
            rects.set(node.id, { x: offset + index * slot + 4, y: laneIndex * laneHeight + labelHeight, w: slot - 8, h: nodeHeight, lane: laneIndex })
        )
    })
    let height = tour.lanes.length * laneHeight - laneGap + 6
    let focused = inStop.size > 0 || !!path
    let relevant = (node: string) => !focused || inStop.has(node) || !!path?.has(node)
    let active = (from: string, to: string) => path ? path.has(from) && path.has(to) : inStop.size > 0 && inStop.has(from) && inStop.has(to)
    let seamLane = tour.seam ? tour.lanes.findIndex(lane => lane.id == tour.seam!.afterLane) : -1
    let marker = `${id}-arrow`
    return (
        <section className="tour-mapbox" aria-label="Where you are in the code">
            <h4>Where you are in the code</h4>
            <div ref={host} className="tour-vmap" style={{ height }}>
                {tour.lanes.map((lane, index) => <div key={lane.id} className="tour-vlane" style={{ top: index * laneHeight }}>{lane.label}</div>)}
                {tour.seam && seamLane >= 0 && (
                    <div className="tour-vseam" style={{ top: (seamLane + 1) * laneHeight - laneGap / 2 - 2 }}>
                        <span className="up">{tour.seam.left} ↑</span>
                        <span className="down">↓ {tour.seam.right}</span>
                    </div>
                )}
                <svg className="tour-edges" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
                    <defs>
                        <marker id={marker} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                            <path className="tour-arrow" d="M0,0 L10,5 L0,10 z" />
                        </marker>
                        <marker id={`${marker}-on`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                            <path className="tour-arrow on" d="M0,0 L10,5 L0,10 z" />
                        </marker>
                    </defs>
                    {tour.edges.map(edge => {
                        let a = rects.get(edge.from)
                        let b = rects.get(edge.to)
                        if (!a || !b)
                            return null
                        let d: string
                        if (a.lane != b.lane) {
                            let down = b.lane > a.lane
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
                        let classes = [
                            "tour-edge",
                            edge.http ? "http" : "",
                            on ? "active" : "",
                            !on && !(relevant(edge.from) && relevant(edge.to)) ? "dim" : "",
                        ]
                        return (
                            <path
                                key={`${edge.from}>${edge.to}`}
                                className={classes.filter(Boolean).join(" ")}
                                d={d}
                                markerEnd={`url(#${marker}${on ? "-on" : ""})`}
                            />
                        )
                    })}
                </svg>
                {tour.nodes.map(node => {
                    let rect = rects.get(node.id)
                    if (!rect || width == 0)
                        return null
                    let state = !focused ? "" : inStop.has(node.id) ? "instop" : path?.has(node.id) ? "onpath" : "dim"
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
                                <Breakable text={node.label.replace(/\.tsx?$/, "")} />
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
                {tour.stack.map((pr, index) => (
                    <span key={stackKey(pr)}>
                        <i className={`tour-lg tour-pr-${index % 6}`} />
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

/** A label that may wrap between the words of a camelCase name and after each slash. */
function Breakable({ text }: { text: string }) {
    let parts = text.split(/(?<=[a-z])(?=[A-Z])|(?<=\/)/)
    return parts.map((part, index) => (
        <Fragment key={index}>
            {index > 0 && <wbr />}
            {part}
        </Fragment>
    ))
}

/** An element's width, measured again on the next frame after it changes. */
function useWidth(element: React.RefObject<HTMLElement | null>) {
    let [width, setWidth] = useState(0)
    useEffect(() => {
        let observed = element.current
        if (!observed)
            return
        let frame = 0
        let measure = () => {
            cancelAnimationFrame(frame)
            frame = requestAnimationFrame(() => setWidth(observed.clientWidth))
        }
        let observer = new ResizeObserver(measure)
        observer.observe(observed)
        measure()
        return () => {
            observer.disconnect()
            cancelAnimationFrame(frame)
        }
    }, [element])
    return width
}
