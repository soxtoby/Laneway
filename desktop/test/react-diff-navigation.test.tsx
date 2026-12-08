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
    test("finding rendered Markdown, unfolds formatted matches, wraps between files, and restores focus on close", async () => {
        let scenario = inspectionScenario()
        let files = ["a.md", "b.md"].map(path => ({ ...scenario.page.file, path }))
        let unchanged = "# Guide\n\nFirst block.\n\nA **formatted** [phrase](https://example.com/).\n\nThird block.\n\nFourth block.\n\n"
        let app = await startReactApp({
            ...scenario.api,
            readChanges: async (_id, _requestId, request) => ({
                ok: true,
                inventory: { source: request.source, files, version: "docs", parents: [] },
            }),
            readFileDiff: async (_id, _requestId, request) => ({
                ok: true,
                page: { ...scenario.page, source: request.source, file: files.find(file => file.path == request.path)! },
            }),
            readFileVersion: async (_id, _requestId, request) => ({
                ok: true,
                content: { state: "ready", bytes: new TextEncoder().encode(unchanged + (request.side == "old" ? "Old ending." : "New ending.")), size: 0 },
            }),
        })
        await app.act(() => press(button(document.querySelector(".working-changes .commit-header")!, "Open diff column")))
        let column = document.querySelector<HTMLElement>(".diff-column")!
        let renderedToggle = button(column, "Show rendered Markdown")
        if (renderedToggle.getAttribute("aria-pressed") != "true")
            await app.act(() => press(renderedToggle))
        await settled(app, () => !!column.querySelector(".markdown-gap"))
        expect(column.textContent?.includes("formatted")).toBe(false)
        await app.act(() => press(button(column, "Collapse all")))
        await app.act(() => {
            button(column, "Expand a.md").focus()
            key(document.activeElement!, "f", { ctrlKey: true })
        })
        let input = column.querySelector<HTMLInputElement>("input[aria-label='Find in diffs']")!
        await app.act(() => type(input, "formatted phrase"))
        let current = () => [...column.querySelectorAll(".markdown-diff mark[data-current]")]
        await settled(app, () => current().length > 0)
        expect(current().map(mark => mark.textContent).join("")).toBe("formatted phrase")
        expect(current()[0]?.closest("[data-diff-path]")?.getAttribute("data-diff-path")).toBe("a.md")
        expect(column.querySelector(".diff-match-count")?.textContent).toBe("1 of 2")
        expect(current()[0]?.closest("strong") != null).toBe(true)
        expect(current().at(-1)?.closest("a")?.getAttribute("href")).toBe("https://example.com/")

        await app.act(() => key(input, "F3", { shiftKey: true }))
        await settled(app, () => current()[0]?.closest("[data-diff-path]")?.getAttribute("data-diff-path") == "b.md")
        expect(column.querySelector(".diff-match-count")?.textContent).toBe("2 of 2")
        expect(document.activeElement == input).toBe(true)
        await app.act(() => key(input, "Escape"))
        expect(document.activeElement?.getAttribute("aria-label")).toBe("Rendered Markdown")
        expect(column.querySelector("mark[data-search]") == null).toBe(true)
    })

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

        for (let split of [false, true]) {
            if (split)
                await app.act(() => press(button(file, "Side by side")))
            expect(button(file, "Side by side").getAttribute("aria-pressed")).toBe(String(split))
            for (let old of [true, false]) {
                let host = file.querySelector<HTMLElement>(".pierre-diff")!
                await app.act(() => {
                    if (old) {
                        host.focus()
                        host.shadowRoot!.querySelector("[data-line-type='change-deletion']")!
                            .dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }))
                    } else {
                        button(file, "Side by side").focus()
                    }
                    key(document.activeElement!, "g", { ctrlKey: true })
                })
                let side = split && old ? "Old" : "New"
                let input = column.querySelector<HTMLInputElement>("input[aria-label='Line number']")!
                expect(input.placeholder).toBe(`${side} line number`)
                expect(input.closest("[data-diff-path]") == file).toBe(true)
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
