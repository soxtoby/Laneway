import { type DiffLine, type FileDiffPage, indexPatchLines } from "@laneway/shared"
import { type FileDiffLoadedChangedFiles, processFile } from "@pierre/diffs"

export interface DiffContext extends FileDiffLoadedChangedFiles {
    /** Lines in the original patch, including those hidden by Ignore whitespace. */
    patch?: DiffLine[]
}

export type NoteAction = (target: { path: string; side: "old" | "new"; line: number; code: string }) => void

/** Source rows come from Git. Only Test Diffs need to match synthesized rows back to the file's patch. */
export function lineNotes(page: FileDiffPage, add?: NoteAction, testPatch?: DiffLine[]) {
    if (!add)
        return
    let lookup = testPatch && indexPatchLines(testPatch)
    return (row: DiffLine) => {
        let source = lookup ? lookup(row.oldLine, row.newLine) : row
        if (!source || (page.entireFile || page.ignoreWhitespace) && !source.inPatch)
            return
        let line = row.newLine ?? row.oldLine
        if (line != undefined)
            return () => add({ path: page.file.path, side: row.newLine == undefined ? "old" : "new", line, code: row.text })
    }
}

// Rebuild only the loaded patch, retaining Git's line numbers and hunk boundaries.
// In particular, a page may stop in the middle of a hunk.
export function pierrePatch(page: FileDiffPage) {
    let groups = new Map<number, DiffLine[]>()
    for (let line of page.lines) {
        let group = groups.get(line.hunk) ?? []
        group.push(line)
        groups.set(line.hunk, group)
    }

    let hunks = [...groups.values()].map(hunkPatch).join("")
    // A page without changed lines, such as a pure rename or a mode change, has nothing to draw, and Pierre rejects
    // a patch without hunks.
    if (!hunks)
        return undefined

    let diff = processFile(`--- a/file\n+++ b/file\n${hunks}`, { throwOnError: true })
    if (diff) {
        diff.name = page.file.path
        diff.prevName = page.file.oldPath
    }

    return diff
}

function hunkPatch(lines: DiffLine[]) {
    let content = lines.filter(line => ["addition", "deletion", "context"].includes(line.kind))
    if (!content.length)
        return ""

    let old = content.filter(line => line.kind != "addition")
    let next = content.filter(line => line.kind != "deletion")
    let header = lines.find(line => line.kind == "hunk")?.text.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)/)
    let patch = `@@ -${old[0]?.oldLine ?? header?.[1] ?? next[0]?.newLine ?? 0},${old.length} +${next[0]?.newLine ?? header?.[2] ?? 0},${next.length} @@${
        header?.[3] ?? ""
    }\n`

    patch += lines.filter(line => line.kind != "hunk").map(line =>
        line.kind == "notice"
            ? line.text.startsWith("\\ No newline") ? `${line.text}\n` : ""
            : `${line.kind == "addition" ? "+" : line.kind == "deletion" ? "-" : " "}${line.text}\n`
    ).join("")

    return patch
}
