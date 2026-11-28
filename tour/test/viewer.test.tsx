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
})
