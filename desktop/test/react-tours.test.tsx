import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import type { Window as HappyWindow } from "happy-dom"
import { sampleTour } from "../../tour/test/sample-tour"
import { button, installReactDom, press, startReactApp, stopReactApps } from "./react-dom"
import { inspectionScenario } from "./renderer-fixtures"

let browserWindow: HappyWindow

beforeAll(() => {
    browserWindow = installReactDom()
})

afterEach(stopReactApps)

afterAll(() => browserWindow.close())

let commit = "b".repeat(40)
let request = { source: { kind: "commit" as const, objectId: commit }, version: "1", includeIgnored: false, view: "combined" as const }

/** The inspection scenario with `feature/laneway`'s column open. Each tour main opens has an ID of its own. */
function tourScenario() {
    let scenario = inspectionScenario()
    let [, feature] = scenario.graph.branches
    let opened = 0
    let closed: string[] = []
    let api = {
        ...scenario.api,
        generateTour: async () => ({ ok: true as const, tourId: `tour-${++opened}`, tour: sampleTour() }),
        closeTour: async (tourId: string) => void closed.push(tourId),
    }
    return { ...scenario, api, feature: feature!, closed }
}

/** Opens the tour of a diff in the open column, as its diff column's button does. */
function openTour(app: Awaited<ReturnType<typeof startReactApp>>, afterId?: string) {
    return app.act(() => app.controller.tours.open(app.controller.columns.snapshot().repositoryId!, { afterId, request }))
}

/** A tour of another diff: tours of the same repository and commits are one tour. */
function tourOf(name: string) {
    return { ...sampleTour(), title: name, repository: { url: `https://github.com/example/${name}` } }
}

let tourColumn = () => document.querySelector<HTMLElement>(".tour-column")

describe("Tour Column", () => {
    test("a diff opens its tour as a local snapshot, once one is generated", async () => {
        let scenario = inspectionScenario()
        let requests: unknown[] = []
        let app = await startReactApp({
            ...scenario.api,
            getState: async () => {
                let state = await scenario.api.getState()
                return { ...state, settings: { ...state.settings, tours: { ai: { provider: "claude" } } } }
            },
            generateTour: async (repositoryId, input) => {
                requests.push({ repositoryId, input })
                if (requests.length == 1)
                    return { ok: false, cancelled: true }
                return { ok: true, tourId: "generated", tour: sampleTour() }
            },
            checkTour: async () => ({ ok: true, check: { state: "unchecked", missing: ["a"] } }),
        })
        await app.act(() => press(button(document.querySelector(".commit-trail")!, "Inspect changes")))
        let row = document.querySelector(".commit-files .file-row")!
        await app.act(() => press(button(row, `Open ${row.getAttribute("aria-label")} in diff column`)))
        await app.act(() => press(button(document.querySelector(".diff-column")!, "Open or generate tour")))
        expect(tourColumn() == null).toBe(true)
        await app.act(() => press(button(document.querySelector(".diff-column")!, "Open or generate tour")))
        expect(requests).toHaveLength(2)
        expect(requests[1]).toMatchObject({
            repositoryId: scenario.graph.repositoryId,
            input: { provider: "claude", view: "combined", source: { kind: "commit" } },
        })
        expect(tourColumn()?.textContent).toContain(sampleTour().title)
        expect(tourColumn()?.querySelector(".tour-standing")).toBeNull()
        expect(tourColumn()?.querySelector(".tour-main")?.textContent).toContain("Local snapshot")
        await app.act(() => press(button(tourColumn()!, "Next →")))
        expect(tourColumn()?.textContent).not.toContain("Local snapshot")
    })

    test("reopening keeps the reader's place and regeneration replaces only the original column on success", async () => {
        let scenario = tourScenario()
        let requests: unknown[] = []
        let finish: (() => void) | undefined
        let app = await startReactApp({
            ...scenario.api,
            getState: async () => {
                let state = await scenario.api.getState()
                return { ...state, settings: { ...state.settings, tours: { ai: { provider: "codex" } } } }
            },
            generateTour: async (_, request) => {
                requests.push(request)
                let count = requests.length
                if (count == 3)
                    throw new Error("Couldn't capture the app")
                if (count == 5)
                    await new Promise<void>(resolve => finish = resolve)
                return { ok: true, tourId: "generated-" + count, tour: { ...sampleTour(), title: count < 4 ? "Original" : "New review" } }
            },
        })
        let { tours } = app.controller
        let snapshot = () => tours.snapshotFor(scenario.graph.repositoryId)
        let open = () =>
            app.act(() =>
                tours.open(scenario.graph.repositoryId, {
                    afterId: scenario.feature.id,
                    request,
                })
            )
        let regenerate = () => app.act(() => press(button(tourColumn()!, "Regenerate tour")))
        await open()
        let id = snapshot().columns[0]!.id
        await app.act(() => tours.resize(id, 810))
        await app.act(() => press(button(tourColumn()!, "Next →")))
        await open()
        expect(snapshot().columns).toHaveLength(1)
        expect(snapshot().selectedId).toBe(id)
        expect(tourColumn()?.querySelector(".tour-main h2")?.textContent).not.toBe("Overview")
        expect(scenario.closed).toEqual(["generated-2"])
        await app.act(() => tours.toggleMaximized(id))
        await regenerate()
        expect(requests[2]).toEqual({ regenerate: "generated-1", provider: "codex" })
        expect(tourColumn()!.getAttribute("aria-label")).toBe("Original tour")
        expect(scenario.closed).toEqual(["generated-2"])
        await regenerate()
        expect(tourColumn()!.getAttribute("aria-label")).toBe("New review tour")
        expect(snapshot()).toMatchObject({ maximizedId: id, columns: [{ id, width: 810, afterId: scenario.feature.id }] })
        expect(scenario.closed).toEqual(["generated-2", "generated-1"])

        await regenerate()
        expect(requests[4]).toEqual({ regenerate: "generated-4", provider: "codex" })
        expect(button(tourColumn()!, "Regenerating tour…").hasAttribute("disabled")).toBe(true)
        await app.act(() => press(button(tourColumn()!, "Close tour")))
        await app.act(() => finish!())
        expect(snapshot().columns).toEqual([])
        expect(scenario.closed).toEqual(["generated-2", "generated-1", "generated-4", "generated-5"])
    })

    test("a generation shows its agent's thinking once it starts, hides it on request, and cancels without a failure", async () => {
        let scenario = tourScenario()
        let progress: ((progress: { generationId: string; trace: string }) => void) | undefined
        let started: string[] = []
        let cancelled: string[] = []
        let finish: ((result: { ok: false; cancelled: true }) => void) | undefined
        let app = await startReactApp({
            ...scenario.api,
            onTourProgress: listener => {
                progress = listener
                return () => undefined
            },
            generateTour: async (_repositoryId, _request, generationId) => {
                started.push(generationId)
                return new Promise(resolve => finish = resolve)
            },
            cancelTourGeneration: async generationId => void cancelled.push(generationId),
        })
        let card = () => document.querySelector<HTMLElement>(".tour-generation")
        void app.controller.tours.open(scenario.graph.repositoryId, { request })
        // Main may yet open a saved tour, and another generation's progress isn't this one's.
        await app.act(() => progress!({ generationId: "another", trace: "Elsewhere" }))
        expect(card() == null).toBe(true)
        await app.act(() => progress!({ generationId: started[0]!, trace: "" }))
        expect(card()!.textContent).toContain("Generating tour…")
        await app.act(() => progress!({ generationId: started[0]!, trace: "Reading the diff" }))
        expect(card()!.textContent).toContain("Reading the diff")
        await app.act(() => press(button(card()!, "Hide thinking")))
        expect(card()!.textContent).not.toContain("Reading the diff")
        expect(card()!.textContent).toContain("Generating tour…")
        await app.act(() => press(button(card()!, "Show thinking")))
        expect(card()!.textContent).toContain("Reading the diff")

        await app.act(() => press(button(card()!, "Cancel")))
        expect(cancelled).toEqual(started)
        expect(card()!.textContent).toContain("Cancelling tour…")
        expect(button(card()!, "Cancel").hasAttribute("disabled")).toBe(true)
        await app.act(() => finish!({ ok: false, cancelled: true }))
        expect(card() == null).toBe(true)
        expect(tourColumn() == null).toBe(true)
        expect(document.querySelector(".react-aria-Toast") == null).toBe(true)
    })

    test("says when the tour doesn't match its commits in this repository, once main has checked it", async () => {
        let scenario = tourScenario()
        let checked: string[][] = []
        let problems = ["#21 src/orders.ts: its patch doesn't turn #21's base into its head"]
        let app = await startReactApp({
            ...scenario.api,
            checkTour: async (tourId: string, repositoryId: string) => {
                checked.push([tourId, repositoryId])
                return { ok: true as const, check: { state: "mismatch" as const, problems } }
            },
        })

        await openTour(app)

        expect(checked).toEqual([["tour-1", app.controller.columns.snapshot().repositoryId!]])
        expect(tourColumn()!.querySelector(".tour-standing")?.textContent).toBe(`This tour doesn't match its commits in this repository.${problems[0]}`)
    })

    test("opens in a column of its own beside its diff's column, with a tab", async () => {
        let scenario = tourScenario()
        let app = await startReactApp(scenario.api)
        let repositoryId = () => app.controller.columns.snapshot().repositoryId!
        let tours = () => app.controller.tours.snapshotFor(repositoryId())

        await openTour(app, scenario.feature.id)

        // It opens no Workspace Column, and its tab follows the column it opened beside.
        expect(app.controller.columns.snapshot().columns.map(column => column.id)).toEqual([scenario.feature.id])
        let row = [...document.querySelector(".column-row")!.children]
        expect(row.findIndex(group => group.contains(tourColumn()))).toBe(
            row.findIndex(group => group.querySelector(`[data-column-id="${scenario.feature.id}"]`)) + 1,
        )
        let tabs = () => [...document.querySelectorAll<HTMLElement>('[aria-label="Open columns"] [role=tab]')]
        expect(tabs().map(tab => [tab.textContent, tab.getAttribute("aria-selected")])).toEqual([[scenario.feature.name, "false"], [
            sampleTour().title,
            "true",
        ]])
        await app.act(() => press(tabs()[0]!))
        expect(tabs().map(tab => tab.getAttribute("aria-selected"))).toEqual(["true", "false"])
        await app.act(() => press(tabs()[1]!))
        expect(tabs().map(tab => tab.getAttribute("aria-selected"))).toEqual(["false", "true"])
        expect(tourColumn()?.getAttribute("aria-label")).toBe(`${sampleTour().title} tour`)
        // The column's header has the tour's title and stack, in place of the tour's own title bar.
        expect(tourColumn()!.querySelector(".tour-column-header h2")?.textContent).toBe(sampleTour().title)
        expect(tourColumn()!.querySelector(".tour-column-header .tour-stack")?.textContent).toContain("#21")
        expect(tourColumn()!.querySelector(".tour-topbar") == null).toBe(true)

        // J moves to the tour's next page only while focus is in the Tour Column.
        let page = () => tourColumn()!.querySelector(".tour-main h2")?.textContent
        let j = (element: Element) => element.dispatchEvent(new KeyboardEvent("keydown", { key: "j", bubbles: true }))
        await app.act(() => j(document.querySelector(`.column-row .column[data-column-id="${scenario.feature.id}"]`)!))
        expect(page()).toBe("Overview")
        await app.act(() => j(tourColumn()!))
        expect(page()).not.toBe("Overview")

        await app.act(() => press(button(tourColumn()!, "Maximize column")))
        let id = tours().columns[0]!.id
        expect(tours().maximizedId).toBe(id)
        expect(tourColumn()!.closest(".column-group")?.classList.contains("maximized")).toBe(true)

        // Escape first goes back to where the code map was followed from, then restores the column.
        let escape = () => tourColumn()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
        await app.act(() => tours().columns[0]!.session.controller.openNode("rounding", 0))
        await app.act(escape)
        expect(page()).not.toBe("Rounding")
        expect(tours().maximizedId).toBe(id)
        await app.act(escape)
        expect(tours().maximizedId).toBeUndefined()

        // Only one column fills the row's view: a Workspace Column maximized after the Tour Column takes its place, and
        // the other way round.
        await app.act(() => app.controller.tours.toggleMaximized(id))
        await app.act(() => app.controller.columns.toggleMaximized(scenario.feature.id))
        expect(tours().maximizedId).toBeUndefined()
        await app.act(() => app.controller.tours.toggleMaximized(id))
        expect(app.controller.columns.snapshot().maximizedId).toBeUndefined()
        await app.act(() => app.controller.tours.toggleMaximized(id))

        await app.act(() => press(button(tourColumn()!, "Close tour")))
        expect(tourColumn()).toBeNull()
        expect(scenario.closed).toEqual(["tour-1"])
    })

    test("shows the one already open when the same tour is opened again, and ends with its repository", async () => {
        let scenario = tourScenario()
        let app = await startReactApp(scenario.api)
        let repositoryId = app.controller.columns.snapshot().repositoryId!

        await openTour(app)
        await openTour(app)

        expect(app.controller.tours.snapshotFor(repositoryId)).toMatchObject({ columns: [{ id: "tour:tour-1" }], focused: { id: "tour:tour-1" } })
        expect(scenario.closed).toEqual(["tour-2"])

        await app.act(() => app.controller.closeRepository(repositoryId))

        expect(app.controller.tours.snapshotFor(repositoryId).columns).toEqual([])
        expect(scenario.closed).toEqual(["tour-2", "tour-1"])
    })

    test("leaves no tab selected for a tour that closes, and opens none for a repository that closed while it generated", async () => {
        let scenario = tourScenario()
        let opened = 0
        let generating: (() => void) | undefined
        let app = await startReactApp({
            ...scenario.api,
            // Each tour is another, and the third is still generating as its repository closes.
            generateTour: async () => {
                opened++
                if (opened == 3)
                    await new Promise<void>(resolve => generating = resolve)
                return { ok: true as const, tourId: `tour-${opened}`, tour: tourOf(`tour-${opened}`) }
            },
        })
        let repositoryId = app.controller.columns.snapshot().repositoryId!
        let tours = () => app.controller.tours.snapshotFor(repositoryId)
        await openTour(app)
        await openTour(app)

        await app.act(() => app.controller.tours.close("tour:tour-2"))
        expect(tours()).toMatchObject({ columns: [{ id: "tour:tour-1" }], selectedId: undefined, focused: undefined })

        let opening = app.controller.tours.open(repositoryId, { request })
        await app.act(() => new Promise(resolve => setTimeout(resolve)))
        await app.act(() => app.controller.closeRepository(repositoryId))
        generating!()
        await app.act(() => opening)
        expect(tours().columns).toEqual([])
        expect(scenario.closed).toEqual(["tour-2", "tour-1", "tour-3"])
    })

    test("orders a row with each Tour Column after the column it opened beside, else after every column", async () => {
        let { rowOrder } = await import("../src/renderer/react/tours")
        let view = (id: string, afterId?: string) => ({ id, afterId }) as Parameters<typeof rowOrder>[1][number]

        let order = rowOrder([{ id: "a" }, { id: "b" }], [view("end"), view("beside-a", "a"), view("closed", "gone")])

        expect(order.map(item => item.kind == "tour" ? item.view.id : item.column.id)).toEqual(["a", "beside-a", "b", "end", "closed"])
    })
})
