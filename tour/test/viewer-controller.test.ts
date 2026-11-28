import { describe, expect, test } from "bun:test"
import { createTourController } from "../src/viewer/tour-controller"
import { definitions, displayPath, pageShowing } from "../src/viewer/tour-data"
import { memoryPreferences, sampleTour } from "./sample-tour"

function controller(preferences = memoryPreferences()) {
    let notices: string[] = []
    let sut = createTourController(sampleTour(), preferences, message => notices.push(message))
    return { sut, notices, preferences }
}

describe("definitions", () => {
    test("on a place two pull requests both show, gives it once, as the reader's pull request has it", () => {
        let tour = sampleTour()

        expect(definitions(tour, "total", "unchanged:src/labels.ts", 1)).toEqual([{ file: "22:src/orders.ts", path: "src/orders.ts", line: 3 }])
        expect(definitions(tour, "total", "21:src/pricing.ts", 2)).toEqual([{ file: "21:src/orders.ts", path: "src/orders.ts", line: 3 }])
    })

    test("at the name's own definition, leaves that place out", () => {
        expect(definitions(sampleTour(), "total", "21:src/orders.ts", 3)).toEqual([])
    })
})

describe("pageShowing", () => {
    test("on a line a stop's diff shows, gives that stop, and All files for one no stop shows", () => {
        let tour = sampleTour()

        expect(pageShowing(tour, "21:src/orders.ts", 4)).toBe(1)
        expect(pageShowing(tour, "22:src/orders.ts", 8)).toBe(2)
        expect(pageShowing(tour, "21:src/orders.ts", 40)).toBe(3)
    })
})

describe("displayPath", () => {
    test("leaves out the folder the code map's files share", () => {
        expect(displayPath(sampleTour(), "src/pricing.ts")).toBe("pricing.ts")
    })
})

describe("TourController", () => {
    test("on a name defined in two places, offers both, and choosing one opens the page that shows it", () => {
        let { sut } = controller()
        sut.goPage(1)

        sut.follow("round", "21:src/orders.ts", 4, 120)
        let chooser = sut.snapshot().chooser
        sut.choose(chooser!.definitions.find(definition => definition.file == "22:src/orders.ts")!, 120)

        expect(chooser!.definitions.map(definition => definition.path)).toEqual(["src/pricing.ts", "src/orders.ts"])
        let result = sut.snapshot()
        expect(result).toMatchObject({ page: 2, back: { page: 1, scrollTop: 120 }, target: { card: "file-rounding", line: 7 } })
        expect(result.chooser).toBeUndefined()
    })

    test("on a definition outside the reader's pull requests, opens the latest one's version", () => {
        let { sut } = controller()
        sut.goPage(1)

        sut.follow("total", "unchanged:src/labels.ts", 1, 0)

        expect(sut.snapshot()).toMatchObject({ page: 2, target: { card: "file-rounding", line: 3 } })
    })

    test("on a card that doesn't focus on the line, opens it whole", () => {
        let { sut } = controller()
        sut.goPage(1)

        sut.choose({ file: "21:src/pricing.ts", path: "src/pricing.ts", line: 1 }, 0)

        expect(sut.snapshot()).toMatchObject({
            page: 1,
            cards: { "file-pricing": { mode: "full", collapsed: false } },
            target: { card: "file-pricing", line: 1 },
        })
    })

    test("on a node another page shows, opens that page, and back returns to where the reader was", () => {
        let { sut } = controller()
        sut.goPage(1)
        sut.goScreen("paid")

        sut.openNode("rounding", 300)
        expect(sut.snapshot()).toMatchObject({ page: 2, back: { page: 1, scrollTop: 300 }, target: { card: "file-rounding" } })
        sut.back()

        expect(sut.snapshot()).toMatchObject({ page: 1, scrollTop: 300, screens: { screen: "paid", trail: ["cart", "paid"] } })
        expect(sut.snapshot().back).toBeUndefined()
    })

    test("on a node this page shows, opens its card here", () => {
        let { sut } = controller()
        sut.goPage(1)

        sut.openNode("pricing", 0)

        expect(sut.snapshot()).toMatchObject({ page: 1, cards: { "file-pricing": { collapsed: false } }, target: { card: "file-pricing" } })
        expect(sut.snapshot().back).toBeUndefined()
    })

    test("on moving through the pages, drops the way back and stays within them", () => {
        let { sut } = controller()
        sut.goPage(1)
        sut.openNode("rounding", 0)

        sut.goPage(1)
        sut.goPage(-1)

        expect(sut.snapshot().page).toBe(1)
        expect(sut.snapshot().back).toBeUndefined()
    })

    test("on a screen's trail, goes back to a screen passed on the way", () => {
        let { sut } = controller()
        sut.goScreen("paid")

        sut.trailTo(0)

        expect(sut.snapshot().screens).toEqual({ screen: "cart", trail: ["cart"] })
    })

    test("on the reader's preferences, keeps them for the next visit", () => {
        let preferences = memoryPreferences({ showHotspots: "false" })
        let { sut } = controller(preferences)

        sut.setLocalRoot("C:/checkouts/bakery")

        expect(sut.snapshot().showHotspots).toBe(false)
        expect(preferences.values.get("localRoot")).toBe("C:/checkouts/bakery")
    })
})
