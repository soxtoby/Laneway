import type { TourImageResult, TourOpenResult } from "@laneway/shared"
import { readFile } from "node:fs/promises"
import { dirname, join } from "node:path"

let screenshot = /^screens\/[\w.-]+\.(png|jpg)$/

/**
 * The tours the renderer has open, each by an ID it reads its screenshots with. A tour's screenshots are the only
 * files it can read, from its own folder, so the renderer never names a path on disk.
 */
export class OpenedTours {
    private readonly folders = new Map<string, string>()
    private serial = 0

    /** Reads the tour at `file`, a tour's `tour.json`, leaving its format for the renderer to check. */
    async open(file: string): Promise<TourOpenResult> {
        let tour: unknown
        try {
            tour = JSON.parse(await readFile(file, "utf8"))
        } catch (error) {
            return { ok: false, reason: `${file} isn't a tour: ${error instanceof Error ? error.message : String(error)}` }
        }
        let tourId = `tour-${++this.serial}`
        this.folders.set(tourId, dirname(file))
        return { ok: true, tourId, tour }
    }

    async image(tourId: unknown, image: unknown): Promise<TourImageResult> {
        let folder = typeof tourId == "string" ? this.folders.get(tourId) : undefined
        if (!folder || typeof image != "string" || !screenshot.test(image))
            return { ok: false, reason: "That isn't one of the tour's screenshots." }
        try {
            let bytes = await readFile(join(folder, image))
            return { ok: true, bytes: new Uint8Array(bytes), mimeType: image.endsWith(".png") ? "image/png" : "image/jpeg" }
        } catch (error) {
            return { ok: false, reason: error instanceof Error ? error.message : String(error) }
        }
    }

    close(tourId: unknown) {
        if (typeof tourId == "string")
            this.folders.delete(tourId)
    }
}
