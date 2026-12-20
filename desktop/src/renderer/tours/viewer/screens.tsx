import { Checkbox } from "@laneway/ui/kit/Checkbox"
import { useEffect, useId, useState } from "react"
import { Button as AriaButton } from "react-aria-components"
import type { Tour } from "../../../tour/format"
import { useTour, useTourValue } from "./tour-context"

type Screen = Tour["screens"][number]

/**
 * The screen the reader has clicked through to, with its clickable areas, which lead to other screens or say what
 * they do. The areas show unless the reader turns them down to show only under the pointer.
 */
export function ScreenArea() {
    let { controller, host, notify } = useTour()
    let screenId = useTourValue(snapshot => snapshot.screens.screen)
    let showHotspots = useTourValue(snapshot => snapshot.showHotspots)
    let screen = controller.tour.screens.find(candidate => candidate.id == screenId)
    let url = useScreen(host, screen?.image)
    if (!screen)
        return null
    let { width, height } = screen
    return (
        <div className="tour-screen-area">
            <figure className={showHotspots ? "tour-shot" : "tour-shot quiet"}>
                <div className="tour-shot-frame" style={{ aspectRatio: `${width} / ${height}` }}>
                    {url && <img src={url} alt={screen.title} />}
                    {(screen.hotspots ?? []).map((hotspot, index) => {
                        let classes = [
                            "tour-hotspot",
                            hotspot.to ? "" : "ghost",
                            hotspot.x > width * 0.7 ? "right" : "",
                            hotspot.w * hotspot.h > width * height * 0.054 ? "area" : "",
                        ]
                        return (
                            <AriaButton
                                key={index}
                                className={classes.filter(Boolean).join(" ")}
                                aria-label={hotspot.label}
                                style={{
                                    left: `${hotspot.x / width * 100}%`,
                                    top: `${hotspot.y / height * 100}%`,
                                    width: `${hotspot.w / width * 100}%`,
                                    height: `${hotspot.h / height * 100}%`,
                                }}
                                onPress={() => hotspot.to ? controller.goScreen(hotspot.to) : notify(hotspot.label)}
                            >
                                <span className="tour-hotspot-label">{hotspot.label}</span>
                            </AriaButton>
                        )
                    })}
                </div>
                <figcaption>
                    <span>
                        <b>{screen.title}</b>
                        {screen.entry && (
                            <>
                                {" · "}
                                <i>{screen.entry}</i>
                            </>
                        )}
                    </span>
                    <Checkbox isSelected={showHotspots} onChange={controller.setShowHotspots}>Highlight clickable areas</Checkbox>
                </figcaption>
            </figure>
        </div>
    )
}

/** A screenshot's address once the host has it ready; the frame keeps its room meanwhile. */
function useScreen(host: { screen(image: string): Promise<string> }, image: string | undefined) {
    let [loaded, setLoaded] = useState<{ image: string; url: string }>()
    useEffect(() => {
        if (!image)
            return
        let current = true
        void host.screen(image).then(url => current && setLoaded({ image, url }), () => {})
        return () => {
            current = false
        }
    }, [host, image])
    return loaded?.image == image ? loaded?.url : undefined
}

// The mini flow's boxes and the gaps between them, in pixels.
let boxWidth = 96
let boxHeight = 26
let gapX = 10
let gapY = 18

/**
 * Where the reader is in the app: every screen, with the one shown, those clicked through, and the page's own marked,
 * and the step just taken drawn moving. Under it, the trail back, and the requests the screen makes.
 */
export function AppFlow({ inStop }: { inStop: string[] }) {
    let { controller } = useTour()
    let screens = useTourValue(snapshot => snapshot.screens)
    let tour = controller.tour
    let id = useId()
    let byId = new Map(tour.screens.map(screen => [screen.id, screen]))
    let current = screens.screen ? byId.get(screens.screen) : undefined
    if (!current)
        return null
    let place = (screen: Screen) => ({ x: screen.row * (boxWidth + gapX), y: screen.col * (boxHeight + gapY) })
    let width = Math.max(...tour.screens.map(screen => place(screen).x)) + boxWidth
    let height = Math.max(...tour.screens.map(screen => place(screen).y)) + boxHeight
    let trail = screens.trail
    let lastStep = trail.length > 1 ? [trail.at(-2), trail.at(-1)] : undefined
    let edges: { key: string; path: string; on: boolean; label: string }[] = []
    for (let screen of tour.screens) {
        for (let hotspot of screen.hotspots ?? []) {
            let target = hotspot.to ? byId.get(hotspot.to) : undefined
            if (!target)
                continue
            // Each pair of screens is drawn once, from the earlier to the later in the flow.
            let forward = target.col > screen.col || (target.col == screen.col && target.row > screen.row)
            let key = `${screen.id}>${target.id}`
            if (!forward || edges.some(edge => edge.key == key))
                continue
            let on = !!lastStep && ((lastStep[0] == screen.id && lastStep[1] == target.id) || (lastStep[1] == screen.id && lastStep[0] == target.id))
            let a = place(screen)
            let b = place(target)
            let path: string
            if (target.col > screen.col) {
                let from = { x: a.x + boxWidth / 2, y: a.y + boxHeight }
                let to = { x: b.x + boxWidth / 2, y: b.y - 3 }
                let bend = (to.y - from.y) / 2
                path = `M${from.x},${from.y} C${from.x},${from.y + bend} ${to.x},${to.y - bend} ${to.x},${to.y}`
            } else {
                let from = { x: a.x + boxWidth, y: a.y + boxHeight / 2 }
                let to = { x: b.x - 3, y: b.y + boxHeight / 2 }
                let bend = (to.x - from.x) / 2
                path = `M${from.x},${from.y} C${from.x + bend},${from.y} ${to.x - bend},${to.y} ${to.x},${to.y}`
            }
            edges.push({ key, path, on, label: hotspot.label })
        }
    }
    let marker = `${id}-arrow`
    return (
        <section className="tour-flowbox" aria-label="Where you are in the app">
            <h4>Where you are in the app</h4>
            <div className="tour-mini" style={{ width, height }}>
                <svg className="tour-edges" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
                    <defs>
                        <marker id={marker} viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="7" markerHeight="7" orient="auto">
                            <path className="tour-arrow" d="M0,0 L10,5 L0,10 z" />
                        </marker>
                        <marker
                            id={`${marker}-on`}
                            viewBox="0 0 10 10"
                            refX="9"
                            refY="5"
                            markerUnits="userSpaceOnUse"
                            markerWidth="7"
                            markerHeight="7"
                            orient="auto"
                        >
                            <path className="tour-arrow on" d="M0,0 L10,5 L0,10 z" />
                        </marker>
                    </defs>
                    {edges.map(edge => (
                        <path
                            key={edge.key}
                            className={edge.on ? "tour-flow-edge on" : "tour-flow-edge"}
                            d={edge.path}
                            markerEnd={`url(#${marker}${edge.on ? "-on" : ""})`}
                        />
                    ))}
                </svg>
                {tour.screens.map(screen => {
                    let { x, y } = place(screen)
                    let classes = [
                        "tour-box",
                        screen.id == current.id ? "here" : "",
                        inStop.includes(screen.id) ? "instop" : "",
                        trail.includes(screen.id) ? "visited" : "",
                    ]
                    return (
                        <AriaButton
                            key={screen.id}
                            className={classes.filter(Boolean).join(" ")}
                            style={{ left: x, top: y, width: boxWidth, height: boxHeight }}
                            aria-label={screen.title}
                            onPress={() => controller.goScreen(screen.id)}
                        >
                            {screen.short}
                        </AriaButton>
                    )
                })}
            </div>
            <div className="tour-flow-key">
                <span>
                    <i className="tour-key-here" />here
                </span>
                {inStop.length > 0 && (
                    <span>
                        <i className="tour-key-instop" />this step's screens
                    </span>
                )}
            </div>
            <div className="tour-trail">
                {trail.map((step, index) =>
                    index == trail.length - 1
                        ? <span key={step} className="current">{byId.get(step)?.short}</span>
                        : (
                            <span key={step}>
                                <AriaButton className="tour-trail-step" onPress={() => controller.trailTo(index)}>{byId.get(step)?.short}</AriaButton>
                                <span aria-hidden="true">→</span>
                            </span>
                        )
                )}
            </div>
            <div className="tour-requests">
                {current.requests?.length
                    ? current.requests.map(request => <code key={request}>{request}</code>)
                    : <code>No request: handled in the browser</code>}
            </div>
        </section>
    )
}
