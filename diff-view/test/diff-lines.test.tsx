import type { FileDiffPage } from "@laneway/shared"
import { afterEach, describe, expect, test } from "bun:test"
import { installReactDom, renderReact } from "../../desktop/test/react-dom"
import type { DiffLinesProps } from "../src/diff-renderer"

installReactDom()
let { DiffLines } = await import("../src/diff-lines")

// Line 2 of a total changed, then line 10 added after line 9; lines 4 to 8 lie between the hunks.
let page: FileDiffPage = {
    source: { kind: "commit", objectId: "a".repeat(40) },
    file: { path: "src/orders.ts", status: "modified", staged: false, unstaged: false, untracked: false, ignored: false, conflicted: false },
    view: "combined",
    version: "one",
    lines: [
        { id: 0, kind: "hunk", text: "@@ -1,3 +1,3 @@", hunk: 0 },
        { id: 1, kind: "context", text: "export function total(items: number[]) {", oldLine: 1, newLine: 1, hunk: 0 },
        { id: 2, kind: "deletion", text: "    return items.length", oldLine: 2, hunk: 0 },
        { id: 3, kind: "addition", text: "    return sum(items)", newLine: 2, hunk: 0 },
        { id: 4, kind: "context", text: "}", oldLine: 3, newLine: 3, hunk: 0 },
        { id: 5, kind: "hunk", text: "@@ -9,1 +9,2 @@", hunk: 1 },
        { id: 6, kind: "context", text: "let count = total([1, 2])", oldLine: 9, newLine: 9, hunk: 1 },
        { id: 7, kind: "addition", text: "let half = total([1]) / 2", newLine: 10, hunk: 1 },
    ],
    summary: [],
    selectable: false,
}

let unmount: (() => Promise<void>) | undefined
afterEach(async () => {
    await unmount?.()
    unmount = undefined
})

async function draw(props: Partial<DiffLinesProps> & { annotations?: Parameters<typeof DiffLines>[0]["annotations"] }) {
    let view = await renderReact(<DiffLines page={page} layout="unified" wrap={false} showWhitespace={false} selected={[]} select={() => {}} {...props} />)
    unmount = view.unmount
    let shadow = view.container.querySelector(".pierre-diff")!.shadowRoot!
    // Pierre draws once its highlighter has loaded, which takes a moment the first time.
    for (let attempt = 0; attempt < 200 && !shadow.querySelector("[data-code] [data-line]"); attempt++)
        await view.act(() => new Promise(resolve => setTimeout(resolve, 10)))
    return { view, shadow }
}

describe("DiffLines", () => {
    test("on an annotation, draws a row after its line that shows the host's element", async () => {
        let { view, shadow } = await draw({ annotations: [{ side: "additions", lineNumber: 3, content: <span id="gap">5 lines hidden</span> }] })

        let slotted = view.container.querySelector("#gap")?.parentElement
        expect(slotted?.getAttribute("slot")).toBe("annotation-additions-3")
        expect(shadow.querySelector("[data-line-annotation] slot[name='annotation-additions-3']") != null).toBe(true)
    })

    test("on marked lines, marks the numbers of the new file's lines and of the old file's deleted ones", async () => {
        let { shadow } = await draw({ marked: { new: [2, 9], old: [2] } })

        let marked = [...shadow.querySelectorAll<HTMLElement>("[data-column-number][data-marked]")].map(element =>
            `${element.dataset.lineType}:${element.dataset.columnNumber}`
        )
        expect(marked.sort()).toEqual(["change-addition:2", "change-deletion:2", "context:9"])
    })

    test("on links, underlines the names that lead somewhere and follows one where it's clicked", async () => {
        let followed: string[] = []
        let { view, shadow } = await draw({ links: { linked: name => name == "total", follow: (name, line) => void followed.push(`${name}@${line}`) } })

        let links = [...shadow.querySelectorAll<HTMLElement>("[data-link]")]
        await view.act(() => links.at(-1)!.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true })))

        expect(links.map(link => link.textContent)).toEqual(["total", "total", "total"])
        expect(followed).toEqual(["total@10"])
    })

    test("on counted separators, says how many lines a gap hides, with nothing to show them", async () => {
        let { shadow } = await draw({ separators: "counted" })

        expect(shadow.querySelector(".hidden-context")?.textContent).toBe("5 hidden lines")
        expect(shadow.querySelector(".expand-context") == null).toBe(true)
    })
})
