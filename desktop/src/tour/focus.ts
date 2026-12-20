import type { FocusEntry, TourExcerpt } from "./format"
import type { Row } from "./patch"

// A focused diff: only the lines that matter, as a patch of its own, with what it hides between them. Every row it
// keeps is checked against the old and new files, so an excerpt can't drift from the commits it comes from.

/** One version of a file in a pull request, or an unchanged file, as its whole diff's rows. */
export interface FocusFile {
    path: string
    status: "added" | "modified" | "deleted" | "unchanged"
    oldLines: string[]
    newLines: string[]
    /** Every line of both versions, in diff order. */
    rows: Row[]
}

type Report = (message: string) => void

/** The new file's lines a focus spec chooses; gaps of up to two lines between them are chosen too. */
export function focusLines(file: FocusFile, spec: FocusEntry[], report: Report) {
    let lines = file.newLines
    let selected = new Set<number>()
    let from = 0
    // An anchor is the first line containing it after the last one found, or failing that, the first in the file.
    let find = (text: string) => {
        let index = lines.findIndex((line, at) => at >= from && line.includes(text))
        if (index < 0)
            index = lines.findIndex(line => line.includes(text))
        if (index < 0) {
            report(`anchor not found: ${text}`)
            return -1
        }
        from = index + 1
        return index
    }
    for (let entry of spec) {
        if (entry == "all")
            lines.forEach((_, index) => selected.add(index + 1))
        else if (entry == "changes") {
            if (file.status == "unchanged")
                report(`"changes" on an unchanged file`)
            let next = lines.length
            for (let index = file.rows.length - 1; index >= 0; index--) {
                let row = file.rows[index]!
                next = row.newNo ?? next
                if (row.type == "add")
                    selected.add(row.newNo!)
                // A deletion shows with the line that follows it; one at the end, with the last line.
                if (row.type == "del")
                    selected.add(next)
            }
        } else if (typeof entry == "string") {
            let index = find(entry)
            if (index >= 0)
                selected.add(index + 1)
        } else if ("re" in entry) {
            let pattern = new RegExp(entry.re)
            lines.forEach((line, index) => {
                // A line ending in a carriage return matches as the line it is, so `$` anchors as it would elsewhere.
                if (pattern.test(line.endsWith("\r") ? line.slice(0, -1) : line))
                    selected.add(index + 1)
            })
        } else {
            let index = find(entry.a)
            for (let at = index; index >= 0 && at < Math.min(index + entry.n, lines.length); at++)
                selected.add(at + 1)
            if (index >= 0)
                from = index + entry.n
        }
    }
    // Hiding one or two lines costs more attention than showing them.
    let sorted = [...selected].sort((a, b) => a - b)
    for (let index = 1; index < sorted.length; index++) {
        for (let line = sorted[index - 1]! + 1; line < sorted[index]! && sorted[index]! - sorted[index - 1]! <= 3; line++)
            selected.add(line)
    }
    return selected
}

/** The chosen lines as a patch, with a deletion kept beside the line after it, and what each gap between hunks hides. */
export function focusExcerpt(file: FocusFile, selected: Set<number>, report: Report): TourExcerpt | undefined {
    let rows = file.rows
    let keep: boolean[] = []
    let next = file.newLines.length
    for (let index = rows.length - 1; index >= 0; index--) {
        next = rows[index]!.newNo ?? next
        keep[index] = selected.has(next)
    }
    let runs: { start: number; end: number }[] = []
    rows.forEach((_, index) => {
        if (!keep[index])
            return
        let last = runs.at(-1)
        if (last && last.end == index - 1)
            last.end = index
        else
            runs.push({ start: index, end: index })
    })
    if (!runs.length)
        return undefined
    let lastOld = (index: number) => rows.slice(0, index + 1).findLast(row => row.oldNo)?.oldNo ?? 0
    let lastNew = (index: number) => rows.slice(0, index + 1).findLast(row => row.newNo)?.newNo ?? 0
    let hides = (from: number, to: number) => {
        let slice = rows.slice(from, to)
        return { hidden: slice.filter(row => row.type != "del").length, changed: slice.filter(row => row.type != "ctx").length }
    }
    let marker = { add: "+", del: "-", ctx: " " }
    let hunks: string[] = []
    let gaps: TourExcerpt["gaps"] = []
    runs.forEach((run, index) => {
        let slice = rows.slice(run.start, run.end + 1)
        let oldCount = slice.filter(row => row.type != "add").length
        let newCount = slice.filter(row => row.type != "del").length
        let oldStart = oldCount ? slice.find(row => row.oldNo)!.oldNo! : lastOld(run.start - 1)
        let newStart = newCount ? slice.find(row => row.newNo)!.newNo! : lastNew(run.start - 1)
        for (let row of slice) {
            if (row.oldNo && file.oldLines[row.oldNo - 1] != row.text)
                report(`focused hunk disagrees with the old file at ${row.oldNo}`)
            if (row.newNo && file.newLines[row.newNo - 1] != row.text)
                report(`focused hunk disagrees with the new file at ${row.newNo}`)
        }
        hunks.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@\n${slice.map(row => marker[row.type] + row.text).join("\n")}`)
        let gap = hides(run.end + 1, runs[index + 1]?.start ?? rows.length)
        let last = slice.at(-1)!
        if (gap.hidden || gap.changed)
            gaps.push({ side: last.newNo ? "additions" : "deletions", lineNumber: last.newNo ?? last.oldNo!, ...gap })
    })
    let oldName = file.status == "added" ? "/dev/null" : `a/${file.path}`
    let newName = file.status == "deleted" ? "/dev/null" : `b/${file.path}`
    return {
        patch: `diff --git a/${file.path} b/${file.path}\n--- ${oldName}\n+++ ${newName}\n${hunks.join("\n")}\n`,
        lead: hides(0, runs[0]!.start),
        gaps,
        lines: rows.filter((row, index) => keep[index] && row.newNo).map(row => row.newNo!),
        deleted: rows.filter((row, index) => keep[index] && row.type == "del").map(row => row.oldNo!),
    }
}
