import type { DiffLine } from "@laneway/shared"

// Unified patches as rows, and as the lines Laneway's diff views draw.

/** One line of a patch: added, deleted, or context, with its numbers in the old and new files. */
export interface Row {
    type: "add" | "del" | "ctx"
    oldNo?: number
    newNo?: number
    text: string
}

let decoder = new TextDecoder("utf-8", { ignoreBOM: true })

/** A file's bytes as text, as every reader of a tour decodes them: UTF-8, keeping a byte order mark. */
export function decodeText(bytes: Uint8Array) {
    return decoder.decode(bytes)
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

/**
 * The new file a patch makes from the old one, or nothing when the patch doesn't fit it: every row it keeps or deletes
 * must be the old file's, each hunk must hold the rows its header counts, and nothing but rows and Git's notices may
 * follow the first hunk. A notice that a line has no final newline applies to the row before it. A patch without
 * hunks, as for a change of mode alone, leaves the file as it was.
 */
export function applyPatch(oldText: string, patch: string): string | undefined {
    let old = withEnds(oldText)
    let out: string[] = []
    let at = 0
    let lines = patch.split("\n")
    if (lines.at(-1) == "")
        lines.pop()
    let index = lines.findIndex(line => line.startsWith("@@"))
    if (index < 0)
        return oldText
    while (index < lines.length) {
        let header = lines[index]!.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/)
        if (!header)
            return undefined
        let oldStart = Number(header[1])
        let oldCount = header[2] == undefined ? 1 : Number(header[2])
        let newCount = header[4] == undefined ? 1 : Number(header[4])
        // A hunk that removes nothing comes after its start line; one that does, at it.
        let from = oldCount ? oldStart - 1 : oldStart
        if (from < at || from > old.length)
            return undefined
        out.push(...old.slice(at, from))
        at = from
        index++
        let oldSeen = 0
        let newSeen = 0
        while (index < lines.length && !lines[index]!.startsWith("@@")) {
            let line = lines[index]!
            let marker = line[0]
            let ended = lines[index + 1]?.startsWith("\\") ? "" : "\n"
            let text = line.slice(1) + ended
            if (marker == " " || marker == "-") {
                if (old[at] != text)
                    return undefined
                at++
                oldSeen++
                if (marker == " ") {
                    out.push(text)
                    newSeen++
                }
            } else if (marker == "+") {
                out.push(text)
                newSeen++
            } else if (marker != "\\") {
                return undefined
            }
            index++
        }
        if (oldSeen != oldCount || newSeen != newCount)
            return undefined
    }
    out.push(...old.slice(at))
    return out.join("")
}

/** A file's lines, each with the newline that ends it, if it has one. */
function withEnds(text: string) {
    let lines = text.split(/(?<=\n)/)
    return lines.at(-1) == "" ? lines.slice(0, -1) : lines
}

/** Every line of both versions in diff order: a patch's rows, with the lines it leaves out between them as context. */
export function wholeRows(oldLines: string[], patch: string): Row[] {
    let rows: Row[] = []
    let oldNo = 0
    let newNo = 0
    let fill = (until: number) => {
        while (oldNo < until)
            rows.push({ type: "ctx", oldNo: ++oldNo, newNo: ++newNo, text: oldLines[oldNo - 1]! })
    }
    for (let row of parseRows(patch)) {
        fill((row.oldNo ?? oldNo + 1) - 1)
        if (row.type == "add" && row.newNo! > newNo + 1)
            fill(oldNo + row.newNo! - newNo - 1)
        rows.push(row)
        oldNo = row.oldNo ?? oldNo
        newNo = row.newNo ?? newNo
    }
    fill(oldLines.length)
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
