import type { FileImagePage, FileVersion, RemoteImageResult } from "@laneway/shared"
import type { FileDiffLoadedChangedFiles } from "@pierre/diffs"
import { createContext, type ReactNode, type RefObject, useContext, useSyncExternalStore } from "react"
import type { StackKey, TourFile } from "../../../tour/format"
import type { DiffDisplay } from "../../diffs/diff-panel"
import type { TourController, TourSnapshot } from "./tour-controller"

/**
 * What a page that hosts the viewer provides: a tour's screenshots, and how links leave the viewer. A host with the
 * tour's repository can give more: tools for its files, their versions, and how its pull requests stand now.
 */
export interface TourHost {
    /** A screenshot's address, from its path beside the tour, once it's ready to show. */
    screen(image: string): Promise<string>
    /** Opens a page on the web, such as a pull request's, outside the viewer. */
    openLink(url: string): void
    /** A file's tools; without them a card offers VS Code from a folder the reader chooses, copying its path, and GitHub. */
    fileTools?(file: TourFile, line: number): ReactNode
    /**
     * A file's two versions in its pull request, so its whole diff can show the lines between its hunks, and a Markdown
     * document can show rendered.
     */
    readContext?(file: TourFile, signal: AbortSignal): Promise<FileDiffLoadedChangedFiles>
    /** A changed picture's or audio file's two versions, so they can be compared; without it, one is only said to have changed. */
    readImage?(file: TourFile, signal: AbortSignal, fetchLfs?: boolean): Promise<FileImagePage>
    /** A picture a rendered Markdown document shows, by its path in the repository, from either side of its change. */
    readMarkdownPicture?(file: TourFile, side: "old" | "new", path: string): Promise<FileVersion>
    /** A picture a rendered Markdown document shows from the web. */
    readRemoteImage?(url: string): Promise<RemoteImageResult>
    /** What the top bar adds to a stack entry, such as that its branch has moved on since the tour. */
    stackStatus?(pr: StackKey): ReactNode
}

/** How a tour stands against its commits `where` its host read them, such as "on GitHub" or "in this repository". */
export type TourStanding =
    | { state: "checked" }
    | { state: "snapshot" }
    | { state: "unchecked"; where: string }
    | { state: "mismatch"; where: string; problems: string[] }

export interface TourScope {
    controller: TourController
    host: TourHost
    /** How the cards' diffs show, by card ID, for diff-view's controls. */
    diffs: DiffDisplay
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
