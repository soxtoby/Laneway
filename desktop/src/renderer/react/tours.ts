import { parseTour, stackKey, stackLabel, type Tour, type TourFile } from "@laneway/tour/format"
import type { TourStanding } from "@laneway/tour/viewer"
import { createTourController, type Preferences, type TourController } from "@laneway/tour/viewer-controller"
import type { FileDiffLoadedChangedFiles } from "@pierre/diffs"
import type { BranchWorkspace } from "./branch-workspace"
import { readFileVersion } from "./diff-readers"
import type { Inspection } from "./inspection"
import { errorMessage, type Notice } from "./notice"
import { type TourBranch, tourBranches } from "./tour-branches"
import { workspaceGraph } from "./worktree-columns"

/** A tour open in its Tour Column, from its opening until the column closes. */
export interface TourSession {
    tourId: string
    repositoryId: string
    tour: Tour
    controller: TourController
    /** Each of the tour's pull requests, from the one on the base up, with the branch here that holds its head. */
    branches: TourBranch[]
    /** The address a screenshot shows from, read once. */
    screen(image: string): Promise<string>
    /** A pull request's file as it was where the pull request forks and at its head, read from those commits here. */
    readContext(file: TourFile, signal: AbortSignal): Promise<FileDiffLoadedChangedFiles>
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
    "openTour" | "readTourImage" | "checkTour" | "closeTour" | "readBranchGraph" | "readBranchHistory" | "readFileVersion" | "cancelInspection" | "openLink"
>

export interface Tours {
    /**
     * Asks for a tour and opens it in a repository, beside the column of the branch its top pull request proposes,
     * opening that column if it isn't. A tour no branch here holds the top of is refused.
     */
    open(repositoryId: string): Promise<void>
}

export function createTours({ api, columns, inspection, notify }: {
    api: TourApi
    columns: BranchWorkspace
    inspection: Inspection
    notify(notice: Notice): void
}): Tours {
    return {
        async open(repositoryId) {
            let opened
            try {
                opened = await api.openTour()
            } catch (error) {
                return notify({ code: "tour.open.failed", message: errorMessage(error) })
            }
            if (!opened.ok) {
                if (!opened.cancelled)
                    notify({ code: "tour.open.failed", message: opened.reason ?? "The tour couldn't be opened." })
                return
            }
            let { tourId } = opened
            let refuse = (message: string, output?: string) => {
                void api.closeTour(tourId)
                notify({ code: "tour.refused", message, output })
            }
            let parsed = parseTour(opened.tour)
            if (!parsed.ok)
                return refuse("This tour can't be shown.", parsed.problems.join("\n"))
            let tour = parsed.value
            let branches: TourBranch[]
            try {
                // Every branch, as the tour's may be one the Branch Graph leaves out. Another read of the repository's
                // graph, such as the columns' own, cancels this one, which then reads again.
                let result = await api.readBranchGraph(repositoryId, false, true)
                for (let attempt = 0; attempt < 3 && !result.ok && result.error.code == "git.cancelled"; attempt++)
                    result = await api.readBranchGraph(repositoryId, false, true)
                if (!result.ok)
                    return refuse(`The tour's branches couldn't be read: ${result.error.message}`)
                branches = await tourBranches(api, repositoryId, workspaceGraph(result.graph).branches, tour)
            } catch (error) {
                return refuse(`The tour's branches couldn't be read: ${errorMessage(error)}`)
            }
            let top = branches.at(-1)!
            if (!top.branch) {
                let head = top.head.slice(0, 7)
                return refuse(
                    `No branch here holds ${
                        stackLabel(top.pr)
                    } as this tour shows it, at ${head}. Fetch its branch, or open the tour in the repository it's of.`,
                )
            }
            let branchId = top.branch.id
            let showing = () => {
                let { repositoryId: shownId, graph } = columns.snapshot()
                return shownId == repositoryId && !!graph && workspaceGraph(graph).branches.some(branch => branch.id == branchId)
            }
            // A branch the Branch Graph leaves out, such as someone else's remote branch, has a column only once the
            // graph shows every branch, so it opens after that read.
            if (columns.snapshot().repositoryId == repositoryId && !showing()) {
                if (!columns.snapshot().graphView.showAll)
                    columns.toggleAll()
                await columns.refresh(false)
            }
            // The reader moved to another repository while it was read.
            if (columns.snapshot().repositoryId != repositoryId) {
                void api.closeTour(tourId)
                return
            }
            if (!showing())
                return refuse(`${top.branch.name} isn't in the Branch Graph any more.`)
            let session = createSession(api, repositoryId, tourId, tour, branches, message => notify({ code: "tour.notice", message, transient: true }))
            columns.open(branchId)
            inspection.openTour(branchId, session)
        },
    }
}

function createSession(api: TourApi, repositoryId: string, tourId: string, tour: Tour, branches: TourBranch[], notify: (message: string) => void): TourSession {
    let screens = new Map<string, Promise<string>>()
    let disposed = false
    let standing: TourStanding | undefined
    let listeners = new Set<() => void>()
    // The tour's check runs once it's open: its patches, files, and excerpts against its commits in this repository.
    let where = "in this repository"
    void api.checkTour(tourId, repositoryId).then(result => {
        if (disposed)
            return
        if (!result.ok)
            return notify(`This tour couldn't be checked against its commits: ${result.reason}`)
        let { check } = result
        standing = check.state == "checked"
            ? check
            : check.state == "unchecked"
            ? { state: "unchecked", where }
            : { state: "mismatch", where, problems: check.problems }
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
        branches,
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
            let pr = tour.stack.find(entry => stackKey(entry) == file.pr)
            if (!pr)
                throw new Error("This file isn't one a pull request changes.")
            let source = { kind: "comparison", fromObjectId: pr.base.sha, toObjectId: pr.head.sha } as const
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
