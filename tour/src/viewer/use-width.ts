import { type RefObject, useEffect, useState } from "react"

/**
 * An element's width, measured again on the next frame after it changes, so a layout that follows it never resizes
 * what's observed within the observer's callback. It's 0 until measured, and while the element isn't laid out.
 */
export function useWidth(element: RefObject<HTMLElement | null>) {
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
