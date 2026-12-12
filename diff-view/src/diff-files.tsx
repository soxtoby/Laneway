import { createContext, type RefObject, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react"

// A scrolling list of files' diffs: drawing each file once it nears the view, gliding to a chosen file, and marking the
// file at the top. Each file is a section marked `data-diff-path` with its path, and its header is a `.diff-toolbar`,
// which may pin at a `top` below a group's heading; the scroller carries `data-gliding` while a glide passes files.

/** Keys that scroll the list, which hand it back to the user from a glide or a marked file. */
export let scrollingKeys = ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]

// The first visible files draw their toolbars at once, so opening a column draws nothing twice. Others draw a few a
// frame, nearest the view first, so a glide arriving among many folded files doesn't stall.
export let eagerFiles = 3
let toolbarsPerFrame = 3

interface Nearby {
    /** Calls `near` once `element` comes within the column's height of its view. */
    observe(element: Element, near: () => void): () => void
    disconnect(): void
}

export let NearbyContext = createContext<Nearby | undefined>(undefined)

/** One observer for every file in a column, rather than one each. */
export function useNearby(scroller: RefObject<HTMLElement | null>) {
    let [nearby] = useState<Nearby>(() => {
        let waiting = new Map<Element, () => void>()
        // Files near the view while a glide passes them, which draw once it slows near its file, unless they've gone.
        let passed = new Set<Element>()
        let observer: IntersectionObserver | undefined
        let lifetime = new AbortController()
        let queued = new Set<Element>()
        let frame: number | undefined
        let draw = () => {
            frame = undefined
            let root = scroller.current
            if (!root)
                return
            let view = root.getBoundingClientRect()
            let distance = (element: Element) => {
                let box = element.getBoundingClientRect()
                return box.bottom < view.top ? view.top - box.bottom : box.top - view.bottom
            }
            let nearest = [...queued].map(element => ({ element, distance: distance(element) })).sort((a, b) => a.distance - b.distance)
            for (let { element } of nearest.slice(0, toolbarsPerFrame)) {
                queued.delete(element)
                waiting.get(element)?.()
            }
            if (queued.size)
                frame = requestAnimationFrame(draw)
        }
        let promote = (element: Element) => {
            queued.add(element)
            frame ??= requestAnimationFrame(draw)
        }
        let arrive = () => {
            if (scroller.current?.hasAttribute("data-gliding"))
                return
            for (let element of passed)
                promote(element)
            passed.clear()
        }
        // Files observe from their effects, between diffs drawing their spacers, so asking each time whether the column
        // has layout would lay it out again for each file. One answer serves every file observed in the same pass.
        let laidOut: boolean | undefined
        let hasLayout = (root: HTMLElement) => {
            if (laidOut == undefined) {
                laidOut = root.clientHeight > 0
                queueMicrotask(() => laidOut = undefined)
            }
            return laidOut
        }
        return {
            observe(element, near) {
                let root = scroller.current
                // Without layout, as in tests, every file is near.
                if (!root || !hasLayout(root)) {
                    near()
                    return () => {}
                }
                if (!observer) {
                    observer = new IntersectionObserver(entries => {
                        for (let entry of entries) {
                            if (!entry.isIntersecting) {
                                passed.delete(entry.target)
                                queued.delete(entry.target)
                            } else if (root.hasAttribute("data-gliding"))
                                passed.add(entry.target)
                            else
                                promote(entry.target)
                        }
                    }, { root, rootMargin: "100% 0px" })
                    root.addEventListener("scroll", arrive, { passive: true, signal: lifetime.signal })
                }
                waiting.set(element, near)
                observer.observe(element)
                return () => {
                    waiting.delete(element)
                    passed.delete(element)
                    queued.delete(element)
                    observer?.unobserve(element)
                }
            },
            disconnect() {
                observer?.disconnect()
                lifetime.abort()
                if (frame != undefined)
                    cancelAnimationFrame(frame)
            },
        }
    })
    useEffect(() => () => nearby.disconnect(), [nearby])
    return nearby
}

/** Whether a file has come within the column's height of its view; once it has, it stays near. */
export function useNear(section: RefObject<HTMLElement | null>, eager: boolean) {
    let nearby = useContext(NearbyContext)
    let [near, setNear] = useState(eager || !nearby)
    useEffect(() => {
        let element = section.current
        if (near || !element || !nearby)
            return
        return nearby.observe(element, () => setNear(true))
    }, [section, near, nearby])
    return near
}

/** A file chosen to scroll to; `serial` rises each time one is chosen, though it may be the same file again. */
export interface DiffFocus {
    path: string
    serial: number
}

/**
 * Scrolls a chosen file's toolbar to the top of the column's files, and marks it as it arrives. Diffs above it push it
 * down as they load, so the column keeps aiming at it until they have all loaded; the returned function stops it early.
 * `paths` are the files in the order they're listed.
 */
export function useArrival(scroller: RefObject<HTMLElement | null>, focus: DiffFocus | undefined, paths: string[], loading: (path: string) => boolean) {
    let seen = useRef<number>(undefined)
    let opened = useRef(false)
    let aiming = useRef(false)
    let gliding = useRef<Glide>(undefined)
    useEffect(() => () => gliding.current?.stop(), [])
    useLayoutEffect(() => {
        let element = scroller.current
        let opening = !opened.current
        opened.current = true
        if (!focus || !element)
            return
        let arrived = seen.current != focus.serial
        if (arrived) {
            seen.current = focus.serial
            aiming.current = true
        }
        if (!aiming.current)
            return
        let target = [...element.querySelectorAll<HTMLElement>("[data-diff-path]")].find(candidate => candidate.dataset.diffPath == focus.path)
        if (!target)
            return
        let toolbar = target.querySelector<HTMLElement>(".diff-toolbar")
        // Under a group's heading the toolbar pins below it, so the file stops there to keep the heading in view.
        let pinned = toolbar ? parseFloat(getComputedStyle(toolbar).top) || 0 : 0
        let distance = () => target.getBoundingClientRect().top - element.getBoundingClientRect().top - pinned
        // A chosen file glides into place, unless motion is reduced or there's no layout to glide through. While it
        // glides, its place is measured again each frame, so it follows the diffs above it as they draw.
        if (!opening && arrived && element.clientHeight > 0 && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
            gliding.current ??= glide(element, () => gliding.current = undefined)
            gliding.current.to(distance)
        } else if (!gliding.current) {
            element.scrollTo({ top: element.scrollTop + distance(), behavior: "instant" })
        }
        if (arrived)
            highlight(toolbar)
        let above = paths.slice(0, paths.indexOf(focus.path) + 1)
        if (above.every(path => !loading(path)))
            aiming.current = false
    })
    return useCallback(() => {
        aiming.current = false
        gliding.current?.stop()
    }, [])
}

interface Glide {
    /** Retargets the glide, keeping its speed: `distance` measures how far the column still has to go. */
    to(distance: () => number): void
    stop(): void
}

// The spring's angular frequency, per millisecond: a glide settles in about half a second whatever the distance.
let springRate = 0.015

/**
 * Scrolls `element` toward a target on a critically damped spring, as Pierre's CodeView does. The target is measured
 * again each frame, and the browser's scroll anchoring, which moves the column as diffs above the view draw, carries
 * the glide with it, so it lands where the target ends up rather than where it was when it started. While it is more
 * than a screen from the target it marks the column `data-gliding`, so the files it passes draw nothing; once it is
 * near, a scroll event has those around the target draw as the glide slows into place.
 */
function glide(element: HTMLElement, settled: () => void): Glide {
    let passing = (fast: boolean) => {
        if (fast == element.hasAttribute("data-gliding"))
            return
        element.toggleAttribute("data-gliding", fast)
        if (!fast)
            element.dispatchEvent(new Event("scroll"))
    }
    let distance = () => 0
    let position = element.scrollTop
    let velocity = 0
    let written = position
    let last = performance.now()
    let request = requestAnimationFrame(function step(now) {
        position += element.scrollTop - written
        let destination = element.scrollTop + distance()
        let elapsed = Math.max(0, now - last)
        last = now
        let decay = Math.exp(-springRate * elapsed)
        let displacement = position - destination
        let spring = velocity + springRate * displacement
        position = destination + (displacement + spring * elapsed) * decay
        velocity = (spring * (1 - springRate * elapsed) - springRate * displacement) * decay
        if (Math.abs(destination - position) <= 0.5 && Math.abs(velocity) <= 0.05) {
            element.scrollTop = destination
            passing(false)
            settled()
            return
        }
        passing(Math.abs(destination - position) > element.clientHeight)
        element.scrollTop = position
        written = element.scrollTop
        request = requestAnimationFrame(step)
    })
    return {
        to(next) {
            distance = next
        },
        stop() {
            cancelAnimationFrame(request)
            passing(false)
            settled()
        },
    }
}

// The attribute restarts the toolbar's arrival animation; React doesn't manage it, so renders leave it alone.
function highlight(toolbar: HTMLElement | null) {
    if (!toolbar)
        return
    toolbar.removeAttribute("data-arrived")
    void toolbar.offsetWidth
    toolbar.setAttribute("data-arrived", "")
    toolbar.addEventListener("animationend", () => toolbar.removeAttribute("data-arrived"), { once: true })
}

/**
 * Reports the file whose diff is at the top of the column's files, after each render and as they scroll. While the
 * column scrolls to a chosen file, which stays marked, the files it passes aren't reported; `release` hands the mark
 * back to the column once the user scrolls it, with the wheel, the keyboard, or the pointer.
 */
export function useScrollSpy(scroller: RefObject<HTMLElement | null>, focus: DiffFocus | undefined, report: (path: string) => void) {
    let seen = useRef<number>(undefined)
    let held = useRef(false)

    let update = () => {
        let element = scroller.current
        if (held.current || !element)
            return
        if (!element.scrollTop) {
            let first = element.querySelector<HTMLElement>("[data-diff-path]")?.dataset.diffPath
            if (first)
                report(first)
            return
        }
        // Grouped, toolbars pin under the group heading, so a file is at the top where arrival leaves it: under that heading.
        let toolbar = element.querySelector<HTMLElement>(".diff-toolbar")
        let top = element.getBoundingClientRect().top + (toolbar ? parseFloat(getComputedStyle(toolbar).top) || 0 : 0)
        // Each section is measured only if the search reaches it.
        let sections = [...element.querySelectorAll<HTMLElement>("[data-diff-path]")].map(section => ({
            path: section.dataset.diffPath!,
            get top() {
                return section.getBoundingClientRect().top - top
            },
        }))
        let path = shownFile(sections)
        if (path)
            report(path)
    }

    // Runs after `useArrival` has scrolled to a newly chosen file, and checks again once diffs load and fold.
    useLayoutEffect(() => {
        if (focus && focus.serial != seen.current) {
            seen.current = focus.serial
            held.current = true
        }
        update()
    })

    let release = () => {
        held.current = false
    }
    return { update, release }
}

/**
 * The file at the top of a diff column: the last whose section starts at or above the top of the files, given each
 * section's top relative to it, or the first while none has reached it. A pixel's leeway allows for fractional
 * scrolling. Files too short to reach the top at the end of the column are only marked by choosing them. Sections
 * run down the column, so halving finds it, reading few of their tops.
 */
export function shownFile(sections: { path: string; top: number }[]) {
    let below = 0
    let above = sections.length
    while (below < above) {
        let middle = (below + above) >> 1
        if (sections[middle]!.top <= 1)
            below = middle + 1
        else
            above = middle
    }
    return (sections[below - 1] ?? sections[0])?.path
}
