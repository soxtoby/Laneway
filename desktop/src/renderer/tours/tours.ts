import type { AISettings, DiffSource, FileDiffPage, FileImagePage, FileVersion, GenerateTour, RemoteImageResult, TourDiff } from "@laneway/shared"
import type { FileDiffLoadedChangedFiles } from "@pierre/diffs"
import { parseTour, stackKey, type Tour, type TourFile } from "../../tour/format"
import { readDiffImage, readFileVersion } from "../inspection/diff-readers"
import { errorMessage, type Notice } from "../state/notice"
import { createStore, type Store } from "../state/store"
import type { BranchWorkspace } from "../workspace/branch-workspace"
import { createTourController, type Preferences, type TourController } from "./viewer/tour-controller"
import type { TourStanding } from "./viewer/tour-viewer"

/** A tour open in its Tour Column, from its opening until the column closes. */
export interface TourSession {
    tourId: string
    repositoryId: string
    tour: Tour
    controller: TourController
    /** The address a screenshot shows from, read once. */
    screen(image: string): Promise<string>
    /** A file as it was at the tour's base and at its head, read from those commits here. */
    readContext(file: TourFile, signal: AbortSignal): Promise<FileDiffLoadedChangedFiles>
    /** A changed picture's or audio file's two versions, read from those commits here. */
    readImage(file: TourFile, signal: AbortSignal, fetchLfs?: boolean): Promise<FileImagePage>
    /** A picture a Markdown document shows, from either side of the tour's change here. */
    readMarkdownPicture(file: TourFile, side: "old" | "new", path: string): Promise<FileVersion>
    readRemoteImage(url: string): Promise<RemoteImageResult>
    openLink(url: string): void
    /** How the tour stands against its commits here, once main has checked it. */
    standing(): TourStanding | undefined
    subscribe(listener: () => void): () => void
    dispose(): void
}

export let tourColumnWidth = 960
export let minimumTourColumnWidth = 480

type TourApi = Pick<
    Window["laneway"],
    | "generateTour"
    | "cancelTourGeneration"
    | "onTourProgress"
    | "readTourImage"
    | "checkTour"
    | "closeTour"
    | "readFileVersion"
    | "readFileImage"
    | "readRemoteImage"
    | "cancelInspection"
    | "openLink"
>

/**
 * A Tour Column: a tour in a column of its own in its repository's row, after the column its diff was open in, while
 * that stays open, or after every column.
 */
export interface TourColumnView {
    id: string
    session: TourSession
    width: number
    /** The Workspace Column it follows while that column is open. */
    afterId?: string
}

/** A repository's Tour Columns. */
export interface ToursSnapshot {
    columns: TourColumnView[]
    /** The Tour Column filling the row's view. A Workspace Column maximized after it takes its place. */
    maximizedId?: string
    /**
     * The Tour Column that comes into view once it shows, taking focus when `focus` says; `serial` rises each time one
     * is to.
     */
    focused?: { id: string; serial: number; focus: boolean }
    /** The Tour Column whose tab is selected, until a Workspace Column takes focus. */
    selectedId?: string
}

/** A tour being generated, from when its agent starts until it finishes or is cancelled. */
export interface TourGeneration {
    id: string
    /** What the agent is thinking or saying at the moment, empty until it has. */
    trace: string
    /** Cancelled, and waiting for its agent to stop. */
    cancelling: boolean
}

/** A tour to ask for: a diff's, or an open tour's again. The provider comes from the settings. */
export type TourRequest = Omit<TourDiff, "provider"> | { regenerate: string }

export interface Tours {
    subscribe(listener: () => void): () => void
    /** The tours being generated, in the order their agents started. */
    generations: Store<TourGeneration[]>
    /** Stops a generation's agent. Its tour doesn't open, and nothing reports it as a failure. */
    cancelGeneration(id: string): void
    /** A repository's Tour Columns: the same object until they change. */
    snapshotFor(repositoryId: string): ToursSnapshot
    /**
     * Asks for a diff's tour, saved or generated, and opens it in a Tour Column of the repository, or brings the one
     * already showing it into view. Regenerating replaces the tour in its column, and opens the settings instead when
     * they name no provider to regenerate with.
     */
    open(repositoryId: string, generate: { request: TourRequest; afterId?: string }): Promise<void>
    /** Closes a Tour Column, ending its tour's session. */
    close(id: string): void
    resize(id: string, width: number): void
    /** Lets a Tour Column fill the row's view, restoring any maximized Workspace Column; or restores it when it does. */
    toggleMaximized(id: string): void
    /** Selects a Tour Column's tab, and with `reveal`, brings the column into view, giving it focus with `focus`. */
    select(id: string, reveal?: boolean, focus?: boolean): void
    /** Leaves a repository's tabs to its Workspace Columns. */
    deselect(repositoryId: string): void
    /** Ends every tour open in a repository, as when it closes. */
    closeRepository(repositoryId: string): void
    dispose(): void
}

let none: ToursSnapshot = { columns: [] }

export function createTours({ api, columns, notify, provider, openSettings }: {
    api: TourApi
    columns: BranchWorkspace
    notify(notice: Notice): void
    /** The provider the settings name for tours, if any. */
    provider(): AISettings["provider"] | undefined
    openSettings(): void
}): Tours {
    let store = createStore(0)
    let repositories = new Map<string, ToursSnapshot>()
    let serial = 0
    // Rises each time a repository's tours end, so a tour still opening there when they did doesn't open after them.
    let closings = new Map<string, number>()
    let disposed = false
    // A saved tour opens without generating, so a generation shows from its agent's first progress.
    let generations = createStore<TourGeneration[]>([])
    let asked = new Set<string>()
    let unfollow = api.onTourProgress(({ generationId, trace }) => {
        if (!asked.has(generationId))
            return
        let current = generations.snapshot()
        let known = current.some(generation => generation.id == generationId)
        generations.publish(
            known
                ? current.map(generation => generation.id == generationId ? { ...generation, trace } : generation)
                : [...current, { id: generationId, trace, cancelling: false }],
        )
    })

    // Asks main for a diff's tour, following its generation, when it needs one, until that ends.
    async function generated(repositoryId: string, request: GenerateTour) {
        let id = crypto.randomUUID()
        asked.add(id)
        try {
            return await api.generateTour(repositoryId, request, id)
        } finally {
            asked.delete(id)
            let current = generations.snapshot()
            if (current.some(generation => generation.id == id))
                generations.publish(current.filter(generation => generation.id != id))
        }
    }

    function change(repositoryId: string, next: ToursSnapshot) {
        if (next.columns.length == 0)
            repositories.delete(repositoryId)
        else
            repositories.set(repositoryId, next)
        store.publish(store.snapshot() + 1)
    }

    function find(id: string) {
        for (let [repositoryId, snapshot] of repositories) {
            let view = snapshot.columns.find(candidate => candidate.id == id)
            if (view)
                return { repositoryId, snapshot, view }
        }
        return undefined
    }

    // The column already showing a tour, which opening it again shows instead.
    function showing(repositoryId: string, tour: Tour) {
        let identity = tourIdentity(tour)
        return repositories.get(repositoryId)?.columns.find(({ session }) => tourIdentity(session.tour) == identity)
    }

    function focus(snapshot: ToursSnapshot, id: string, takeFocus = true): ToursSnapshot {
        return { ...snapshot, focused: { id, serial: ++serial, focus: takeFocus }, selectedId: id }
    }

    // A Workspace Column maximized while a Tour Column is takes its place, and one taking focus takes the tabs'
    // selection.
    let focusedId = columns.snapshot().focusedId
    let unsubscribe = columns.subscribe(() => {
        let { repositoryId, maximizedId, focusedId: now } = columns.snapshot()
        let moved = now != focusedId
        focusedId = now
        let snapshot = repositoryId ? repositories.get(repositoryId) : undefined
        if (!repositoryId || !snapshot)
            return
        if (maximizedId && snapshot.maximizedId)
            snapshot = { ...snapshot, maximizedId: undefined }
        if (moved && snapshot.selectedId)
            snapshot = { ...snapshot, selectedId: undefined }
        if (snapshot != repositories.get(repositoryId))
            change(repositoryId, snapshot)
    })

    let tours: Tours = {
        subscribe: store.subscribe,
        generations,
        cancelGeneration(id) {
            let current = generations.snapshot()
            if (!current.some(generation => generation.id == id && !generation.cancelling))
                return
            generations.publish(current.map(generation => generation.id == id ? { ...generation, cancelling: true } : generation))
            void api.cancelTourGeneration(id)
        },
        snapshotFor: repositoryId => repositories.get(repositoryId) ?? none,
        async open(repositoryId, generate) {
            let closing = closings.get(repositoryId) ?? 0
            let replacing = "regenerate" in generate.request ? generate.request.regenerate : undefined
            let chosen = provider()
            if (replacing && !chosen)
                return openSettings()
            let request: GenerateTour = "regenerate" in generate.request
                ? { regenerate: generate.request.regenerate, provider: chosen! }
                : { ...generate.request, provider: chosen }
            let opened
            try {
                opened = await generated(repositoryId, request)
            } catch (error) {
                return notify({ code: "tour.open.failed", message: errorMessage(error) })
            }
            if (!opened.ok) {
                if (opened.needsProvider)
                    return openSettings()
                if (!opened.cancelled)
                    notify({ code: "tour.open.failed", message: opened.reason ?? "The tour couldn't be opened.", output: opened.output })
                return
            }
            let { tourId } = opened
            if (disposed || (closings.get(repositoryId) ?? 0) != closing)
                return void api.closeTour(tourId)
            let parsed = parseTour(opened.tour)
            if (!parsed.ok) {
                void api.closeTour(tourId)
                return notify({ code: "tour.refused", message: "This tour can't be shown.", output: parsed.problems.join("\n") })
            }
            let tour = parsed.value
            let already = showing(repositoryId, tour)
            if (replacing && already?.session.tourId != replacing)
                return void api.closeTour(tourId)
            if (!replacing && columns.snapshot().repositoryId == repositoryId && columns.snapshot().maximizedId)
                columns.restore()
            let current = repositories.get(repositoryId) ?? none
            if (already && !replacing) {
                void api.closeTour(tourId)
                let maximizedId = current.maximizedId == already.id ? already.id : undefined
                return change(repositoryId, focus({ ...current, maximizedId }, already.id))
            }
            let session = createSession(api, repositoryId, tourId, tour, message => notify({ code: "tour.notice", message, transient: true }))
            if (already) {
                already.session.dispose()
                return change(repositoryId, {
                    ...current,
                    columns: current.columns.map(view => view == already ? { ...view, session } : view),
                })
            }
            let id = `tour:${tourId}`
            let { afterId } = generate
            change(
                repositoryId,
                focus({
                    ...current,
                    maximizedId: undefined,
                    columns: [...current.columns, { id, session, width: tourColumnWidth, ...afterId ? { afterId } : {} }],
                }, id),
            )
        },
        close(id) {
            let found = find(id)
            if (!found)
                return
            found.view.session.dispose()
            let { snapshot } = found
            change(found.repositoryId, {
                ...snapshot,
                columns: snapshot.columns.filter(view => view.id != id),
                maximizedId: snapshot.maximizedId == id ? undefined : snapshot.maximizedId,
                focused: snapshot.focused?.id == id ? undefined : snapshot.focused,
                selectedId: snapshot.selectedId == id ? undefined : snapshot.selectedId,
            })
        },
        resize(id, width) {
            let found = find(id)
            if (!found)
                return
            let { snapshot } = found
            change(found.repositoryId, {
                ...snapshot,
                columns: snapshot.columns.map(view => view.id == id ? { ...view, width: Math.max(minimumTourColumnWidth, Math.round(width)) } : view),
            })
        },
        toggleMaximized(id) {
            let found = find(id)
            if (!found)
                return
            let maximized = found.snapshot.maximizedId != id
            if (maximized && columns.snapshot().repositoryId == found.repositoryId)
                columns.restore()
            change(found.repositoryId, { ...repositories.get(found.repositoryId)!, maximizedId: maximized ? id : undefined })
        },
        select(id, reveal, takeFocus = false) {
            let found = find(id)
            if (found && (reveal || found.snapshot.selectedId != id))
                change(found.repositoryId, reveal ? focus(found.snapshot, id, takeFocus) : { ...found.snapshot, selectedId: id })
        },
        deselect(repositoryId) {
            let snapshot = repositories.get(repositoryId)
            if (snapshot?.selectedId)
                change(repositoryId, { ...snapshot, selectedId: undefined })
        },
        closeRepository(repositoryId) {
            closings.set(repositoryId, (closings.get(repositoryId) ?? 0) + 1)
            let snapshot = repositories.get(repositoryId)
            if (!snapshot)
                return
            for (let view of snapshot.columns)
                view.session.dispose()
            change(repositoryId, none)
        },
        dispose() {
            disposed = true
            unsubscribe()
            unfollow()
            generations.clear()
            for (let repositoryId of [...repositories.keys()])
                tours.closeRepository(repositoryId)
            store.clear()
        },
    }
    return tours
}

/**
 * A repository's row in order: each Workspace Column, then the Tour Columns opened beside it, then the Tour Columns
 * whose column has closed, as they opened.
 */
export function rowOrder<Column extends { id: string }>(open: Column[], tours: TourColumnView[]) {
    let placed = new Set(open.map(column => column.id))
    return [
        ...open.flatMap(column => [
            { kind: "column" as const, column },
            ...tours.filter(view => view.afterId == column.id).map(view => ({ kind: "tour" as const, view })),
        ]),
        ...tours.filter(view => !view.afterId || !placed.has(view.afterId)).map(view => ({ kind: "tour" as const, view })),
    ]
}

function tourIdentity(tour: Tour) {
    return JSON.stringify([tour.repository.url, tour.base.sha, tour.stack.map(pr => pr.head.sha)])
}

function createSession(api: TourApi, repositoryId: string, tourId: string, tour: Tour, notify: (message: string) => void): TourSession {
    // A file's change as the tour shows it: from its base to its head, or, unchanged, its own commit.
    let sourceOf = (file: TourFile): DiffSource => {
        let pr = tour.stack.find(entry => stackKey(entry) == file.pr)
        return { kind: "comparison", fromObjectId: pr?.base.sha ?? file.sha, toObjectId: pr?.head.sha ?? file.sha }
    }
    let pageOf = (file: TourFile): FileDiffPage => ({
        source: sourceOf(file),
        file: {
            path: file.path,
            status: file.status == "unchanged" ? "modified" : file.status,
            staged: false,
            unstaged: false,
            untracked: false,
            ignored: false,
            conflicted: false,
        },
        view: "combined",
        version: file.sha,
        lines: [],
        summary: [],
        selectable: false,
    })
    let screens = new Map<string, Promise<string>>()
    let disposed = false
    let standing: TourStanding | undefined
    let listeners = new Set<() => void>()
    // The tour's check runs once it's open: its patches, files, and excerpts against its commits in this repository.
    void api.checkTour(tourId, repositoryId).then(result => {
        if (disposed)
            return
        if (!result.ok)
            return notify(`This tour couldn't be checked against its commits: ${result.reason}`)
        let { check } = result
        standing = check.state == "checked"
            ? check
            : check.state == "unchecked"
            // A tour of Working Changes or a stash is of trees no commit here holds.
            ? { state: "snapshot" }
            : { state: "mismatch", where: "in this repository", problems: check.problems }
        for (let listener of listeners)
            listener()
    }, error => {
        if (!disposed)
            notify(`This tour couldn't be checked against its commits: ${errorMessage(error)}`)
    })
    return {
        tourId,
        repositoryId,
        tour,
        controller: createTourController(tour, preferences, notify),
        screen(image) {
            let address = screens.get(image)
            if (!address) {
                address = api.readTourImage(tourId, image).then(result => {
                    if (!result.ok)
                        throw new Error(result.reason)
                    let url = URL.createObjectURL(new Blob([result.bytes as Uint8Array<ArrayBuffer>], { type: result.mimeType }))
                    if (disposed)
                        URL.revokeObjectURL(url)
                    return url
                })
                screens.set(image, address)
            }
            return address
        },
        async readContext(file, signal) {
            if (file.pr == undefined)
                throw new Error("This file isn't one the tour's change touches.")
            let source = sourceOf(file)
            let text = async (side: "old" | "new") => {
                let content = await readFileVersion(api, repositoryId, { source, path: file.path, side }, signal)
                if (content.state == "missing")
                    return ""
                if (content.state != "ready")
                    throw new Error(content.state == "lfs" ? "Git LFS hasn't downloaded this file." : content.reason)
                return new TextDecoder().decode(content.bytes)
            }
            let [old, current] = await Promise.all([text("old"), text("new")])
            return { oldFile: { name: file.path, contents: old }, newFile: { name: file.path, contents: current } }
        },
        readImage: (file, signal, fetchLfs) => readDiffImage(api, repositoryId, pageOf(file), signal, fetchLfs),
        readMarkdownPicture: (file, side, path) => readFileVersion(api, repositoryId, { source: sourceOf(file), view: "combined", side, path, fetchLfs: true }),
        readRemoteImage: url => api.readRemoteImage(url),
        openLink: url => void api.openLink(url),
        standing: () => standing,
        subscribe(listener) {
            listeners.add(listener)
            return () => listeners.delete(listener)
        },
        dispose() {
            disposed = true
            for (let address of screens.values())
                void address.then(url => URL.revokeObjectURL(url), () => {})
            void api.closeTour(tourId)
        },
    }
}

// A reader's preferences in tours, such as whether a screen's hotspots show, stay on this computer; where storage is
// off, they last until Laneway quits.
let remembered = new Map<string, string>()
let preferences: Preferences = {
    get(key) {
        try {
            return localStorage.getItem(`laneway-tour.${key}`) ?? remembered.get(key)
        } catch {
            return remembered.get(key)
        }
    },
    set(key, value) {
        remembered.set(key, value)
        try {
            localStorage.setItem(`laneway-tour.${key}`, value)
        } catch {
            // Remembered until Laneway quits.
        }
    },
}
