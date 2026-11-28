import { createContext, type RefObject, useContext, useSyncExternalStore } from "react"
import type { TourController, TourSnapshot } from "./tour-controller"

/** What a page that hosts the viewer provides: where a tour's screenshots are. */
export interface TourHost {
    /** A screenshot's address, from its path beside the tour. */
    screenUrl(image: string): string
}

export interface TourScope {
    controller: TourController
    host: TourHost
    /** The element the pages scroll in, whose position the controller is handed when a reader might leave. */
    scroller: RefObject<HTMLElement | null>
    /** Marks the code map node whose file the pointer is over, or none. */
    hover(node: string | undefined): void
    notify(message: string): void
}

export let TourContext = createContext<TourScope | undefined>(undefined)

export function useTour() {
    let scope = useContext(TourContext)
    if (!scope)
        throw new Error("A tour's views need a TourContext.")
    return scope
}

/** One value from the controller's snapshot, re-rendering only when that value changes. */
export function useTourValue<V>(select: (snapshot: TourSnapshot) => V) {
    let { controller } = useTour()
    return useSyncExternalStore(controller.subscribe, () => select(controller.snapshot()))
}

export function scrollTopOf(scope: TourScope) {
    return scope.scroller.current?.scrollTop ?? 0
}
