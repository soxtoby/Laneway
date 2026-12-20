import type { DiffLine } from "@laneway/shared"
import { hydratePartialDiff, processFile } from "@pierre/diffs"
import { expect, test } from "bun:test"
import { currentLine, diffLinePosition } from "../../src/renderer/diffs/diff-context"

test("diffLinePosition around a pure insertion or deletion, maps unchanged lines on an empty hunk side", () => {
    let inserted = hydratePartialDiff("clone", processFile("--- a/file\n+++ b/file\n@@ -3,0 +4,1 @@\n+inserted\n")!, {
        oldFile: { name: "file", contents: "a\nb\nc\nd\ne\n" },
        newFile: { name: "file", contents: "a\nb\nc\ninserted\nd\ne\n" },
    })
    let deleted = hydratePartialDiff("clone", processFile("--- a/file\n+++ b/file\n@@ -3,1 +2,0 @@\n-c\n")!, {
        oldFile: { name: "file", contents: "a\nb\nc\nd\ne\n" },
        newFile: { name: "file", contents: "a\nb\nd\ne\n" },
    })

    for (let layout of ["unified", "split"] as const) {
        expect(diffLinePosition(inserted, layout, 3, "deletions")?.index).toBe(2)
        expect(diffLinePosition(inserted, layout, 4, "deletions")?.index).toBe(4)
        expect(diffLinePosition(deleted, layout, 2, "additions")?.index).toBe(1)
        expect(diffLinePosition(deleted, layout, 3, "additions")?.index).toBe(3)
    }
})

test("an old side's line opens at the line of the file that stands there now", () => {
    // Old lines 4 to 9 with 5 replaced by two lines and 8 deleted, then old lines 20 to 22 with 21 deleted at the hunk's end.
    let lines: DiffLine[] = [
        { id: 0, kind: "hunk", text: "@@ -4,6 +4,6 @@", hunk: 0 },
        { id: 1, kind: "context", text: "four", oldLine: 4, newLine: 4, hunk: 0 },
        { id: 2, kind: "deletion", text: "five", oldLine: 5, hunk: 0 },
        { id: 3, kind: "addition", text: "FIVE", newLine: 5, hunk: 0 },
        { id: 4, kind: "addition", text: "and a half", newLine: 6, hunk: 0 },
        { id: 5, kind: "context", text: "six", oldLine: 6, newLine: 7, hunk: 0 },
        { id: 6, kind: "context", text: "seven", oldLine: 7, newLine: 8, hunk: 0 },
        { id: 7, kind: "deletion", text: "eight", oldLine: 8, hunk: 0 },
        { id: 8, kind: "context", text: "nine", oldLine: 9, newLine: 9, hunk: 0 },
        { id: 9, kind: "hunk", text: "@@ -20,2 +20,1 @@", hunk: 1 },
        { id: 10, kind: "context", text: "twenty", oldLine: 20, newLine: 20, hunk: 1 },
        { id: 11, kind: "deletion", text: "twenty-one", oldLine: 21, hunk: 1 },
    ]

    // Unchanged lines keep their place; a deleted one opens at what replaced or followed it.
    expect([4, 6, 7, 9].map(line => currentLine(lines, line))).toEqual([4, 7, 8, 9])
    expect([5, 8, 21].map(line => currentLine(lines, line))).toEqual([5, 9, 21])
    // Lines outside the hunks, shown from the whole file, move by what the changes above them added and took away.
    expect([2, 15, 30].map(line => currentLine(lines, line))).toEqual([2, 15, 29])
})

test("a deleted line of a replaced block opens at the added line a split diff draws beside it", () => {
    // Old lines 2 to 4 replaced by one line, 6 by three, and 8 and 9 by two, the last past a missing final newline's notice.
    let lines: DiffLine[] = [
        { id: 0, kind: "hunk", text: "@@ -1,9 +1,9 @@", hunk: 0 },
        { id: 1, kind: "context", text: "a", oldLine: 1, newLine: 1, hunk: 0 },
        { id: 2, kind: "deletion", text: "b1", oldLine: 2, hunk: 0 },
        { id: 3, kind: "deletion", text: "b2", oldLine: 3, hunk: 0 },
        { id: 4, kind: "deletion", text: "b3", oldLine: 4, hunk: 0 },
        { id: 5, kind: "addition", text: "B", newLine: 2, hunk: 0 },
        { id: 6, kind: "context", text: "c", oldLine: 5, newLine: 3, hunk: 0 },
        { id: 7, kind: "deletion", text: "d", oldLine: 6, hunk: 0 },
        { id: 8, kind: "addition", text: "D1", newLine: 4, hunk: 0 },
        { id: 9, kind: "addition", text: "D2", newLine: 5, hunk: 0 },
        { id: 10, kind: "addition", text: "D3", newLine: 6, hunk: 0 },
        { id: 11, kind: "context", text: "e", oldLine: 7, newLine: 7, hunk: 0 },
        { id: 12, kind: "deletion", text: "f1", oldLine: 8, hunk: 0 },
        { id: 13, kind: "deletion", text: "f2", oldLine: 9, hunk: 0 },
        { id: 14, kind: "notice", text: "\\ No newline at end of file", hunk: 0 },
        { id: 15, kind: "addition", text: "F1", newLine: 8, hunk: 0 },
        { id: 16, kind: "addition", text: "F2", newLine: 9, hunk: 0 },
    ]

    // Where fewer lines were added than deleted, the rest of the deleted ones open at the last added.
    expect([2, 3, 4].map(line => currentLine(lines, line))).toEqual([2, 2, 2])
    expect([6, 8, 9].map(line => currentLine(lines, line))).toEqual([4, 8, 9])
})
