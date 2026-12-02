import type { DiffLayout, DiffLine, FileDiffPage } from "@laneway/shared"
import { type FileDiffLoadedChangedFiles, type FileDiffMetadata, type HunkExpansionRegion, hydratePartialDiff } from "@pierre/diffs"
import { pierrePatch } from "./diff-patch"

/**
 * The line of a file as it is now that stands where a line of its old side stood: the same line where it wasn't
 * changed. A deleted line stands at the added line a split diff draws beside it, which is as far into the lines that
 * replaced its block as it is into the block, or at the last of them where fewer were added, and at the line that
 * followed where none was. A line outside the page's hunks, shown from the whole file, has moved by as much as the
 * changes above it added or took away.
 */
export function currentLine(lines: DiffLine[], oldLine: number) {
    let above = { old: 0, new: 0 }
    // A notice, such as a missing final newline's, can part a block's deleted lines from the added ones.
    let numbered = lines.filter(line => line.kind != "notice")
    for (let [index, line] of numbered.entries()) {
        if (line.oldLine == oldLine) {
            if (line.newLine != undefined)
                return line.newLine
            let inBlock = (at: number, kind: DiffLine["kind"]) => numbered[at]?.hunk == line.hunk && numbered[at]?.kind == kind
            let depth = 0
            while (inBlock(index - depth - 1, "deletion"))
                depth++
            let after = index + 1
            while (inBlock(after, "deletion"))
                after++
            let added = 0
            while (inBlock(after + added, "addition"))
                added++
            let beside = added
                ? numbered[after + Math.min(depth, added - 1)]
                : numbered.slice(after).find(candidate => candidate.hunk == line.hunk && candidate.newLine != undefined)
            return beside?.newLine ?? above.new + 1
        }
        if (line.oldLine != undefined && line.oldLine > oldLine)
            break
        above = { old: line.oldLine ?? above.old, new: line.newLine ?? above.new }
    }
    return Math.max(oldLine + above.new - above.old, 1)
}

export function contextDiff(page: FileDiffPage, files?: FileDiffLoadedChangedFiles) {
    let diff = pierrePatch(page)
    if (files && diff?.isPartial) {
        diff = hydratePartialDiff("clone", diff, files)
        // A paginated patch has not modeled later changes yet; those lines must not appear as unchanged context.
        if (page.nextOffset != undefined) {
            let last = diff.hunks.at(-1)!
            diff.deletionLines = diff.deletionLines.slice(0, Math.max(last.deletionStart - 1, 0) + last.deletionCount)
            diff.additionLines = diff.additionLines.slice(0, Math.max(last.additionStart - 1, 0) + last.additionCount)
        }
    }

    return diff
}

export function visibleDiffLines(diff: FileDiffMetadata, layout: DiffLayout, expanded: Map<number, HunkExpansionRegion>) {
    let total = 0
    for (let [position, hunk] of diff.hunks.entries()) {
        let region = expanded.get(position)
        total += layout == "split" ? hunk.splitLineCount : hunk.unifiedLineCount
        if (!diff.isPartial)
            total += Math.min(hunk.collapsedBefore, (region?.fromStart ?? 0) + (region?.fromEnd ?? 0))
    }
    let last = diff.hunks.at(-1)
    if (!diff.isPartial && last) {
        let remaining = Math.max(0, diff.additionLines.length - Math.max(last.additionStart - 1, 0) - last.additionCount)
        total += Math.min(remaining, expanded.get(diff.hunks.length)?.fromStart ?? 0)
    }

    return total
}

/**
 * A line's row among the rows a diff draws, from its row in the whole file (one half of Pierre's `data-line-index`),
 * which also counts the unchanged lines folded away before each hunk.
 */
export function drawnRow(diff: FileDiffMetadata, layout: DiffLayout, expanded: Map<number, HunkExpansionRegion>, index: number) {
    let folded = 0
    for (let [position, hunk] of diff.hunks.entries()) {
        let start = layout == "split" ? hunk.splitLineStart : hunk.unifiedLineStart
        let region = diff.isPartial ? undefined : expanded.get(position)
        // A gap's lines shown from either end are drawn; those between them are folded.
        let folds = start - hunk.collapsedBefore + (region?.fromStart ?? 0)
        if (folds >= index)
            break
        folded += Math.max(0, Math.min(index, start - (region?.fromEnd ?? 0)) - folds)
    }

    return index - folded
}

/** A file line's row, including folded context, and the gap to open if that line is hidden. */
export function diffLinePosition(diff: FileDiffMetadata, layout: DiffLayout, line: number, side: "additions" | "deletions") {
    let old = side == "deletions"
    let lastLine = 1
    let lastIndex = 0
    let result: { index: number; gap?: { position: number; offset: number; count: number } } | undefined
    for (let [position, hunk] of diff.hunks.entries()) {
        let start = old ? hunk.deletionStart : hunk.additionStart
        let count = old ? hunk.deletionCount : hunk.additionCount
        let number = count == 0 ? start + 1 : Math.max(start, 1)
        let index = layout == "split" ? hunk.splitLineStart : hunk.unifiedLineStart
        if (!result && !diff.isPartial && line < number && line >= number - hunk.collapsedBefore)
            result = { index: index - number + line, gap: { position, offset: line - number + hunk.collapsedBefore, count: hunk.collapsedBefore } }
        if (line >= number && line < number + count) {
            for (let content of hunk.hunkContent) {
                let length = content.type == "context" ? content.lines : old ? content.deletions : content.additions
                if (!result && line < number + length) {
                    let offset = layout == "unified" && !old && content.type == "change" ? content.deletions : 0
                    result = { index: index + offset + line - number }
                }
                number += length
                index += content.type == "context"
                    ? content.lines
                    : layout == "split"
                    ? Math.max(content.deletions, content.additions)
                    : content.deletions + content.additions
            }
        }
        lastLine = (count == 0 ? start : Math.max(start - 1, 0) + count) + 1
        lastIndex = layout == "split" ? hunk.splitLineStart + hunk.splitLineCount : hunk.unifiedLineStart + hunk.unifiedLineCount
    }
    let total = old ? diff.deletionLines.length : diff.additionLines.length
    if (!result && !diff.isPartial && line >= lastLine && line <= total)
        result = { index: lastIndex + line - lastLine, gap: { position: diff.hunks.length, offset: line - lastLine, count: total - lastLine + 1 } }
    return result
}
