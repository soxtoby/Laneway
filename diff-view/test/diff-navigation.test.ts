import type { FileDiffPage } from "@laneway/shared"
import { describe, expect, test } from "bun:test"
import { createDiffNavigation, type DiffLocation, matchOffsets, searchDiff } from "../src/diff-navigation"

describe("DiffNavigation", () => {
    test("starting on a middle file, searches both sides, counts repeated text, and wraps in either direction", () => {
        let shown: DiffLocation[] = []
        let sut = createDiffNavigation(() => {}, target => shown.push(target))
        let files = ["a.ts", "b.ts", "c.ts"].map(path => ({ path, page: page(path), loading: false }))
        sut.update(files)
        sut.open("find", { path: "b.ts", side: "additions" })

        sut.search("needle")
        expect(sut.snapshot().matches).toHaveLength(12)
        expect(shown.at(-1)).toEqual({ path: "b.ts", line: 8, side: "deletions", offset: 0 })
        sut.next(-1)
        expect(shown.at(-1)).toEqual({ path: "a.ts", line: 11, side: "additions", offset: 0 })
        for (let index = 0; index < 9; index++)
            sut.next(1)
        expect(shown.at(-1)).toEqual({ path: "a.ts", line: 8, side: "deletions", offset: 0 })
        sut.next(-1)
        expect(shown.at(-1)?.path).toBe("c.ts")
    })

    test("waiting for another page, uses the latest query and does not navigate after closing", () => {
        let read: string[] = []
        let shown: DiffLocation[] = []
        let sut = createDiffNavigation((path, more) => read.push(`${path}:${more}`), target => shown.push(target))
        let first = page("a.ts")
        sut.update([{ path: "a.ts", page: { ...first, nextOffset: 4 }, loading: false }])
        sut.open("find", { path: "a.ts", side: "additions" })
        sut.search("missing")
        expect(read).toEqual(["a.ts:true"])
        sut.update([{ path: "a.ts", page: first, loading: true }])
        sut.search("needle")
        sut.update([{ path: "a.ts", page: first, loading: false }])
        expect(sut.snapshot().matches).toHaveLength(4)
        expect(shown).toHaveLength(1)

        sut.close()
        sut.update([{ path: "a.ts", page: page("a.ts"), loading: false }])
        expect(shown).toHaveLength(1)
        sut.next(1)
        expect(shown.at(-1)?.line).toBe(10)
    })

    test("going to a line, reads only that file and preserves the selected side", () => {
        let read: string[] = []
        let shown: DiffLocation[] = []
        let sut = createDiffNavigation(path => read.push(path), target => shown.push(target))
        sut.update([{ path: "a.ts", loading: false }, { path: "b.ts", page: page("b.ts"), loading: false }])
        sut.open("line", { path: "a.ts", side: "deletions" })
        sut.setLine("42")
        sut.go()
        expect(read).toEqual(["a.ts"])
        sut.update([{ path: "a.ts", page: page("a.ts"), loading: false }, { path: "b.ts", loading: true }])
        expect(shown).toEqual([{ path: "a.ts", line: 42, side: "deletions" }])
        for (let invalid of ["0", "-1", "2.5", "1e2", "abc"]) {
            sut.setLine(invalid)
            sut.go()
            expect(sut.snapshot().error).toBe("Enter a positive line number.")
        }
        expect(shown).toHaveLength(1)
    })

    test("failed reads and files removed from the column, reports incomplete results and drops stale matches", () => {
        let sut = createDiffNavigation(() => {}, () => {})
        sut.update([{ path: "a.ts", page: page("a.ts"), loading: false }, { path: "b.ts", loading: false, error: "Unavailable" }])
        sut.open("find", { path: "b.ts", side: "additions" })
        sut.search("needle")
        expect(sut.snapshot().matches).toHaveLength(4)
        expect(sut.snapshot().error).toContain("b.ts")
        sut.update([])
        expect(sut.snapshot().matches).toEqual([])
        expect(sut.snapshot().target).toBeUndefined()
        sut.close()
        sut.update([{ path: "c.ts", page: page("c.ts"), loading: false }])
        sut.next(1)
        expect(sut.snapshot().target?.path).toBe("c.ts")
    })
})

test("searchDiff with literal punctuation and Unicode, uses source offsets and excludes hunk headers", () => {
    let sut = page("a.ts")
    expect(searchDiff(sut, "@@")).toEqual([])
    expect(matchOffsets("İ a.b A.B", "a.b")).toEqual([2, 6])
    expect(matchOffsets("a+b [a+b]", "a+b")).toEqual([0, 5])
})

function page(path: string): FileDiffPage {
    return {
        source: { kind: "commit", objectId: "a".repeat(40) },
        file: { path, status: "modified", staged: false, unstaged: false, untracked: false, ignored: false, conflicted: false },
        view: "combined",
        version: "one",
        summary: [],
        selectable: false,
        lines: [{ id: 0, kind: "hunk", text: "@@ -8,2 +10,2 @@", hunk: 0 }, { id: 1, kind: "deletion", text: "NEEDLE", oldLine: 8, hunk: 0 }, {
            id: 2,
            kind: "addition",
            text: "needle needle",
            newLine: 10,
            hunk: 0,
        }, { id: 3, kind: "context", text: "needle", oldLine: 9, newLine: 11, hunk: 0 }],
    }
}
