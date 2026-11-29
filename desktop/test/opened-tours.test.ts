import { afterAll, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { resolveTour } from "../../tour/src/resolve"
import { png, recipeSource, removeDirectories, stackRepository, temporaryDirectory } from "../../tour/test/fixtures"
import { OpenedTours } from "../src/main/tours"

let folder = await mkdtemp(join(tmpdir(), "laneway-tour-"))
let tour = join(folder, "recipe.tour")
let picture = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
await mkdir(join(tour, "screens"), { recursive: true })
await writeFile(join(tour, "tour.json"), JSON.stringify({ format: "laneway-tour", version: 1 }))
await writeFile(join(tour, "screens", "cart.png"), picture)
await writeFile(join(folder, "secret.png"), picture)
await writeFile(join(folder, "broken.json"), "{")
afterAll(() => rm(folder, { recursive: true, force: true }))

test("OpenedTours reads a tour and only its own screenshots, until it closes", async () => {
    let tours = new OpenedTours()
    let opened = await tours.open(join(tour, "tour.json"))
    if (!opened.ok)
        throw new Error(opened.reason)

    expect(opened.tour).toEqual({ format: "laneway-tour", version: 1 })
    expect(await tours.image(opened.tourId, "screens/cart.png")).toEqual({ ok: true, bytes: picture, mimeType: "image/png" })
    for (let image of ["../secret.png", "screens/../../secret.png", "tour.json", join(folder, "secret.png"), 7])
        expect(await tours.image(opened.tourId, image)).toMatchObject({ ok: false })
    tours.close(opened.tourId)
    expect(await tours.image(opened.tourId, "screens/cart.png")).toMatchObject({ ok: false })
})

test("OpenedTours says why a file isn't a tour", async () => {
    expect(await new OpenedTours().open(join(folder, "broken.json"))).toMatchObject({ ok: false, reason: expect.stringContaining("isn't a tour") })
})

test("OpenedTours checks a tour against its commits in an open repository, and says when it can't", async () => {
    let repository = stackRepository()
    let sourceDirectory = temporaryDirectory("source")
    await writeFile(join(sourceDirectory, "list.png"), png(800, 465))
    let built = resolveTour(recipeSource(), { repository: repository.root, sourceDirectory }).tour!
    let edited = structuredClone(built)
    edited.files["11:src/menu.ts"]!.patch = edited.files["11:src/menu.ts"]!.patch!.replace("+    return days * 4", "+    return days * 5")
    let write = async (name: string, value: unknown) => {
        await mkdir(join(folder, name), { recursive: true })
        await writeFile(join(folder, name, "tour.json"), JSON.stringify(value))
        let opened = await tours.open(join(folder, name, "tour.json"))
        return opened.ok ? opened.tourId : ""
    }
    let tours = new OpenedTours(repositoryId => {
        if (repositoryId != "recipes")
            throw new Error("Not open")
        return { root: repository.root, git: "git" }
    })

    expect(await tours.check(await write("built.tour", built), "recipes")).toEqual({ ok: true, check: { state: "checked" } })
    expect(await tours.check(await write("edited.tour", edited), "recipes")).toEqual({
        ok: true,
        check: { state: "mismatch", problems: ["#11 src/menu.ts: its patch doesn't turn #11's base into its head"] },
    })
    expect(await tours.check(await write("other.tour", built), "elsewhere")).toEqual({ ok: false, reason: "Not open" })
    expect(await tours.check("tour-0", "recipes")).toEqual({ ok: false, reason: "That isn't an open tour." })
    removeDirectories()
}, 30000)
