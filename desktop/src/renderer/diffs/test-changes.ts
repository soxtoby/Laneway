import type { DiffLine, FileDiffPage } from "@laneway/shared"
import { currentLine } from "./diff-context"
import type { TestLanguage } from "./test-files"
import { findTests, type FoundTest } from "./test-outline"

/** How a test changed between a test file's versions. */
export type TestChange = "added" | "removed" | "modified" | "unchanged"

/** A test as a test file's diff lists it. */
export interface TestEntry {
    /** Which test it is, the same for every version of the diff that keeps its name. */
    key: string
    /** Its suites, then its name. */
    names: string[]
    /** The suites and name it had before it was renamed. */
    formerNames?: string[]
    change: TestChange
    /** Its lines as a diff of their own, numbered as the file's lines are; an unchanged test's lines are all context. */
    page: FileDiffPage
}

export interface TestChanges {
    /** The tests in the order the file has them. */
    entries: TestEntry[]
    /** Whether Git changed lines outside every test, which only the file's lines show. */
    changedOutside: boolean
    /** How many suites every test is in, outermost first, which their names can leave out. */
    sharedSuites: number
}

/** The file's old and new text; a version without the file is empty. */
export interface TestVersions {
    old: string
    new: string
}

type Edit = "=" | "-" | "+"

// Past this many lines, two versions of a test are compared whole rather than line by line.
let comparedLines = 20000

/**
 * The tests in a test file's versions, each with its own diff: matched by name and suites, or as renamed where a test
 * that went has much the same lines as one that came, and in the file's order. Nothing where either version's tests
 * can't be found.
 */
export function compareTests(versions: TestVersions, page: FileDiffPage, language: TestLanguage): TestChanges | undefined {
    let oldTests = findTests(versions.old, language)
    let newTests = findTests(versions.new, language)
    if (!oldTests || !newTests)
        return undefined

    let oldLines = textLines(versions.old)
    let newLines = textLines(versions.new)
    let same = page.ignoreWhitespace ? (line: string) => line.replace(/\s+/g, "") : (line: string) => line
    let body = (test: FoundTest, lines: string[]) => lines.slice(test.start - 1, test.end).map(same)
    let pairs = pairTests(oldTests, newTests, test => body(test, oldLines), test => body(test, newLines))
    let changed = new Map<string, DiffLine>(page.lines.flatMap(line => {
        let number = line.kind == "addition" ? line.newLine : line.kind == "deletion" ? line.oldLine : undefined
        return number == undefined ? [] : [[`${line.kind}:${number}`, line] as const]
    }))
    let tests = pairs.map(({ old, new: next }) => {
        let { lines, gitLines } = testLines(old, next, oldLines, newLines, same, changed)
        let edited = lines.some(line => line.kind == "addition" || line.kind == "deletion")
        let change: TestChange = !old ? "added" : !next ? "removed" : edited ? "modified" : "unchanged"
        let entry: TestEntry = {
            key: `test:${(next ?? old)!.key}`,
            names: (next ?? old)!.test.names,
            ...old && next && old.key != next.key ? { formerNames: old.test.names } : {},
            change,
            page: subPage(page, lines, gitLines),
        }
        let position = next ? next.test.start : currentLine(page.lines, old!.test.start)
        return { entry, position, order: next ? 1 : 0 }
    })
    let entries = tests.toSorted((a, b) => a.position - b.position || a.order - b.order).map(({ entry }) => entry)
    return {
        entries,
        changedOutside: changedOutside(page, oldTests, newTests, entries.some(entry => entry.change != "unchanged")),
        sharedSuites: sharedSuites([...oldTests, ...newTests]),
    }
}

/** A version's lines, without the break that ends the last; a line keeps its carriage return, as Git's do. */
function textLines(text: string) {
    let lines = text.split("\n")
    if (lines.at(-1) == "")
        lines.pop()
    return lines
}

interface KeyedTest {
    key: string
    test: FoundTest
}

interface Pair {
    old?: KeyedTest
    new?: KeyedTest
}

/**
 * Tests paired across versions: by name and suites, the nth of a name with the nth, then a test that went with one
 * that came where most of their lines are the same, most alike first.
 */
function pairTests(oldTests: FoundTest[], newTests: FoundTest[], oldBody: (test: FoundTest) => string[], newBody: (test: FoundTest) => string[]): Pair[] {
    let oldKeyed = keyed(oldTests)
    let newKeyed = keyed(newTests)
    let newKeys = new Set(newKeyed.map(test => test.key))
    let oldKeys = new Set(oldKeyed.map(test => test.key))
    let gone = oldKeyed.filter(test => !newKeys.has(test.key))
    let came = newKeyed.filter(test => !oldKeys.has(test.key))
    let renames = gone
        .flatMap(old => came.map(next => ({ old, new: next, likeness: likeness(oldBody(old.test), newBody(next.test)) })))
        .filter(candidate => candidate.likeness >= 0.6)
        .toSorted((a, b) => b.likeness - a.likeness)
    // Each test that came, by the test it was before its name changed.
    let renamed = new Map<KeyedTest, KeyedTest>()
    let formerly = new Set<KeyedTest>()
    for (let candidate of renames) {
        if (!formerly.has(candidate.old) && !renamed.has(candidate.new)) {
            renamed.set(candidate.new, candidate.old)
            formerly.add(candidate.old)
        }
    }
    let oldByKey = new Map(oldKeyed.map(test => [test.key, test]))
    return [
        ...newKeyed.map(next => ({ old: oldByKey.get(next.key) ?? renamed.get(next), new: next })),
        ...gone.filter(old => !formerly.has(old)).map(old => ({ old })),
    ]
}

// Tests sharing a name are told apart by which of them they are.
function keyed(tests: FoundTest[]): KeyedTest[] {
    let seen = new Map<string, number>()
    return tests.map(test => {
        let name = JSON.stringify(test.names)
        let count = seen.get(name) ?? 0
        seen.set(name, count + 1)
        return { key: JSON.stringify([...test.names, count]), test }
    })
}

/**
 * How alike two tests' lines are, from 0 to 1, counting only where both share a line with a word on it, so the closing
 * brackets every test has don't make tests alike.
 */
function likeness(before: string[], after: string[]) {
    let edits = editScript(before, after)
    let kept = 0
    let worded = 0
    let line = 0
    for (let edit of edits) {
        if (edit == "=") {
            kept++
            worded += /\w/.test(before[line]!) ? 1 : 0
        }
        line += edit == "+" ? 0 : 1
    }
    return worded == 0 ? 0 : 2 * kept / (before.length + after.length)
}

/**
 * A test's lines diffed on their own, with Git's own line where it has the same change, and whether they're Git's
 * lines: whether Git changed each line that changed here and left each line that didn't.
 */
function testLines(
    old: KeyedTest | undefined,
    next: KeyedTest | undefined,
    oldLines: string[],
    newLines: string[],
    same: (line: string) => string,
    changed: Map<string, DiffLine>,
): { lines: DiffLine[]; gitLines: boolean } {
    let before = old ? oldLines.slice(old.test.start - 1, old.test.end) : []
    let after = next ? newLines.slice(next.test.start - 1, next.test.end) : []
    let oldStart = old?.test.start ?? 0
    let newStart = next?.test.start ?? 0
    let lines: DiffLine[] = []
    let oldLine = oldStart
    let newLine = newStart
    let synthesized = 0
    let gitLines = true
    for (let edit of editScript(before.map(same), after.map(same))) {
        let deleted = changed.get(`deletion:${oldLine}`)
        let added = changed.get(`addition:${newLine}`)
        let line: DiffLine = edit == "="
            ? { id: --synthesized, kind: "context", text: after[newLine - newStart]!, oldLine, newLine, hunk: 0 }
            : edit == "-"
            ? deleted ?? { id: --synthesized, kind: "deletion", text: before[oldLine - oldStart]!, oldLine, hunk: 0 }
            : added ?? { id: --synthesized, kind: "addition", text: after[newLine - newStart]!, newLine, hunk: 0 }
        gitLines &&= edit == "=" ? !deleted && !added : line.id >= 0
        lines.push({ ...line, hunk: 0 })
        oldLine += edit == "+" ? 0 : 1
        newLine += edit == "-" ? 0 : 1
    }
    let header: DiffLine = { id: --synthesized, kind: "hunk", text: `@@ -${oldStart},${before.length} +${newStart},${after.length} @@`, hunk: 0 }
    return { lines: [header, ...lines], gitLines }
}

/**
 * The page for some of a diff's lines. Its lines can be chosen as the diff's can where they're Git's lines; where Git
 * drew the same lines another way, as it draws a test that moved, choosing them would choose Git's other changes.
 */
function subPage(page: FileDiffPage, lines: DiffLine[], gitLines: boolean): FileDiffPage {
    return { ...page, lines, nextOffset: undefined, summary: [], selectable: page.selectable && gitLines }
}

/**
 * Whether Git changed lines outside every test. Blank lines count only where no test changed, so the blank lines that
 * part tests that came or went don't.
 */
function changedOutside(page: FileDiffPage, oldTests: FoundTest[], newTests: FoundTest[], testsChanged: boolean) {
    let inside = (tests: FoundTest[], line?: number) => line != undefined && tests.some(test => line >= test.start && line <= test.end)
    let outside = page.lines.filter(line =>
        line.kind == "addition" ? !inside(newTests, line.newLine) : line.kind == "deletion" && !inside(oldTests, line.oldLine)
    )
    return outside.some(line => line.text.trim() != "" || !testsChanged)
}

function sharedSuites(tests: FoundTest[]) {
    let first = tests[0]?.names.slice(0, -1) ?? []
    let shared = 0
    while (shared < first.length && tests.every(test => test.names.length - 1 > shared && test.names[shared] == first[shared]))
        shared++
    return shared
}

/** The fewest lines to delete and add to make `before` into `after`, as Git's diff finds them by default. */
export function editScript(before: string[], after: string[]): Edit[] {
    let prefix = 0
    while (prefix < before.length && prefix < after.length && before[prefix] == after[prefix])
        prefix++
    let suffix = 0
    while (
        suffix < before.length - prefix && suffix < after.length - prefix && before[before.length - 1 - suffix] == after[after.length - 1 - suffix]
    ) {
        suffix++
    }
    let middle = shortestEdit(before.slice(prefix, before.length - suffix), after.slice(prefix, after.length - suffix))
    return [...Array<Edit>(prefix).fill("="), ...middle, ...Array<Edit>(suffix).fill("=")]
}

// Myers' algorithm, keeping each round's furthest reaches to trace the edit back.
function shortestEdit(before: string[], after: string[]): Edit[] {
    let total = before.length + after.length
    if (total > comparedLines)
        return [...Array<Edit>(before.length).fill("-"), ...Array<Edit>(after.length).fill("+")]
    let offset = total + 1
    let reach = new Int32Array(2 * total + 3)
    let rounds: Int32Array[] = []
    let done = total == 0
    let round = 0
    while (!done) {
        rounds.push(reach.slice(offset - round - 1, offset + round + 2))
        for (let diagonal = -round; diagonal <= round && !done; diagonal += 2) {
            let down = diagonal == -round || diagonal != round && reach[offset + diagonal - 1]! < reach[offset + diagonal + 1]!
            let x = down ? reach[offset + diagonal + 1]! : reach[offset + diagonal - 1]! + 1
            let y = x - diagonal
            while (x < before.length && y < after.length && before[x] == after[y]) {
                x++
                y++
            }
            reach[offset + diagonal] = x
            done = x >= before.length && y >= after.length
        }
        round++
    }
    return traceBack(rounds, before.length, after.length)
}

function traceBack(rounds: Int32Array[], beforeLength: number, afterLength: number): Edit[] {
    let edits: Edit[] = []
    let x = beforeLength
    let y = afterLength
    for (let round = rounds.length - 1; round >= 0; round--) {
        let reach = rounds[round]!
        let at = (diagonal: number) => reach[diagonal + round + 1]!
        let diagonal = x - y
        let down = diagonal == -round || diagonal != round && at(diagonal - 1) < at(diagonal + 1)
        let previousDiagonal = down ? diagonal + 1 : diagonal - 1
        let previousX = at(previousDiagonal)
        let previousY = previousX - previousDiagonal
        while (x > previousX && y > previousY) {
            edits.push("=")
            x--
            y--
        }
        if (round > 0)
            edits.push(x == previousX ? "+" : "-")
        x = previousX
        y = previousY
    }
    return edits.toReversed()
}
