import type { FileDiffPage } from "@laneway/shared"
import { describe, expect, test } from "bun:test"
import { createDiffNavigation, type DiffLocation, matchOffsets, searchDiff } from "../../src/renderer/diffs/diff-navigation"
import type { MarkdownVersions } from "../../src/renderer/diffs/markdown-files"

describe("DiffNavigation", () => {
    test("searching rendered documents, finds formatted text outside the patch and keeps both changed sides", async () => {
        let sut = createDiffNavigation(() => {}, () => {}, async () => ({
            old: "# Guide\n\nA **formatted** phrase.\n\nOld needle.",
            new: "# Guide\n\nA **formatted** phrase.\n\nNew needle.",
        }))
        let file = { path: "guide.md", page: page("guide.md"), loading: false }
        sut.update([{ ...file, rendered: "unified" }])
        sut.open("find", { path: file.path, side: "additions" })
        sut.search("formatted phrase")
        await waitFor(() => !sut.snapshot().loading)
        expect(sut.snapshot().matches).toEqual([{ path: "guide.md", line: 2, block: 1, side: "additions", offset: 2 }])

        sut.update([{ ...file, rendered: "split" }])
        expect(sut.snapshot().matches).toHaveLength(1)
        sut.search("needle")
        expect(sut.snapshot().matches.map(match => match.side)).toEqual(["deletions", "additions"])
        sut.update([file])
        expect(sut.snapshot().matches).toEqual(searchDiff(file.page, "needle"))
    })

    test("documents loading during query changes or close, uses the latest query and ignores canceled reads", async () => {
        let resolve: (versions: MarkdownVersions) => void = () => {}
        let signal: AbortSignal | undefined
        let shown: DiffLocation[] = []
        let sut = createDiffNavigation(() => {}, target => shown.push(target), (_page, request) => {
            signal = request
            return new Promise(done => resolve = done)
        })
        let file = { path: "guide.md", page: page("guide.md"), loading: false, rendered: "unified" as const }
        sut.update([file])
        sut.open("find", { path: file.path, side: "additions" })
        sut.search("missing")
        sut.search("latest")
        resolve({ new: "The **latest** text." })
        await waitFor(() => !sut.snapshot().loading)
        expect(shown).toEqual([{ path: file.path, line: 1, block: 0, side: "additions", offset: 4 }])

        sut.update([{ ...file, page: { ...file.page, version: "two" } }])
        let obsolete = resolve
        sut.update([{ ...file, page: { ...file.page, version: "three" } }])
        obsolete({ new: "latest obsolete" })
        await new Promise(done => setTimeout(done, 10))
        expect(sut.snapshot().loading).toBe(true)
        expect(shown).toHaveLength(1)
        resolve({ new: "Fresh latest" })
        await waitFor(() => !sut.snapshot().loading)
        expect(shown.at(-1)?.offset).toBe(6)

        sut.update([{ ...file, page: { ...file.page, version: "four" } }])
        sut.close()
        expect(signal?.aborted).toBe(true)
        resolve({ new: "latest latest" })
        await new Promise(done => setTimeout(done, 10))
        expect(shown).toHaveLength(2)
        expect(sut.snapshot().target).toBeUndefined()
    })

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

    test("going to a place asked for from outside, waits for its file to be listed and read whole, and opens no bar", () => {
        let read: string[] = []
        let shown: DiffLocation[] = []
        let sut = createDiffNavigation((path, more) => read.push(`${path}:${more}`), target => shown.push(target))

        sut.goTo({ path: "a.ts", line: 9, side: "deletions" })
        sut.update([{ path: "a.ts", loading: true }])
        sut.update([{ path: "a.ts", page: { ...page("a.ts"), nextOffset: 4 }, loading: false }])
        expect(read).toEqual(["a.ts:true"])
        expect(shown).toEqual([])
        sut.update([{ path: "a.ts", page: page("a.ts"), loading: false }])

        expect(shown).toEqual([{ path: "a.ts", line: 9, side: "deletions" }])
        expect(sut.snapshot()).toMatchObject({ target: { path: "a.ts", line: 9, side: "deletions" } })
        expect(sut.snapshot().mode).toBeUndefined()
    })

    test("a place given up before its file arrives, or once it has shown, is forgotten", () => {
        let shown: DiffLocation[] = []
        let sut = createDiffNavigation(() => {}, target => shown.push(target))

        sut.goTo({ path: "a.ts", line: 9, side: "additions" })
        sut.goTo(undefined)
        sut.update([{ path: "a.ts", page: page("a.ts"), loading: false }])
        expect(shown).toEqual([])

        sut.goTo({ path: "a.ts", line: 11, side: "additions" })
        expect(sut.snapshot().target?.line).toBe(11)
        sut.goTo(undefined)
        expect(sut.snapshot().target).toBeUndefined()
    })

    test("a place its diff can't show, gives way to its file, where a line gone to from the bar says why", () => {
        let lost: string[] = []
        let sut = createDiffNavigation(() => {}, () => {}, undefined, path => lost.push(path))
        sut.update([{ path: "a.ts", page: page("a.ts"), loading: false }])

        sut.goTo({ path: "a.ts", line: 900, side: "additions" })
        sut.failed(sut.snapshot().target!.serial, "Line 900 is outside this file.")
        expect(lost).toEqual(["a.ts"])
        expect(sut.snapshot()).toMatchObject({ target: undefined, error: undefined })

        sut.open("line", { path: "a.ts", side: "additions" })
        sut.setLine("900")
        sut.go()
        sut.failed(sut.snapshot().target!.serial, "Line 900 is outside this file.")
        expect(lost).toHaveLength(1)
        expect(sut.snapshot().error).toBe("Line 900 is outside this file.")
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

async function waitFor(ready: () => boolean) {
    for (let attempt = 0; attempt < 200 && !ready(); attempt++)
        await new Promise(resolve => setTimeout(resolve, 10))
    expect(ready()).toBe(true)
}
