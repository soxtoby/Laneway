import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import type { Window as HappyWindow } from "happy-dom"
import { button, installReactDom, press, startReactApp, stopReactApps, submit, type } from "./react-dom"
import { inspectionScenario } from "./renderer-fixtures"

let browserWindow: HappyWindow
beforeAll(() => {
    browserWindow = installReactDom()
})
afterEach(stopReactApps)
afterAll(() => browserWindow.close())

describe("Diff column navigation", () => {
    test("finding from the second file, unfolds matches, wraps, and closes without changing line selection", async () => {
        let app = await startReactApp(inspectionScenario().api)
        await app.act(() => press(button(document.querySelector(".working-changes .commit-header")!, "Open diff column")))
        let column = document.querySelector<HTMLElement>(".diff-column")!
        let files = [...column.querySelectorAll<HTMLElement>("[data-diff-path]")]
        await app.act(() => press(button(column, "Collapse all")))
        await app.act(() => {
            button(files[1]!, "Expand other.txt").focus()
            key(document.activeElement!, "f", { ctrlKey: true })
        })
        let input = column.querySelector<HTMLInputElement>("input[aria-label='Find in diffs']")!
        await app.act(() => type(input, "new"))
        await settled(app, () => !!activeMatch(files[1]!))
        expect(activeMatch(files[1]!)?.textContent).toBe("new")
        expect(column.querySelector(".diff-match-count")?.textContent).toBe("2 of 2")
        expect(document.activeElement == input).toBe(true)

        await app.act(() => key(input, "Enter"))
        await settled(app, () => !!activeMatch(files[0]!))
        expect(column.querySelector(".diff-match-count")?.textContent).toBe("1 of 2")
        await app.act(() => key(input, "F3", { shiftKey: true }))
        await settled(app, () => !!activeMatch(files[1]!))
        await app.act(() => key(input, "Escape"))
        expect(column.querySelector(".diff-navigation") == null).toBe(true)
        expect(document.activeElement == files[1]!.querySelector(".pierre-diff")).toBe(true)
        expect(column.querySelector(".line-selection") == null).toBe(true)
        expect(activeMatch(files[1]!) == null).toBe(true)
        await app.act(() => key(document.activeElement!, "F3"))
        await settled(app, () => !!activeMatch(files[0]!))
    })

    test("going to a line, uses new numbers in unified view and the focused or default side in split view", async () => {
        let scenario = inspectionScenario()
        scenario.page.lines = [
            { id: 0, kind: "hunk", text: "@@ -1,3 +1,2 @@", hunk: 0 },
            { id: 1, kind: "deletion", text: "removed", oldLine: 1, hunk: 0 },
            { id: 2, kind: "context", text: "stays", oldLine: 2, newLine: 1, hunk: 0 },
            { id: 3, kind: "deletion", text: "old", oldLine: 3, hunk: 0 },
            { id: 4, kind: "addition", text: "new", newLine: 2, hunk: 0 },
        ]
        let app = await startReactApp(scenario.api)
        await app.act(() => press(button(document.querySelector(".working-changes .commit-header")!, "Open diff column")))
        let column = document.querySelector<HTMLElement>(".diff-column")!
        let file = column.querySelector<HTMLElement>("[data-diff-path]")!
        await settled(app, () => !!file.querySelector(".pierre-diff")?.shadowRoot?.querySelector("[data-line]"))

        for (let layout of ["Unified", "Side by side"]) {
            await app.act(() => press(button(file, layout)))
            for (let old of [true, false]) {
                let host = file.querySelector<HTMLElement>(".pierre-diff")!
                await app.act(() => {
                    if (old) {
                        host.focus()
                        host.shadowRoot!.querySelector("[data-line-type='change-deletion']")!
                            .dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }))
                    } else {
                        button(file, layout).focus()
                    }
                    key(document.activeElement!, "g", { ctrlKey: true })
                })
                let side = layout == "Side by side" && old ? "Old" : "New"
                expect(column.querySelector(".diff-navigation-location")?.textContent).toContain(`${side} line`)
                let input = column.querySelector<HTMLInputElement>("input[aria-label='Line number']")!
                await app.act(() => {
                    type(input, "1")
                    submit(column.querySelector<HTMLFormElement>(".diff-navigation")!)
                })
                let expected = side == "Old" ? "change-deletion" : "context"
                await settled(app, () => !!host.shadowRoot!.querySelector(`[data-line='1'][data-line-type='${expected}'][data-revealed]`))
                expect(host.shadowRoot!.querySelector(`[data-line='1'][data-line-type='${expected}'][data-revealed]`)?.textContent?.trim()).toBe(
                    side == "Old" ? "removed" : "stays",
                )
                expect(column.querySelector(".diff-navigation [role=alert]") == null).toBe(true)
                await app.act(() => key(input, "Escape"))
            }
        }
    })
})

function key(target: Element, key: string, modifiers: KeyboardEventInit = {}) {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, composed: true, ...modifiers }))
}

function activeMatch(file: Element) {
    return file.querySelector(".pierre-diff")?.shadowRoot?.querySelector("mark[data-current]")
}

async function settled(app: { act(action: () => unknown): Promise<void> }, ready: () => boolean) {
    for (let attempt = 0; attempt < 200 && !ready(); attempt++)
        await app.act(() => new Promise(resolve => setTimeout(resolve, 10)))
    expect(ready()).toBe(true)
}
