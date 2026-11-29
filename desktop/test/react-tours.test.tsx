import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import type { Window as HappyWindow } from "happy-dom"
import { sampleTour } from "../../tour/test/sample-tour"
import { button, installReactDom, press, startReactApp, stopReactApps, type } from "./react-dom"
import { historyOf, inspectionScenario } from "./renderer-fixtures"

let browserWindow: HappyWindow

beforeAll(() => {
    browserWindow = installReactDom()
})

afterEach(stopReactApps)

afterAll(() => browserWindow.close())

// The sample tour's stack: #21 `totals` at b on main at a, then #22 `rounding` at c on it.
let sha = (digit: string) => digit.repeat(40)
let [a, b, c] = [sha("a"), sha("b"), sha("c")]

/**
 * The inspection scenario's branches over the tour's commits: `feature/laneway`, the open column, has one commit on
 * #21's head, and `other/team`, which has no column, one on #22's, unless it doesn't hold it. Each tour main opens has
 * an ID of its own.
 */
function tourScenario(holding = true) {
    let scenario = inspectionScenario()
    let [main, feature, other] = scenario.graph.branches
    let parents: Record<string, string[]> = { [a]: [], [b]: [a], [c]: [b], [main!.tip]: [], [feature!.tip]: [b], [other!.tip]: [holding ? c : main!.tip] }
    let refs = Object.fromEntries(scenario.graph.branches.map(branch => [branch.preferredRef, branch.tip]))
    let opened = 0
    let closed: string[] = []
    let api = {
        ...scenario.api,
        readBranchHistory: historyOf(parents, refs),
        openTour: async () => ({ ok: true as const, tourId: `tour-${++opened}`, tour: sampleTour() }),
        closeTour: async (tourId: string) => void closed.push(tourId),
    }
    return { ...scenario, api, feature: feature!, other: other!, closed }
}

async function openTour(app: Awaited<ReturnType<typeof startReactApp>>) {
    await app.act(() => press(button(document.body, "Command Lens")))
    await app.act(() => type(document.querySelector<HTMLInputElement>('[aria-label="Command Lens"] input')!, "tour"))
    await app.act(() => press(document.querySelector<HTMLElement>('[aria-label="Command Lens"] [role="menuitem"]')!))
}

let tourColumn = () => document.querySelector<HTMLElement>(".tour-column")
let statuses = () => [...tourColumn()!.querySelectorAll(".tour-stack-status")].map(status => status.textContent)

describe("Tour Column", () => {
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

    test("opens from the Command Lens in a column of its own beside its branch's, with a tab, saying where each branch has moved since", async () => {
        let scenario = tourScenario()
        let app = await startReactApp(scenario.api)
        let repositoryId = () => app.controller.columns.snapshot().repositoryId!
        let tours = () => app.controller.tours.snapshotFor(repositoryId())

        await openTour(app)

        // It opens no Workspace Column, and changes nothing in the Branch Graph.
        expect(app.controller.columns.snapshot().columns.map(column => column.id)).toEqual([scenario.feature.id])
        expect(app.controller.columns.snapshot().graphView.showAll).toBe(false)
        // #22's branch has no column, so it opens after #21's, and its tab follows that column's.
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
        expect(statuses()).toEqual(["1 commit since this tour", "1 commit since this tour"])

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

        await app.act(() => press(button(tourColumn()!, `Compare this tour's #22 with ${scenario.other.name}`)))
        expect(app.controller.columns.snapshot().columns.find(column => column.kind == "comparison")).toMatchObject({
            comparison: { from: { ref: { kind: "commit", objectId: c } }, to: { ref: { kind: "branch", ref: scenario.other.preferredRef } } },
        })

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

    test("leaves no tab selected for a tour that closes, and opens none for a repository that closed while it was read", async () => {
        let scenario = tourScenario()
        let opened = 0
        let reading: (() => void) | undefined
        let app = await startReactApp({
            ...scenario.api,
            // Each tour is another, and the third waits on its branches.
            openTour: async () => {
                opened++
                return { ok: true as const, tourId: `tour-${opened}`, tour: { ...sampleTour(), title: `Tour ${opened}` } }
            },
            readBranchGraph: async (id, refresh, allBranches) => {
                if (allBranches && opened == 3)
                    await new Promise<void>(resolve => reading = resolve)
                return scenario.api.readBranchGraph(id, refresh, allBranches)
            },
        })
        let repositoryId = app.controller.columns.snapshot().repositoryId!
        let tours = () => app.controller.tours.snapshotFor(repositoryId)
        await openTour(app)
        await openTour(app)

        await app.act(() => app.controller.tours.close("tour:tour-2"))
        expect(tours()).toMatchObject({ columns: [{ id: "tour:tour-1" }], selectedId: undefined, focused: undefined })

        let opening = app.controller.tours.open(repositoryId)
        await app.act(() => new Promise(resolve => setTimeout(resolve)))
        await app.act(() => app.controller.closeRepository(repositoryId))
        reading?.()
        await app.act(() => opening)
        expect(tours().columns).toEqual([])
        expect(scenario.closed).toEqual(["tour-2", "tour-1", "tour-3"])
    })

    test("runs File Scripts in the worktree of its highest checked-out branch, else the Main Worktree", async () => {
        let scenario = tourScenario()
        let app = await startReactApp(scenario.api)
        let { tourRoot } = await import("../src/renderer/react/tours")
        await openTour(app)
        let { session } = app.controller.tours.snapshotFor(app.controller.columns.snapshot().repositoryId!).columns[0]!
        let graph = app.controller.columns.snapshot().graph!
        let checkedOut = (branchId: string, path: string) => ({
            ...graph,
            branches: graph.branches.map(branch =>
                branch.id == branchId ? { ...branch, checkedOut: [{ path, name: "linked", head: branch.tip, main: false }] } : { ...branch, checkedOut: [] }
            ),
        })

        expect(tourRoot(session, checkedOut(scenario.feature.id, "D:\\Source\\totals"), "D:\\Source\\main")).toBe("D:\\Source\\totals")
        expect(tourRoot(session, checkedOut(scenario.other.id, "D:\\Source\\rounding"), "D:\\Source\\main")).toBe("D:\\Source\\rounding")
        expect(tourRoot(session, { ...graph, branches: graph.branches.map(branch => ({ ...branch, checkedOut: [] })) }, "D:\\Source\\main")).toBe(
            "D:\\Source\\main",
        )
    })

    test("reads every branch, again when that read is cancelled, without showing them in the Branch Graph", async () => {
        let scenario = tourScenario()
        let shown = scenario.graph.branches.filter(branch => branch.id != scenario.other.id)
        let cancel = true
        let app = await startReactApp({
            ...scenario.api,
            readBranchGraph: async (_id, _refresh, allBranches) => {
                if (allBranches && cancel) {
                    cancel = false
                    return { ok: false, error: { code: "git.cancelled", message: "Branch Graph read cancelled." } }
                }
                return { ok: true, graph: allBranches ? scenario.graph : { ...scenario.graph, branches: shown } }
            },
        })

        await openTour(app)

        expect(app.controller.columns.snapshot()).toMatchObject({ graphView: { showAll: false } })
        expect(statuses()).toEqual(["1 commit since this tour", "1 commit since this tour"])
        expect((app.controller.snapshot() as { notice?: unknown }).notice).toBeUndefined()
    })

    test("opens a tour no branch here holds the top of, saying so", async () => {
        let scenario = tourScenario(false)
        let app = await startReactApp(scenario.api)

        await openTour(app)

        expect(statuses()).toEqual(["1 commit since this tour", "Not in this repository"])
        expect(scenario.closed).toEqual([])
    })

    test("orders a row with each Tour Column after the column it opened beside, else after every column", async () => {
        let { rowOrder } = await import("../src/renderer/react/tours")
        let view = (id: string, afterId?: string) => ({ id, afterId }) as Parameters<typeof rowOrder>[1][number]

        let order = rowOrder([{ id: "a" }, { id: "b" }], [view("end"), view("beside-a", "a"), view("closed", "gone")])

        expect(order.map(item => item.kind == "tour" ? item.view.id : item.column.id)).toEqual(["a", "beside-a", "b", "end", "closed"])
    })
})
