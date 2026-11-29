import type { TourCheckResult, TourImageResult, TourOpenResult } from "@laneway/shared"
import { checkTour } from "@laneway/tour/check"
import { parseTour } from "@laneway/tour/format"
import { localCommits } from "@laneway/tour/local-commits"
import { readFile } from "node:fs/promises"
import { dirname, join } from "node:path"

let screenshot = /^screens\/[\w.-]+\.(png|jpg)$/

/**
 * The tours the renderer has open, each by an ID it reads its screenshots with. A tour's screenshots are the only
 * files it can read, from its own folder, so the renderer never names a path on disk.
 */
export class OpenedTours {
    private readonly opened = new Map<string, { folder: string; tour: unknown }>()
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
        let tourId = `tour-${++this.serial}`
        this.opened.set(tourId, { folder: dirname(file), tour })
        return { ok: true, tourId, tour }
    }

    async image(tourId: unknown, image: unknown): Promise<TourImageResult> {
        let folder = typeof tourId == "string" ? this.opened.get(tourId)?.folder : undefined
        if (!folder || typeof image != "string" || !screenshot.test(image))
            return { ok: false, reason: "That isn't one of the tour's screenshots." }
        try {
            let bytes = await readFile(join(folder, image))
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
