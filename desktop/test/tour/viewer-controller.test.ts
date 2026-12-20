import { describe, expect, test } from "bun:test"
import { layoutPanes } from "../../src/renderer/tours/viewer/panes"
import { createTourController } from "../../src/renderer/tours/viewer/tour-controller"
import { definitions, displayPath, pageShowing } from "../../src/renderer/tours/viewer/tour-data"
import { markdownReader } from "../../src/renderer/tours/viewer/tour-diffs"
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

    test("on a pane resized narrower than it reads at, collapses it to its strip, keeping widths for the next tour", () => {
        let { sut, preferences } = controller()

        sut.resizePane("nav", 120)
        sut.resizePane("side", 300)

        expect(sut.snapshot().panes).toEqual({ nav: 0, side: 300, kept: "side" })
        expect(controller(preferences).sut.snapshot().panes).toEqual({ nav: 0, side: 300 })
    })

    test("on a pane maximized, fills the viewer with it until it's restored or another pane is resized", () => {
        let { sut } = controller()

        sut.toggleMaximizedPane("side")
        expect(sut.snapshot().panes.maximized).toBe("side")
        sut.toggleMaximizedPane("side")
        expect(sut.snapshot().panes.maximized).toBeUndefined()
        sut.toggleMaximizedPane("main")
        sut.resizePane("nav", 200)
        expect(sut.snapshot().panes.maximized).toBeUndefined()
    })
})

describe("layoutPanes", () => {
    let panes = { nav: 230, side: 430 }

    test("on a wide or unmeasured viewer, gives the side panes their widths and the page the rest", () => {
        expect(layoutPanes(0, panes)).toEqual({ nav: 230, main: "fill", side: 430, strips: [] })
        expect(layoutPanes(1400, panes)).toEqual({ nav: 230, main: "fill", side: 430, strips: [] })
    })

    test("on a viewer too narrow for the page, narrows the side panes together, or the one not last sized first", () => {
        expect(layoutPanes(960, panes)).toEqual({ nav: 184, main: "fill", side: 345, strips: [] })
        expect(layoutPanes(960, { ...panes, kept: "nav" })).toEqual({ nav: 230, main: "fill", side: 300, strips: [] })
        expect(layoutPanes(960, { ...panes, kept: "side" })).toEqual({ nav: 150, main: "fill", side: 380, strips: [] })
    })

    test("on a viewer too narrow for both side panes, collapses the pages first, unless the reader last sized them", () => {
        expect(layoutPanes(800, panes)).toEqual({ nav: 44, main: "fill", side: 326, strips: ["nav"] })
        expect(layoutPanes(800, { ...panes, kept: "nav" })).toEqual({ nav: 230, main: "fill", side: 44, strips: ["side"] })
        // The pages shown again from their strip keep their width, the other pane giving way to them.
        expect(layoutPanes(800, { nav: 230, side: 326, kept: "nav" })).toEqual({ nav: 230, main: "fill", side: 44, strips: ["side"] })
        expect(layoutPanes(600, panes)).toEqual({ nav: 44, main: "fill", side: 44, strips: ["nav", "side"] })
    })

    test("on a pane maximized or collapsed, shows the others' strips or its own", () => {
        expect(layoutPanes(1400, { ...panes, maximized: "side" })).toEqual({ nav: 44, main: 44, side: "fill", strips: ["nav", "main"] })
        expect(layoutPanes(1400, { ...panes, nav: 0 })).toEqual({ nav: 44, main: "fill", side: 430, strips: ["nav"] })
    })
})

describe("markdownReader", () => {
    let host = { screen: async (image: string) => image, openLink: () => {} }
    let file = (changes: object) => ({ ...sampleTour().files["21:src/orders.ts"]!, path: "README.md", ...changes })
    let view = { file: "21:README.md" }
    let page = {} as Parameters<NonNullable<ReturnType<typeof markdownReader>>["readMarkdown"]>[0]
    let signal = new AbortController().signal

    test("on a changed document, reads its versions from its host, leaving out the side an added one hasn't", async () => {
        let read: string[] = []
        let reader = markdownReader(
            {
                ...host,
                readContext: async shown => {
                    read.push(shown.path)
                    return { oldFile: { name: shown.path, contents: "" }, newFile: { name: shown.path, contents: "# Recipes" } }
                },
            },
            file({ status: "added" }),
            view,
        )

        expect(await reader!.readMarkdown(page, signal)).toEqual({ new: "# Recipes" })
        expect(read).toEqual(["README.md"])
    })

    test("on a changed document its view shows whole, as the overview's are, rebuilds both versions from the view", async () => {
        let whole = {
            ...view,
            focus: {
                patch: "diff --git a/README.md b/README.md\n--- a/README.md\n+++ b/README.md\n@@ -1,2 +1,2 @@\n # Recipes\n-Bread\n+Bread and cake\n",
                lead: { hidden: 0, changed: 0 },
                gaps: [],
                lines: [1, 2],
                deleted: [2],
            },
        }

        let reader = markdownReader(host, file({ status: "modified" }), whole)

        expect(await reader!.readMarkdown(page, signal)).toEqual({ old: "# Recipes\nBread\n", new: "# Recipes\nBread and cake\n" })
    })

    test("on an unchanged document, renders the text the tour holds, and on a changed one no host can read, nothing", async () => {
        let unchanged = markdownReader(host, file({ status: "unchanged", pr: undefined, contents: "# Recipes" }), view)

        expect(await unchanged!.readMarkdown(page, signal)).toEqual({ old: "# Recipes", new: "# Recipes" })
        expect(markdownReader(host, file({ status: "modified" }), view)).toBeUndefined()
    })
})
