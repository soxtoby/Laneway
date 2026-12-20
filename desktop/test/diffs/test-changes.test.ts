import type { DiffLine, FileDiffPage } from "@laneway/shared"
import { expect, test } from "bun:test"
import { compareTests, editScript, type TestEntry } from "../../src/renderer/diffs/test-changes"

test("compareTests lists added, removed, modified, and unchanged tests in the file's order", () => {
    let old = file([
        'test("keeps", () => {',
        "    expect(1).toBe(1)",
        "})",
        "",
        'test("goes", () => {',
        "    expect(2).toBe(2)",
        "})",
        "",
        'test("changes", () => {',
        "    expect(3).toBe(3)",
        "})",
    ])
    let next = file([
        'test("keeps", () => {',
        "    expect(1).toBe(1)",
        "})",
        "",
        'test("changes", () => {',
        "    expect(3).toBe(4)",
        "})",
        "",
        'test("comes", () => {',
        "    expect(5).toBe(5)",
        "})",
    ])

    let result = compareTests({ old, new: next }, gitPage(old, next), "javascript")!

    expect(result.entries.map(entry => `${entry.change} ${entry.names.join(" > ")}`)).toEqual([
        "unchanged keeps",
        "removed goes",
        "modified changes",
        "added comes",
    ])
})

test("compareTests draws a modified test whole, its changes as Git's own lines so they can be chosen", () => {
    let old = file(['test("totals", () => {', "    let cart = fill()", "    expect(cart.total).toBe(3)", "})"])
    let next = file(['test("totals", () => {', "    let cart = fill()", "    expect(cart.total).toBe(4)", "})"])
    let page = gitPage(old, next)

    let [result] = compareTests({ old, new: next }, page, "javascript")!.entries

    expect(lineSummary(result!)).toEqual(["context 1/1", "context 2/2", "deletion 3/-", "addition -/3", "context 4/4"])
    expect(result!.page.selectable).toBe(true)
    let changed = result!.page.lines.filter(line => line.kind == "deletion" || line.kind == "addition")
    expect(changed.map(line => line.id)).toEqual(page.lines.filter(line => line.kind == "deletion" || line.kind == "addition").map(line => line.id))
})

test("compareTests draws a test whole from a page of separate hunks, keeping each change's Git line", () => {
    let lets = Array.from({ length: 12 }, (_, index) => `    let v${index} = ${index}`)
    let old = file(['test("long", () => {', "    let first = 1", ...lets, "    expect(first).toBe(1)", "})"])
    let next = file(['test("long", () => {', "    let first = 2", ...lets, "    expect(first).toBe(2)", "})"])
    let page = compactPage(gitPage(old, next))

    let [result] = compareTests({ old, new: next }, page, "javascript")!.entries

    expect(page.lines.filter(line => line.kind == "hunk").length).toBe(2)
    expect(lineSummary(result!)).toContain("context 9/9")
    expect(result!.page.selectable).toBe(true)
    let changed = (lines: DiffLine[]) => lines.filter(line => line.kind == "deletion" || line.kind == "addition").map(line => `${line.id} ${line.text}`)
    expect(changed(result!.page.lines)).toEqual(changed(page.lines))
})

test("compareTests pairs a renamed test with its former name, and a test that moved can't have its lines chosen", () => {
    let old = file([
        'test("first", () => {',
        "    expect(one()).toBe(1)",
        "    expect(two()).toBe(2)",
        "})",
        "",
        'test("old name", () => {',
        "    expect(three()).toBe(3)",
        "    expect(four()).toBe(4)",
        "})",
    ])
    let next = file([
        'test("new name", () => {',
        "    expect(three()).toBe(3)",
        "    expect(four()).toBe(4)",
        "})",
        "",
        'test("first", () => {',
        "    expect(one()).toBe(1)",
        "    expect(two()).toBe(5)",
        "})",
    ])

    let result = compareTests({ old, new: next }, gitPage(old, next), "javascript")!.entries

    expect(result.map(entry => [entry.change, entry.names, entry.formerNames])).toEqual([["modified", ["new name"], ["old name"]], [
        "modified",
        ["first"],
        undefined,
    ]])
    expect(lineSummary(result[1]!)).toEqual(["context 1/6", "context 2/7", "deletion 3/-", "addition -/8", "context 4/9"])
    expect(result[1]!.page.selectable).toBe(false)
})

test("compareTests notes lines changed outside the tests without listing them", () => {
    let old = file(['import { a } from "a"', "", 'test("keeps", () => {', "    expect(a).toBe(1)", "})"])
    let next = file(['import { a, b } from "a"', "", 'test("keeps", () => {', "    expect(a).toBe(1)", "})"])

    let result = compareTests({ old, new: next }, gitPage(old, next), "javascript")!

    expect(result.entries.map(entry => `${entry.change} ${entry.names.join(" > ")}`)).toEqual(["unchanged keeps"])
    expect(result.changedOutside).toBe(true)
})

test("compareTests doesn't count the blank line parting a test that came as changed outside the tests", () => {
    let old = file(['test("keeps", () => {', "    expect(1).toBe(1)", "})"])
    let next = file(['test("keeps", () => {', "    expect(1).toBe(1)", "})", "", 'test("comes", () => {', "    expect(2).toBe(2)", "})"])

    let result = compareTests({ old, new: next }, gitPage(old, next), "javascript")!

    expect(result.changedOutside).toBe(false)
})

test("compareTests ignoring whitespace keeps a test that was only indented again unchanged", () => {
    let old = file(['test("totals", () => {', "  expect(total()).toBe(3)", "})"])
    let next = file(['test("totals", () => {', "    expect(total()).toBe(3)", "})"])

    let result = compareTests({ old, new: next }, { ...gitPage(old, next), ignoreWhitespace: true, lines: [] }, "javascript")!.entries

    expect(result.map(entry => entry.change)).toEqual(["unchanged"])
})

test("editScript keeps the longest run of shared lines", () => {
    expect(editScript(["a", "b", "c", "d"], ["a", "c", "x", "d"])).toEqual(["=", "-", "=", "+", "="])
})

function file(lines: string[]) {
    return `${lines.join("\n")}\n`
}

// Git's diff of two versions as one hunk of the whole file, its lines numbered as Git numbers them.
function gitPage(old: string, next: string): FileDiffPage {
    let before = old.split("\n").slice(0, -1)
    let after = next.split("\n").slice(0, -1)
    let lines: DiffLine[] = [{ id: 0, kind: "hunk", text: `@@ -1,${before.length} +1,${after.length} @@`, hunk: 0 }]
    let oldLine = 1
    let newLine = 1
    for (let edit of editScript(before, after)) {
        let id = lines.length
        if (edit == "=")
            lines.push({ id, kind: "context", text: after[newLine - 1]!, oldLine: oldLine++, newLine: newLine++, hunk: 0 })
        else if (edit == "-")
            lines.push({ id, kind: "deletion", text: before[oldLine - 1]!, oldLine: oldLine++, hunk: 0 })
        else
            lines.push({ id, kind: "addition", text: after[newLine - 1]!, newLine: newLine++, hunk: 0 })
    }
    return {
        source: { kind: "working", worktreePath: "D:\\Source\\shop" },
        file: { path: "cart.test.ts", status: "modified", staged: false, unstaged: true, untracked: false, ignored: false, conflicted: false },
        view: "combined",
        version: "one",
        lines,
        summary: [],
        selectable: true,
    }
}

// A whole-file page cut to Git's default hunks: each change with three lines around it, numbered again from the top.
function compactPage(page: FileDiffPage): FileDiffPage {
    let body = page.lines.filter(line => line.kind != "hunk")
    let changes = body.flatMap((line, index) => line.kind == "context" ? [] : [index])
    let kept = body.filter((_, index) => changes.some(change => Math.abs(change - index) <= 3))
    let hunks: DiffLine[][] = []
    for (let line of kept) {
        let last = hunks.at(-1)?.at(-1)
        if (last && body.indexOf(line) == body.indexOf(last) + 1)
            hunks.at(-1)!.push(line)
        else
            hunks.push([line])
    }

    let lines = hunks.flatMap((hunk, index) => {
        let oldLines = hunk.filter(line => line.kind != "addition")
        let newLines = hunk.filter(line => line.kind != "deletion")
        let header = `@@ -${oldLines[0]!.oldLine},${oldLines.length} +${newLines[0]!.newLine},${newLines.length} @@`
        return [{ id: 0, kind: "hunk" as const, text: header, hunk: index }, ...hunk.map(line => ({ ...line, hunk: index }))]
    })
    return { ...page, lines: lines.map((line, id) => ({ ...line, id })) }
}

function lineSummary(entry: TestEntry) {
    return entry.page.lines.filter(line => line.kind != "hunk").map(line => `${line.kind} ${line.oldLine ?? "-"}/${line.newLine ?? "-"}`)
}
