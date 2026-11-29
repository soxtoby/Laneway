import { describe, expect, test } from "bun:test"
import { installReactDom, press, renderReact } from "../../desktop/test/react-dom"
import { memoryPreferences, sampleTour } from "./sample-tour"

installReactDom()
let { TourViewer } = await import("../src/viewer/tour-viewer")
let { createTourController } = await import("../src/viewer/tour-controller")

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
})
