import type { TourCheckResult, TourImageResult, TourOpenResult, TourPublishResult } from "@laneway/shared"
import { checkTour } from "@laneway/tour/check"
import { parseTour } from "@laneway/tour/format"
import { localCommits } from "@laneway/tour/local-commits"
import { PublishError, PublishSignInRequired, publishSnapshot } from "@laneway/tour/publish"
import { readFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import type { TourRange } from "./generate-tour"

let screenshot = /^screens\/[\w.-]+\.(png|jpg)$/

/**
 * The tours the renderer has open, each by an ID it reads its screenshots with. A tour's screenshots are the only
 * files it can read, from its own folder, so the renderer never names a path on disk.
 */
export class OpenedTours {
    private readonly opened = new Map<string, { images?: string | ReadonlyMap<string, Uint8Array>; tour: unknown; range?: TourRange }>()
    private serial = 0

    /** `repository` finds an open repository's main worktree and the Git it runs, for checking a tour there. */
    constructor(private readonly repository?: (repositoryId: string) => { root: string; git: string }) {}

    /** Reads the tour at `file`, a tour's `tour.json`, leaving its format for the renderer to check. */
    async open(file: string): Promise<TourOpenResult> {
        let tour: unknown
        try {
            tour = JSON.parse(await readFile(file, "utf8"))
        } catch (error) {
            return { ok: false, reason: `${file} isn't a tour: ${error instanceof Error ? error.message : String(error)}` }
        }
        return this.show(tour, dirname(file))
    }

    show(tour: unknown, images?: string | ReadonlyMap<string, Uint8Array>, range?: TourRange): TourOpenResult {
        let tourId = `tour-${++this.serial}`
        this.opened.set(tourId, { images, tour, range })
        return { ok: true, tourId, tour }
    }

    /** Regenerate the snapshot on screen, even if the worktree has moved on. */
    rangeOf(tourId: string, commonDirectory: string) {
        let range = this.opened.get(tourId)?.range
        if (!range || range.commonDirectory != commonDirectory)
            throw new Error("Open the tour from its diff before regenerating it.")
        return range
    }

    async publish(tourId: unknown, server: string): Promise<TourPublishResult> {
        let opened = typeof tourId == "string" ? this.opened.get(tourId) : undefined
        let parsed = opened && parseTour(opened.tour)
        if (!opened || !parsed?.ok)
            return { state: "error", message: "That isn't an open tour." }
        if (!parsed.value.repository.url)
            return { state: "error", message: "Publishing needs a GitHub repository. Set a GitHub origin and generate the tour again." }
        try {
            let result = await publishSnapshot(parsed.value, opened.images, server, { say() {} })
            let url = new URL(result.url)
            if (url.origin != server || url.username || url.password)
                throw new Error("The tour server returned an unexpected link.")
            return { state: "published", ...result }
        } catch (error) {
            if (error instanceof PublishSignInRequired)
                return { state: "sign-in", page: error.page, code: error.code }
            let message = error instanceof Error ? error.message : String(error)
            if (error instanceof PublishError && error.problems.length)
                message += " " + error.problems.slice(0, 3).join(" ")
            return { state: "error", message }
        }
    }

    async image(tourId: unknown, image: unknown): Promise<TourImageResult> {
        let images = typeof tourId == "string" ? this.opened.get(tourId)?.images : undefined
        if (!images || typeof image != "string" || !screenshot.test(image))
            return { ok: false, reason: "That isn't one of the tour's screenshots." }
        try {
            let bytes = typeof images == "string" ? await readFile(join(images, image)) : images.get(image)
            if (!bytes)
                return { ok: false, reason: "That isn't one of the tour's screenshots." }
            return { ok: true, bytes: new Uint8Array(bytes), mimeType: image.endsWith(".png") ? "image/png" : "image/jpeg" }
        } catch (error) {
            return { ok: false, reason: error instanceof Error ? error.message : String(error) }
        }
    }

    /** Checks an opened tour against its commits in a repository open here, reading only what that repository holds. */
    async check(tourId: unknown, repositoryId: unknown): Promise<TourCheckResult> {
        let opened = typeof tourId == "string" ? this.opened.get(tourId) : undefined
        let parsed = opened && parseTour(opened.tour)
        if (!parsed?.ok)
            return { ok: false, reason: "That isn't an open tour." }
        try {
            let repository = typeof repositoryId == "string" ? this.repository?.(repositoryId) : undefined
            if (!repository)
                return { ok: false, reason: "That repository isn't open." }
            return { ok: true, check: await checkTour(parsed.value, localCommits(repository.root, repository.git)) }
        } catch (error) {
            return { ok: false, reason: error instanceof Error ? error.message : String(error) }
        }
    }

    close(tourId: unknown) {
        if (typeof tourId == "string")
            this.opened.delete(tourId)
    }
}
