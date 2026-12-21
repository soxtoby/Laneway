import type { FileDiffPage } from "@laneway/shared"
import { afterEach, describe, expect, test } from "bun:test"
import type { DiffLinesProps } from "../../src/renderer/diffs/diff-renderer"
import { installReactDom, renderReact } from "../react-dom"

installReactDom()
let { DiffLines } = await import("../../src/renderer/diffs/diff-lines")
let { DiffNavigationContext } = await import("../../src/renderer/diffs/diff-navigation-context")
let { createDiffNavigation } = await import("../../src/renderer/diffs/diff-navigation")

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
    test("navigating to hidden context, reveals it on the requested side and reports an out-of-range line", async () => {
        let sut = createDiffNavigation(() => {}, () => {})
        let old = [
            "export function total(items: number[]) {",
            "    return items.length",
            "}",
            "four",
            "five",
            "six",
            "seven",
            "eight",
            "let count = total([1, 2])",
        ]
        let next = [...old]
        next[1] = "    return sum(items)"
        next.push("let half = total([1]) / 2")
        let view = await renderReact(
            <DiffNavigationContext value={sut}>
                <DiffLines
                    page={page}
                    layout="split"
                    wrap={false}
                    showWhitespace={false}
                    selected={[]}
                    select={() => {}}
                    readContext={async () => ({
                        oldFile: { name: page.file.path, contents: old.join("\n") + "\n" },
                        newFile: { name: page.file.path, contents: next.join("\n") + "\n" },
                    })}
                />
            </DiffNavigationContext>,
        )
        unmount = view.unmount
        let shadow = view.container.querySelector(".pierre-diff")!.shadowRoot!
        sut.update([{ path: page.file.path, page, loading: false }])

        await view.act(() => {
            sut.open("line", { path: page.file.path, side: "deletions" })
            sut.setLine("7")
            sut.go()
        })
        for (let attempt = 0; attempt < 200 && !shadow.querySelector("[data-deletions] [data-line='7'][data-revealed]"); attempt++)
            await view.act(() => new Promise(resolve => setTimeout(resolve, 10)))
        expect(shadow.querySelector("[data-deletions] [data-line='7'][data-revealed]")?.textContent?.trim()).toBe("seven")
        expect(sut.snapshot().error).toBeUndefined()

        await view.act(() => {
            sut.setLine("500")
            sut.go()
        })
        expect(sut.snapshot().error).toContain("outside this file's old side (9 lines)")
    })

    test("navigating to an unchanged line by its old number in a unified diff, reveals the line it became", async () => {
        let sut = createDiffNavigation(() => {}, () => {})
        let moved: FileDiffPage = {
            ...page,
            lines: [{ id: 0, kind: "hunk", text: "@@ -1,2 +1,3 @@", hunk: 0 }, { id: 1, kind: "addition", text: "first", newLine: 1, hunk: 0 }, {
                id: 2,
                kind: "context",
                text: "second",
                oldLine: 1,
                newLine: 2,
                hunk: 0,
            }, { id: 3, kind: "context", text: "third", oldLine: 2, newLine: 3, hunk: 0 }],
        }
        let view = await renderReact(
            <DiffNavigationContext value={sut}>
                <DiffLines page={moved} layout="unified" wrap={false} showWhitespace={false} selected={[]} select={() => {}} />
            </DiffNavigationContext>,
        )
        unmount = view.unmount
        let shadow = view.container.querySelector(".pierre-diff")!.shadowRoot!
        sut.update([{ path: moved.file.path, page: moved, loading: false }])

        await view.act(() => sut.goTo({ path: moved.file.path, line: 2, side: "deletions" }))

        for (let attempt = 0; attempt < 200 && !shadow.querySelector("[data-revealed]"); attempt++)
            await view.act(() => new Promise(resolve => setTimeout(resolve, 10)))
        expect(shadow.querySelector("[data-line='3'][data-revealed]")?.textContent?.trim()).toBe("third")
    })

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

    test("on links, underlines a name that starts an indented line without its indentation, whether or not whitespace shows", async () => {
        for (let showWhitespace of [false, true]) {
            let { shadow } = await draw({ showWhitespace, links: { linked: name => name == "return", follow: () => {} } })

            let links = [...shadow.querySelectorAll<HTMLElement>("[data-link]")].map(link => link.textContent)

            expect(links).toEqual(["return", "return"])
            await unmount?.()
            unmount = undefined
        }
    })

    test("on counted separators, says how many lines a gap hides, with nothing to show them", async () => {
        let { shadow } = await draw({ separators: "counted" })

        expect(shadow.querySelector(".hidden-context")?.textContent).toBe("5 hidden lines")
        expect(shadow.querySelector(".expand-context") == null).toBe(true)
    })
})
