import { expect, test } from "bun:test"
import { resolveTour } from "../../tour/src/resolve"
import { recipeDirectory, recipeSource, removeDirectories, stackRepository } from "../../tour/test/fixtures"
import { OpenedTours } from "../src/main/tours"

let picture = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])

test("OpenedTours reads only an open tour's own screenshots, until it closes", () => {
    let tours = new OpenedTours()
    let opened = tours.show({ format: "laneway-tour", version: 1 }, new Map([["screens/cart.png", picture]]))
    if (!opened.ok)
        throw new Error(opened.reason)

    expect(opened.tour).toEqual({ format: "laneway-tour", version: 1 })
    expect(tours.image(opened.tourId, "screens/cart.png")).toEqual({ ok: true, bytes: picture, mimeType: "image/png" })
    for (let image of ["../secret.png", "screens/../../secret.png", "tour.json", "screens/other.png", 7])
        expect(tours.image(opened.tourId, image)).toMatchObject({ ok: false })
    tours.close(opened.tourId)
    expect(tours.image(opened.tourId, "screens/cart.png")).toMatchObject({ ok: false })
})

test("OpenedTours checks a tour against its commits in an open repository, and says when it can't", async () => {
    let repository = stackRepository()
    let sourceDirectory = recipeDirectory()
    let built = resolveTour(recipeSource(), { repository: repository.root, sourceDirectory }).document!
    let edited = structuredClone(built)
    edited.resolved.files["11:src/menu.ts"]!.patch = edited.resolved.files["11:src/menu.ts"]!.patch!.replace("+    return days * 4", "+    return days * 5")
    let tours = new OpenedTours(repositoryId => {
        if (repositoryId != "recipes")
            throw new Error("Not open")
        return { root: repository.root, git: "git" }
    })
    let show = (tour: unknown) => {
        let opened = tours.show(tour, new Map())
        return opened.ok ? opened.tourId : ""
    }

    expect(await tours.check(show(built), "recipes")).toEqual({ ok: true, check: { state: "checked" } })
    expect(await tours.check(show(edited), "recipes")).toEqual({
        ok: true,
        check: { state: "mismatch", problems: ["#11 src/menu.ts: its patch doesn't turn #11's base into its head"] },
    })
    expect(await tours.check(show(built), "elsewhere")).toEqual({ ok: false, reason: "Not open" })
    expect(await tours.check("tour-0", "recipes")).toEqual({ ok: false, reason: "That isn't an open tour." })
    removeDirectories()
}, 30000)
