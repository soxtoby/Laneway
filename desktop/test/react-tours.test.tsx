import { parseWorkspacePresentation } from "@laneway/settings"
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
 * #21's head, and `other/team`, which has no column, one on #22's.
 */
function tourScenario(holding = true) {
    let scenario = inspectionScenario()
    let [main, feature, other] = scenario.graph.branches
    let parents: Record<string, string[]> = { [a]: [], [b]: [a], [c]: [b], [main!.tip]: [], [feature!.tip]: [b], [other!.tip]: [holding ? c : main!.tip] }
    let refs = Object.fromEntries(scenario.graph.branches.map(branch => [branch.preferredRef, branch.tip]))
    let closed: string[] = []
    let api = {
        ...scenario.api,
        readBranchHistory: historyOf(parents, refs),
        openTour: async () => ({ ok: true as const, tourId: "tour-1", tour: sampleTour() }),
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

    test("opens from the Command Lens beside the column of its top branch, saying where each branch has moved since", async () => {
        let scenario = tourScenario()
        let app = await startReactApp(scenario.api)

        await openTour(app)

        expect(app.controller.columns.snapshot().columns.map(column => column.id)).toEqual([scenario.feature.id, scenario.other.id])
        expect(tourColumn()?.dataset.sourceColumnId).toBe(scenario.other.id)
        expect(tourColumn()?.getAttribute("aria-label")).toBe(`${sampleTour().title} tour`)
        expect([...tourColumn()!.querySelectorAll(".tour-stack-status")].map(status => status.textContent)).toEqual([
            "1 commit since this tour",
            "1 commit since this tour",
        ])

        // J moves to the tour's next page only while focus is in the Tour Column.
        let page = () => tourColumn()!.querySelector(".tour-main h2")?.textContent
        let j = (element: Element) => element.dispatchEvent(new KeyboardEvent("keydown", { key: "j", bubbles: true }))
        await app.act(() => j(document.querySelector(`.column-row .column[data-column-id="${scenario.other.id}"]`)!))
        expect(page()).toBe("Overview")
        await app.act(() => j(tourColumn()!))
        expect(page()).not.toBe("Overview")

        await app.act(() => press(button(tourColumn()!, "Maximize column")))
        expect(app.controller.columns.snapshot().maximizedId).toBe(scenario.other.id)
        expect(tourColumn()!.closest(".column-group")?.classList.contains("maximized")).toBe(true)

        // Escape first goes back to where the code map was followed from, then restores the column.
        let view = app.controller.inspection.snapshot().auxiliary[scenario.other.id]!.find(candidate => candidate.kind == "tour")!
        let escape = () => tourColumn()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
        await app.act(() => view.kind == "tour" && view.session.controller.openNode("rounding", 0))
        await app.act(escape)
        expect(page()).not.toBe("Rounding")
        expect(app.controller.columns.snapshot().maximizedId).toBe(scenario.other.id)
        await app.act(escape)
        expect(app.controller.columns.snapshot().maximizedId).toBeUndefined()

        await app.act(() => press(button(tourColumn()!, `Compare this tour's #22 with ${scenario.other.name}`)))
        expect(app.controller.columns.snapshot().columns.find(column => column.kind == "comparison")).toMatchObject({
            comparison: { from: { ref: { kind: "commit", objectId: c } }, to: { ref: { kind: "branch", ref: scenario.other.preferredRef } } },
        })

        await app.act(() => press(button(tourColumn()!, "Close tour")))
        expect(tourColumn()).toBeNull()
        expect(scenario.closed).toEqual(["tour-1"])
    })

    test("gives a branch the Branch Graph leaves out its column by showing every branch, and reads again when cancelled", async () => {
        let scenario = tourScenario()
        let shown = scenario.graph.branches.filter(branch => branch.id != scenario.other.id)
        let cancel = false
        let app = await startReactApp({
            ...scenario.api,
            // Main refuses a Workspace State that focuses a column it doesn't keep.
            updateWorkspace: async next => {
                parseWorkspacePresentation(next)
                return scenario.api.updateWorkspace(next)
            },
            readBranchGraph: async (_id, _refresh, allBranches) => {
                if (allBranches && cancel) {
                    cancel = false
                    return { ok: false, error: { code: "git.cancelled", message: "Branch Graph read cancelled." } }
                }
                return { ok: true, graph: allBranches ? scenario.graph : { ...scenario.graph, branches: shown } }
            },
        })
        await app.act(() => press(button(document.body, "Command Lens")))
        await app.act(() => type(document.querySelector<HTMLInputElement>('[aria-label="Command Lens"] input')!, "tour"))
        cancel = true

        await app.act(() => press(document.querySelector<HTMLElement>('[aria-label="Command Lens"] [role="menuitem"]')!))

        expect(app.controller.columns.snapshot()).toMatchObject({ graphView: { showAll: true, shown: false } })
        expect(tourColumn()?.dataset.sourceColumnId).toBe(scenario.other.id)
        expect((app.controller.snapshot() as { notice?: unknown }).notice).toBeUndefined()
    })

    test("refuses a tour no branch here holds the top of", async () => {
        let scenario = tourScenario(false)
        let app = await startReactApp(scenario.api)

        await openTour(app)

        expect(tourColumn()).toBeNull()
        expect(app.controller.snapshot()).toMatchObject({ notice: { message: expect.stringContaining("No branch here holds #22") } })
        expect(scenario.closed).toEqual(["tour-1"])
    })
})
