import type { DiffLine } from "@laneway/shared"

// Unified patches as rows, and as the lines Laneway's diff views draw.

/** One line of a patch: added, deleted, or context, with its numbers in the old and new files. */
export interface Row {
    type: "add" | "del" | "ctx"
    oldNo?: number
    newNo?: number
    text: string
}

/** A file's lines, without the empty string after a final newline. A carriage return stays with its line. */
export function splitLines(text: string) {
    let lines = text.split("\n")
    if (lines.at(-1) == "")
        lines.pop()
    return lines
}

/** A patch's added, deleted, and context rows, numbered from its hunk headers. */
export function parseRows(patch: string): Row[] {
    let rows: Row[] = []
    let oldNo = 0
    let newNo = 0
    let inHunk = false
    for (let line of splitLines(patch)) {
        let hunk = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
        if (hunk) {
            inHunk = true
            oldNo = Number(hunk[1]) - 1
            newNo = Number(hunk[2]) - 1
            continue
        }
        if (!inHunk || line.startsWith("\\"))
            continue
        let marker = line[0]
        let text = line.slice(1)
        if (marker == "+")
            rows.push({ type: "add", newNo: ++newNo, text })
        else if (marker == "-")
            rows.push({ type: "del", oldNo: ++oldNo, text })
        else if (marker == " ")
            rows.push({ type: "ctx", oldNo: ++oldNo, newNo: ++newNo, text })
        else
            inHunk = false
    }
    return rows
}

/** A patch as the lines of a diff page: each hunk's header, its rows, and Git's notices, such as a missing final newline. */
export function patchLines(patch: string): DiffLine[] {
    let lines: DiffLine[] = []
    let hunk = -1
    let oldNo = 0
    let newNo = 0
    for (let text of splitLines(patch)) {
        let header = text.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/)
        if (header) {
            hunk++
            oldNo = Number(header[1]) - 1
            newNo = Number(header[2]) - 1
            lines.push({ id: lines.length, kind: "hunk", text, hunk })
        } else if (hunk < 0)
            continue
        else if (text.startsWith("+"))
            lines.push({ id: lines.length, kind: "addition", text: text.slice(1), newLine: ++newNo, hunk })
        else if (text.startsWith("-"))
            lines.push({ id: lines.length, kind: "deletion", text: text.slice(1), oldLine: ++oldNo, hunk })
        else if (text.startsWith(" "))
            lines.push({ id: lines.length, kind: "context", text: text.slice(1), oldLine: ++oldNo, newLine: ++newNo, hunk })
        else if (text.startsWith("\\"))
            lines.push({ id: lines.length, kind: "notice", text, hunk })
    }
    return lines
}
