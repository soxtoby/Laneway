import type { TestLanguage } from "./test-files"
import { lineAt, lineCode, lineCount, lineText, type ScannedSource, scanSource } from "./test-scan"

export interface BlockHeader {
    line: number
    text: string
}

// Languages with the same comment and quote conventions can share a scanner for brace-delimited blocks.
let languages: [RegExp, TestLanguage][] = [
    [/\.[cm]?[jt]sx?$/i, "javascript"],
    [/\.cs$/i, "csharp"],
    [/\.(?:c|cc|cpp|cxx|h|hpp|hxx|java|swift|scala|css|scss)$/i, "java"],
    [/\.kts?$/i, "kotlin"],
    [/\.go$/i, "go"],
    [/\.rs$/i, "rust"],
    [/\.pyi?$/i, "python"],
    [/\.rb$/i, "ruby"],
]

export function blockLanguage(path: string) {
    return languages.find(([pattern]) => pattern.test(path))?.[1]
}

/** The enclosing headers at each source line, outermost first. Lines in the same block share their stack. */
export function blockHeaders(text: string, language: TestLanguage, firstLine = 1) {
    let source = scanSource(text, language)
    let blocks = language == "python" || language == "ruby" ? indentedBlocks(source, language) : bracedBlocks(source)
    let headers = new Map<number, BlockHeader[]>()
    let open: { end: number; headers: BlockHeader[] }[] = []
    for (let line = 1; line <= lineCount(source); line++) {
        // A close and the next opener can share a line, as in "} else {".
        let end = blocks.get(line)
        while (open.length && (open.at(-1)!.end < line || end != undefined && open.at(-1)!.end == line))
            open.pop()
        let number = line + firstLine - 1
        if (end != undefined && end > line) {
            let header = { line: number, text: lineText(source, line).trimEnd() }
            open.push({ end, headers: [...open.at(-1)?.headers ?? [], header] })
        }
        if (open.length)
            headers.set(number, open.at(-1)!.headers)
    }
    return headers
}

function bracedBlocks(source: ScannedSource) {
    let blocks = new Map<number, number>()
    for (let match of source.code.matchAll(/\{/g)) {
        let close = source.partners.get(match.index)
        let opening = lineAt(source, match.index)
        // A loaded page can end inside a block.
        let end = close == undefined ? lineCount(source) : lineAt(source, close)
        if (end > opening) {
            let start = declarationLine(source, match.index, opening)
            if (start && !blocks.has(start))
                blocks.set(start, end)
        }
    }
    return blocks
}

// A brace can be alone below a signature. Walk back over paired parameter lists and conditions, including
// multiline ones, to find the first line even when the last one also holds a return type or an arrow.
function declarationLine(source: ScannedSource, brace: number, line: number) {
    let prefix = source.code.slice(source.lineStarts[line - 1], brace).trimEnd()
    while (!prefix && line > 1)
        prefix = lineCode(source, --line).trimEnd()
    if (!prefix || /[;{},(\[]$/.test(prefix) || /^\s*(?:import|export)\s*$/.test(prefix))
        return undefined

    let closing = prefix.lastIndexOf(")")
    while (closing >= 0) {
        let open = source.partners.get(source.lineStarts[line - 1]! + closing)
        if (open == undefined)
            return line
        line = lineAt(source, open)
        prefix = source.code.slice(source.lineStarts[line - 1], open)
        closing = prefix.lastIndexOf(")")
    }
    return line
}

function indentedBlocks(source: ScannedSource, language: "python" | "ruby") {
    let blocks = new Map<number, number>()
    let open: { start: number; indent: number }[] = []
    let depth = 0
    for (let line = 1; line <= lineCount(source); line++) {
        let code = lineCode(source, line)
        let trimmed = code.trim()
        if (trimmed && depth == 0) {
            let indent = code.length - code.trimStart().length
            while (open.length && open.at(-1)!.indent >= indent)
                blocks.set(open.pop()!.start, line - 1)
            let starts = language == "python"
                ? /^(?:async\s+)?(?:class|def|if|elif|else|for|while|with|try|except|finally|match|case)\b/.test(trimmed)
                : /^(?:class|module|def|if|elsif|else|unless|case|when|while|until|for|begin|rescue|ensure)\b|\bdo\b/.test(trimmed)
            if (starts)
                open.push({ start: line, indent })
        }
        for (let bracket of code.matchAll(/[()[\]{}]/g))
            depth += "([{".includes(bracket[0]) ? 1 : -1
    }
    for (let block of open)
        blocks.set(block.start, lineCount(source))
    return blocks
}
