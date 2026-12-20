import { expect, test } from "bun:test"
import { shownFile } from "../../src/renderer/diffs/diff-files"

test("shownFile takes the last section at the top, allowing a pixel, or the first before any reaches it", () => {
    expect(shownFile([{ path: "a", top: -500 }, { path: "b", top: 0.5 }, { path: "c", top: 300 }])).toBe("b")
    expect(shownFile([{ path: "a", top: 20 }, { path: "b", top: 300 }])).toBe("a")
})
