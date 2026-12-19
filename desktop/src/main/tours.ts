import type { TourCheckResult, TourImageResult, TourOpenResult } from "@laneway/shared"
import { checkTour } from "@laneway/tour/check"
import { parseTour } from "@laneway/tour/format"
import { localCommits } from "@laneway/tour/local-commits"
import type { TourRange } from "./generate-tour"

let screenshot = /^screens\/[\w.-]+\.(png|jpg)$/

/** The tours the renderer has open, each by an ID it reads its screenshots with, so it never names a path on disk. */
export class OpenedTours {
    private readonly opened = new Map<string, { images: ReadonlyMap<string, Uint8Array>; tour: unknown; range?: TourRange }>()
    private serial = 0

    /** `repository` finds an open repository's main worktree and the Git it runs, for checking a tour there. */
    constructor(private readonly repository?: (repositoryId: string) => { root: string; git: string }) {}

    show(tour: unknown, images: ReadonlyMap<string, Uint8Array>, range?: TourRange): TourOpenResult {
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

    image(tourId: unknown, image: unknown): TourImageResult {
        let images = typeof tourId == "string" ? this.opened.get(tourId)?.images : undefined
        let bytes = typeof image == "string" && screenshot.test(image) ? images?.get(image) : undefined
        if (!bytes || typeof image != "string")
            return { ok: false, reason: "That isn't one of the tour's screenshots." }
        return { ok: true, bytes: new Uint8Array(bytes), mimeType: image.endsWith(".png") ? "image/png" : "image/jpeg" }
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
