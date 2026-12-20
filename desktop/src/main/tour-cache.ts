import { parseTour, type Tour } from "@laneway/tour/format"
import { matchesScreenshot } from "@laneway/tour/images"
import { createHash, randomUUID } from "node:crypto"
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { TourRange, TourWalkthrough } from "./generate-tour"

type Snapshot = { tour: Tour; images: Map<string, Uint8Array>; walkthrough?: TourWalkthrough }

/** One local copy per exact diff. A change of model takes effect when the reader chooses Regenerate. */
export class TourCache {
    private pending = new Map<string, Promise<Snapshot | undefined>>()

    constructor(private readonly directory: string) {}

    async open(range: TourRange, regenerate: boolean, generate: () => Promise<Snapshot | undefined>) {
        let { commonDirectory, url, base, head } = range
        let key = createHash("sha256").update(JSON.stringify([commonDirectory, url, base, head])).digest("hex")
        let path = join(this.directory, key + ".json")
        if (!regenerate) {
            let saved = await readSnapshot(path, range)
            if (saved)
                return saved
        }
        let pending = this.pending.get(key)
        if (pending)
            return pending
        let task = generate().then(async result => {
            if (result) {
                // Replace the tour and all its images together, only after successful generation.
                let temporary = path + "." + randomUUID()
                try {
                    let { tour, images, walkthrough } = result
                    let screens = encoded(images)
                    await mkdir(this.directory, { recursive: true })
                    let saved = { tour, screens, walkthrough: walkthrough && { markdown: walkthrough.markdown, screenshots: encoded(walkthrough.screenshots) } }
                    await writeFile(temporary, JSON.stringify(saved), { mode: 0o600 })
                    await rename(temporary, path)
                } catch (error) {
                    // A full disk needn't stop the reader seeing the finished tour.
                    console.warn("Couldn't save the generated tour", error)
                    await rm(temporary, { force: true }).catch(() => {})
                }
            }
            return result
        }).finally(() => this.pending.delete(key))
        this.pending.set(key, task)
        return task
    }
}

function encoded(files: Map<string, Uint8Array>) {
    return Object.fromEntries([...files].map(([name, bytes]) => [name, Buffer.from(bytes).toString("base64")]))
}

async function readSnapshot(path: string, range: TourRange): Promise<Snapshot | undefined> {
    try {
        let saved = JSON.parse(await readFile(path, "utf8"))
        let parsed = parseTour(saved.tour)
        if (!parsed.ok)
            return
        let tour = parsed.value
        let [entry] = tour.stack
        if (
            tour.repository.url != range.url || tour.base.sha != range.base || tour.stack.length != 1
            || entry.base.sha != range.base || entry.head.sha != range.head || (!tour.screens.length && !tour.overview.noScreens)
        ) {
            return
        }
        let images = new Map<string, Uint8Array>()
        for (let screen of tour.screens) {
            let bytes = Buffer.from(saved.screens[screen.image], "base64")
            if (!matchesScreenshot(bytes, screen))
                return
            images.set(screen.image, bytes)
        }
        // A tour saved before tours had walkthroughs opens without one.
        let walkthrough: TourWalkthrough | undefined = saved.walkthrough && {
            markdown: String(saved.walkthrough.markdown),
            screenshots: new Map(Object.entries(saved.walkthrough.screenshots).map(([name, bytes]) => [name, Buffer.from(String(bytes), "base64")])),
        }
        return { tour, images, walkthrough }
    } catch {
        // Missing or damaged copies can be generated again.
        return
    }
}
