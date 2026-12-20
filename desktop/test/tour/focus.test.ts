import type { FileDiffPage } from "@laneway/shared"
import { describe, expect, test } from "bun:test"
import { pierrePatch } from "../../src/renderer/diffs/diff-patch"
import { focusExcerpt, type FocusFile, focusLines } from "../../src/tour/focus"
import type { FocusEntry } from "../../src/tour/format"
import { parseRows, patchLines } from "../../src/tour/patch"

let words = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"]

// Twelve lines with the third replaced and the tenth deleted, as Git diffs it with the whole file for context.
let changed = file("modified", [
    "@@ -1,12 +1,11 @@",
    " one",
    " two",
    "-three",
    "+THREE",
    ...words.slice(3, 9).map(word => ` ${word}`),
    "-ten",
    " eleven",
    " twelve",
])

function file(status: FocusFile["status"], patch: string[]): FocusFile {
    let rows = parseRows(patch.join("\n"))
    return {
        path: "src/count.ts",
        status,
        rows,
        oldLines: rows.filter(row => row.type != "add").map(row => row.text),
        newLines: rows.filter(row => row.type != "del").map(row => row.text),
    }
}

function lines(spec: FocusEntry[], sut = changed) {
    let problems: string[] = []
    let result = [...focusLines(sut, spec, problem => problems.push(problem))].sort((a, b) => a - b)
    return { result, problems }
}

function excerpt(spec: FocusEntry[], sut = changed) {
    let problems: string[] = []
    let result = focusExcerpt(sut, focusLines(sut, spec, problem => problems.push(problem)), problem => problems.push(problem))
    return { result, problems }
}

describe("focusLines", () => {
    test("on anchors, chooses each one's first line after the last found", () => {
        expect(lines(["e"]).result).toEqual([1])
        expect(lines(["eight", "e"]).result).toEqual([8, 9])
    })

    test("on lines two apart or nearer, shows the lines between them", () => {
        expect(lines(["four", "seven"]).result).toEqual([4, 5, 6, 7])
        expect(lines(["four", "eight"]).result).toEqual([4, 8])
    })

    test("on a count from an anchor, chooses that many lines", () => {
        expect(lines([{ a: "six", n: 2 }]).result).toEqual([6, 7])
    })

    test("on a pattern, chooses every line it matches", () => {
        expect(lines([{ re: "^t" }]).result).toEqual([2, 11])
    })

    test("on changes, chooses added lines and the line after each deletion", () => {
        expect(lines(["changes"]).result).toEqual([3, 10])
    })

    test("on an anchor nowhere in the file, reports it", () => {
        expect(lines(["thirteen"]).problems).toEqual(["anchor not found: thirteen"])
    })
})

describe("focusExcerpt", () => {
    test("on changes far apart, makes a hunk of each with what lies between", () => {
        let { result, problems } = excerpt(["changes"])

        expect(problems).toEqual([])
        expect(result!.patch).toBe(
            "diff --git a/src/count.ts b/src/count.ts\n--- a/src/count.ts\n+++ b/src/count.ts\n@@ -3,1 +3,1 @@\n-three\n+THREE\n@@ -10,2 +10,1 @@\n-ten\n eleven\n",
        )
        expect(result!.lead).toEqual({ hidden: 2, changed: 0 })
        expect(result!.gaps).toEqual([{ side: "additions", lineNumber: 3, hidden: 6, changed: 0 }, {
            side: "additions",
            lineNumber: 10,
            hidden: 1,
            changed: 0,
        }])
        expect(result!).toMatchObject({ lines: [3, 10], deleted: [3, 10] })
    })

    test("on lines that disagree with the file, reports each", () => {
        let drifted = { ...changed, newLines: changed.newLines.map(line => line == "THREE" ? "Three" : line) }

        expect(excerpt([{ a: "two", n: 2 }], drifted).problems).toEqual(["focused hunk disagrees with the new file at 3"])
    })
})

describe("patchLines", () => {
    // diff-view rebuilds each hunk's header from its lines, so lines that convert correctly draw the hunks the patch has.
    function drawnHunks(patch: string) {
        let page: FileDiffPage = {
            source: { kind: "working", worktreePath: "C:/work" },
            file: { path: "src/count.ts", status: "modified", staged: false, unstaged: true, untracked: false, ignored: false, conflicted: false },
            view: "combined",
            version: "one",
            lines: patchLines(patch),
            summary: [],
            selectable: false,
        }
        return pierrePatch(page)!.hunks.map(hunk => [hunk.deletionStart, hunk.deletionCount, hunk.additionStart, hunk.additionCount])
    }

    test("on an excerpt's separate hunks, draws each where the excerpt has it", () => {
        expect(drawnHunks(excerpt(["changes"]).result!.patch)).toEqual([[3, 1, 3, 1], [10, 2, 10, 1]])
    })

    // A deletion shows with the line after it, so only a deleted file's hunk is deletions alone.
    test("on a deleted file, draws its lines from the first", () => {
        let deleted = file("deleted", ["@@ -1,3 +0,0 @@", "-one", "-two", "-three"])

        expect(drawnHunks(excerpt(["changes"], deleted).result!.patch)).toEqual([[1, 3, 0, 0]])
    })

    test("on an added file, draws its lines from the first", () => {
        let added = file("added", ["@@ -0,0 +1,3 @@", "+one", "+two", "+three"])

        expect(drawnHunks(excerpt(["all"], added).result!.patch)).toEqual([[0, 0, 1, 3]])
    })

    test("on Windows line endings, draws the hunk and keeps each line's carriage return", () => {
        let crlf = file("modified", ["@@ -1,3 +1,3 @@", " one\r", "-two\r", "+TWO\r", " three\r"])
        let patch = excerpt([{ re: "TWO$" }], crlf).result!.patch

        expect(drawnHunks(patch)).toEqual([[2, 1, 2, 1]])
        expect(patchLines(patch).filter(line => line.kind != "hunk").every(line => line.text.endsWith("\r"))).toBe(true)
    })

    test("on a missing final newline, keeps Git's notice", () => {
        expect(patchLines("@@ -1 +1 @@\n-one\n+uno\n\\ No newline at end of file\n").map(line => line.kind)).toEqual(["hunk", "deletion", "addition", "notice"])
    })
})
