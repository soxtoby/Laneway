import { describe, expect, test } from "bun:test"
import { button, installReactDom, press, renderReact } from "../react-dom"
import { memoryPreferences, sampleTour } from "./sample-tour"

installReactDom()
let { TourViewer } = await import("../../src/renderer/tours/viewer/tour-viewer")
let { createTourController } = await import("../../src/renderer/tours/viewer/tour-controller")

describe("TourViewer", () => {
    test("shows the overview, a stop's files once it's chosen, and the places a name is defined", async () => {
        let controller = createTourController(sampleTour(), memoryPreferences(), () => {})
        let view = await renderReact(<TourViewer controller={controller} host={{ screen: async image => image, openLink: () => {} }} />)

        expect(view.container.querySelector("h2")?.textContent).toBe("Overview")
        expect(view.container.querySelector(".tour-inferred")?.textContent).toBe("Not stated in the PR")
        let stop = [...view.container.querySelectorAll<HTMLElement>(".tour-nav-item")].find(item => item.textContent?.includes("Totals"))!
        await view.act(() => press(stop))
        let files = [...view.container.querySelectorAll(".tour-file")]
        await view.act(() => controller.follow("round", "21:src/orders.ts", 4, 0))
        let choices = [...document.querySelectorAll(".tour-chooser-item")].map(choice => choice.textContent)

        expect(files.map(file => [file.id, file.classList.contains("collapsed")])).toEqual([["file-labels", true], ["file-orders", false], [
            "file-pricing",
            true,
        ]])
        expect(view.container.querySelectorAll(".tour-file:not(.collapsed) .pierre-diff").length).toBe(1)
        expect(choices).toEqual(["pricing.ts:1", "orders.ts:7"])
        await view.unmount()
    })

    test("names a branch without a pull request by its head wherever a pull request shows its number", async () => {
        let tour = JSON.parse(JSON.stringify(sampleTour()).replace(/"pr":21\b/g, '"pr":"totals"').replace(/"21:/g, '"totals:'))
        delete tour.stack[0].number
        delete tour.stack[0].url
        let host = { screen: async (image: string) => image, openLink: () => {} }
        let view = await renderReact(<TourViewer controller={createTourController(tour, memoryPreferences(), () => {})} host={host} />)

        let chips = [...view.container.querySelectorAll(".tour-topbar .tour-pr")].map(chip => [chip.textContent, chip.className])

        expect(chips).toEqual([["totals", "tour-pr tour-pr-0"], ["#22", "tour-pr tour-pr-1"]])
        expect(view.container.querySelector(".tour-facts")?.textContent).toContain("Stacktotals Total orders → #22 Round totals")
        await view.unmount()
    })

    test("says when its host couldn't check it against its commits, or found it doesn't match them", async () => {
        let host = { screen: async (image: string) => image, openLink: () => {} }
        let notice = async (standing: Parameters<typeof TourViewer>[0]["standing"]) => {
            let view = await renderReact(
                <TourViewer controller={createTourController(sampleTour(), memoryPreferences(), () => {})} host={host} standing={standing} />,
            )
            let text = view.container.querySelector(".tour-standing")?.textContent
            await view.unmount()
            return text
        }

        expect(await notice({ state: "checked" })).toBeUndefined()
        expect(await notice({ state: "unchecked", where: "on GitHub" })).toBe("Not checked against its commits, which aren't on GitHub yet.")
        expect(
            await notice({ state: "mismatch", where: "in this repository", problems: ["#21 src/orders.ts: its patch doesn't turn #21's base into its head"] }),
        )
            .toBe("This tour doesn't match its commits in this repository.#21 src/orders.ts: its patch doesn't turn #21's base into its head")
    })

    test("wraps a lane with many files onto more rows, and folds those outside a step into a count that shows them", async () => {
        let tour = sampleTour()
        let extra = Array.from({ length: 12 }, (_, index) => ({
            ...tour.nodes.find(node => node.id == "pricing")!,
            id: `rule-${index}`,
            label: `DiscountRule${index}.cs`,
            row: 3 + index,
        }))
        tour.nodes.push(...extra)
        // The map lays itself out for its measured width, which Happy DOM doesn't measure.
        let measured = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth")!
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {
            configurable: true,
            get(this: HTMLElement) {
                return this.classList.contains("tour-vmap") ? 430 : 0
            },
        })
        try {
            let controller = createTourController(tour, memoryPreferences(), () => {})
            let view = await renderReact(<TourViewer controller={controller} host={{ screen: async image => image, openLink: () => {} }} />)
            await view.act(() => new Promise(resolve => requestAnimationFrame(resolve)))
            let nodes = () => [...view.container.querySelectorAll<HTMLElement>(".tour-vnode:not(.tour-vmore)")]
            let rows = () => new Set(nodes().map(node => node.style.top)).size

            expect(nodes().length).toBe(16)
            expect(nodes().every(node => parseFloat(node.style.width) >= 96)).toBe(true)
            expect(rows()).toBe(5)
            expect(nodes().find(node => node.getAttribute("aria-label") == "DiscountRule3.cs")?.textContent).toBe("DiscountRule3")

            await view.act(() => controller.goPage(1))
            expect(nodes().map(node => node.getAttribute("aria-label"))).toEqual(["orders.ts", "pricing.ts", "labels.ts"])
            await view.act(() => press(button(view.container, "Show 13 more files in Rules")))
            expect(nodes().length).toBe(16)
            await view.unmount()
        } finally {
            Object.defineProperty(HTMLElement.prototype, "clientWidth", measured)
        }
    })

    test("fills itself with one pane, showing the others as strips that still move between pages", async () => {
        let controller = createTourController(sampleTour(), memoryPreferences(), () => {})
        let view = await renderReact(<TourViewer controller={controller} host={{ screen: async image => image, openLink: () => {} }} />)
        let strips = () => [...view.container.querySelectorAll<HTMLElement>(".tour-pane.stripped")].map(pane => pane.dataset.pane)

        await view.act(() => press(button(view.container, "Fill the tour with where you are")))
        expect(strips()).toEqual(["nav", "main"])
        await view.act(() => press(button(view.container, "Rounding")))
        expect(controller.snapshot().page).toBe(2)

        await view.act(() => void window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })))
        expect(strips()).toEqual([])

        await view.act(() => press(button(view.container, "Collapse the pages")))
        expect(strips()).toEqual(["nav"])
        await view.act(() => press(button(view.container, "Show the pages")))
        expect(strips()).toEqual([])
        expect(controller.snapshot().panes.nav).toBe(230)
        await view.unmount()
    })

    test("folds a file to its path and what changed, without its tools, and unfolds it from its heading", async () => {
        let controller = createTourController(sampleTour(), memoryPreferences(), () => {})
        let view = await renderReact(<TourViewer controller={controller} host={{ screen: async image => image, openLink: () => {} }} />)
        await view.act(() => controller.goPage(1))
        let card = () => view.container.querySelector<HTMLElement>("#file-labels")!

        expect(card().querySelector(".tour-file-head .tour-file-note")?.textContent).toBe("Shows the total.")
        expect(card().querySelector(".tour-file-tools") == null).toBe(true)

        await view.act(() => press(button(card(), "Expand src/labels.ts")))
        expect(card().classList.contains("collapsed")).toBe(false)
        expect(card().querySelector(".pierre-diff") != null).toBe(true)
        expect(card().querySelector(".tour-file-tools") != null).toBe(true)
        expect(card().querySelector(".tour-file-desc")?.textContent).toBe("Shows the total.")

        await view.act(() => press(button(card(), "Collapse src/labels.ts")))
        expect(card().classList.contains("collapsed")).toBe(true)
        expect(card().querySelector(".segmented-control") == null).toBe(true)
        await view.unmount()
    })

    test("renders a step's why and points as Markdown", async () => {
        let tour = sampleTour()
        tour.stops[0]!.why = "Totals use `round`:\n\n```\nif items: total = round(sum(items))\n```"
        tour.stops[0]!.points = ["Rounds **once**"]
        let controller = createTourController(tour, memoryPreferences(), () => {})
        let view = await renderReact(<TourViewer controller={controller} host={{ screen: async image => image, openLink: () => {} }} />)
        await view.act(() => controller.goPage(1))
        let why = () => view.container.querySelector(".tour-why")!
        for (let attempt = 0; attempt < 100 && !why().querySelector("pre"); attempt++)
            await view.act(() => new Promise(resolve => setTimeout(resolve, 10)))

        expect(why().querySelector("code")?.textContent).toBe("round")
        expect(why().querySelector("pre")?.textContent).toBe("if items: total = round(sum(items))\n")
        expect(view.container.querySelector(".tour-points strong")?.textContent).toBe("once")
        await view.unmount()
    })

    test("shows the stack on the overview only for more than one entry, and a lone entry's note", async () => {
        let tour = sampleTour()
        tour.stack = [{ ...tour.stack[0]!, note: "Behind main" }]
        let view = await renderReact(
            <TourViewer controller={createTourController(tour, memoryPreferences(), () => {})} host={{ screen: async image => image, openLink: () => {} }} />,
        )

        let facts = view.container.querySelector(".tour-facts")?.textContent

        expect(facts?.includes("Stack")).toBe(false)
        expect(facts).toContain("Note⚠ Behind main")
        await view.unmount()
    })

    test("says on the overview why a tour without screens has none", async () => {
        let tour = sampleTour()
        tour.screens = []
        tour.overview = { goal: tour.overview.goal, risk: tour.overview.risk, noScreens: "The app needs a database this checkout doesn't have." }
        for (let stop of tour.stops)
            delete stop.screens
        let view = await renderReact(
            <TourViewer controller={createTourController(tour, memoryPreferences(), () => {})} host={{ screen: async image => image, openLink: () => {} }} />,
        )

        let section = view.container.querySelector('.tour-section[aria-label="In the app"]')?.textContent

        expect(section).toBe("In the appNo screens of the app. The app needs a database this checkout doesn't have.")
        await view.unmount()
    })

    test("shows each document on the overview as its diff, rendered", async () => {
        let tour = sampleTour()
        let patch = "diff --git a/docs/rounding.md b/docs/rounding.md\n--- a/docs/rounding.md\n+++ b/docs/rounding.md\n@@ -1,2 +1,2 @@\n # Rounding\n"
            + "-Round at the end.\n+Round totals at the end.\n"
        tour.files["21:docs/rounding.md"] = {
            path: "docs/rounding.md",
            pr: 21,
            sha: tour.stack[0]!.head.sha,
            status: "modified",
            stat: { added: 1, removed: 1 },
            patch,
            hunkLines: [1, 2],
        }
        tour.documents = [{
            title: "Round at the end",
            label: "Decision 1",
            file: "21:docs/rounding.md",
            markdown: "# Rounding\nRound totals at the end.\n",
            view: { file: "21:docs/rounding.md", focus: { patch, lead: { hidden: 0, changed: 0 }, gaps: [], lines: [1, 2], deleted: [2] } },
        }]
        let view = await renderReact(
            <TourViewer controller={createTourController(tour, memoryPreferences(), () => {})} host={{ screen: async image => image, openLink: () => {} }} />,
        )
        let section = () => view.container.querySelector("section[aria-label='Round at the end']")!
        for (let attempt = 0; attempt < 100 && !section().querySelector("ins"); attempt++)
            await view.act(() => new Promise(resolve => setTimeout(resolve, 10)))

        expect(section().querySelector(".tour-file")?.id).toBe("document-0")
        expect(section().querySelector("ins")?.textContent?.trim()).toBe("totals")
        await view.unmount()
    })

    test("names the full diff as what follows the last step, and offers nothing after it", async () => {
        let controller = createTourController(sampleTour(), memoryPreferences(), () => {})
        let view = await renderReact(<TourViewer controller={controller} host={{ screen: async image => image, openLink: () => {} }} />)
        let pageNav = () => view.container.querySelector(".tour-page-nav")!
        await view.act(() => controller.goPage(2))

        await view.act(() => press(button(pageNav(), "All files (full diff) →")))

        expect(controller.snapshot().page).toBe(3)
        expect([...pageNav().querySelectorAll("button")].map(control => control.textContent)).toEqual(["← Previous"])
        await view.unmount()
    })

    test("gives each file a diff column's diff controls, whose layout and wrapping every diff shares and are kept", async () => {
        let preferences = memoryPreferences()
        let controller = createTourController(sampleTour(), preferences, () => {})
        let view = await renderReact(<TourViewer controller={controller} host={{ screen: async image => image, openLink: () => {} }} />)
        await view.act(() => controller.goPage(1))
        let toolbar = () => view.container.querySelector("#file-orders .tour-file-subbar")!

        await view.act(() => press(button(toolbar(), "Side by side")))
        await view.act(() => press(button(toolbar(), "Wrap lines")))
        await view.act(() => press(button(toolbar(), "Show whitespace")))

        expect(controller.snapshot().diffs).toEqual({ layout: "split", wrapLines: false })
        expect([preferences.values.get("diffLayout"), preferences.values.get("wrapLines")]).toEqual(["split", "false"])
        expect(controller.snapshot().cards["file-orders"]?.showWhitespace).toBe(true)
        expect(button(toolbar(), "Show whitespace").getAttribute("aria-pressed")).toBe("true")
        // A tour's diffs are read already, so they can't be read again ignoring whitespace.
        expect(toolbar().querySelector("[aria-label='Ignore whitespace']") == null).toBe(true)
        await view.unmount()
    })

    test("marks a file opened from the map as the one being read while the map fills the tour and hides the page", async () => {
        let measured = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth")!
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {
            configurable: true,
            get(this: HTMLElement) {
                return this.classList.contains("tour-vmap") ? 430 : 0
            },
        })
        try {
            let controller = createTourController(sampleTour(), memoryPreferences(), () => {})
            let view = await renderReact(<TourViewer controller={controller} host={{ screen: async image => image, openLink: () => {} }} />)
            await view.act(() => controller.goPage(1))
            await view.act(() => press(button(view.container, "Fill the tour with where you are")))
            await view.act(() => new Promise(resolve => requestAnimationFrame(resolve)))
            let reading = () => view.container.querySelector(".tour-vnode.here")?.getAttribute("aria-label")

            await view.act(() => press(button(view.container.querySelector(".tour-vmap")!, "pricing.ts")))
            expect(reading()).toBe("pricing.ts")
            await view.act(() => press(button(view.container.querySelector(".tour-vmap")!, "labels.ts")))
            expect(reading()).toBe("labels.ts")
            await view.unmount()
        } finally {
            Object.defineProperty(HTMLElement.prototype, "clientWidth", measured)
        }
    })

    test("brings a file opened from the map into view once the page shows again, rather than while it's hidden", async () => {
        let controller = createTourController(sampleTour(), memoryPreferences(), () => {})
        let view = await renderReact(<TourViewer controller={controller} host={{ screen: async image => image, openLink: () => {} }} />)
        await view.act(() => controller.goPage(1))
        let shown: string[] = []
        let scroll = HTMLElement.prototype.scrollIntoView
        HTMLElement.prototype.scrollIntoView = function(this: HTMLElement) {
            shown.push(this.id)
        }
        try {
            await view.act(() => controller.toggleMaximizedPane("side"))
            await view.act(() => controller.openNode("pricing", 0))
            expect(shown).toEqual([])

            await view.act(() => controller.restorePanes())
            expect(shown).toEqual(["file-pricing"])
        } finally {
            HTMLElement.prototype.scrollIntoView = scroll
        }
        await view.unmount()
    })
})
