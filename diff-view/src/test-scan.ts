import type { TestLanguage } from "./test-files"

// Reads a source file far enough to find its tests: its code apart from its comments and literals, its brackets'
// partners, and its lines.

/** A file's text as its code: what its comments and literals hold is blanked, so their words and brackets don't count. */
export interface ScannedSource {
    text: string
    /**
     * The text with each comment blanked, and each literal blanked but for its first character, so a literal still
     * shows where it starts; lines break where they did.
     */
    code: string
    /** What each string literal holds, by the offset where it starts. */
    literals: Map<number, string>
    /** Each bracket's partner in the code, by offset, both ways. */
    partners: Map<number, number>
    /** Whether every bracket in the code has a partner. */
    balanced: boolean
    /** The offset where each line starts, the first line's at index 0. */
    lineStarts: number[]
}

/** A comment or literal matched where it starts; a literal's first group holds what it says. */
interface Token {
    pattern: RegExp
    kind: "comment" | "literal"
}

let cComments: Token[] = [{ pattern: /\/\/[^\n]*/y, kind: "comment" }, { pattern: /\/\*[\s\S]*?(?:\*\/|$)/y, kind: "comment" }]
let hashComments: Token[] = [{ pattern: /#[^\n]*/y, kind: "comment" }]

function quoted(quote: string, multiline = false): Token {
    let other = multiline ? `[^${quote}\\\\]` : `[^${quote}\\\\\\n]`
    return { pattern: new RegExp(`${quote}((?:${other}|\\\\[\\s\\S])*)${quote}?`, "y"), kind: "literal" }
}

interface Syntax {
    /** The characters a comment or literal can start with, so the scan skips the rest of the code quickly. */
    starts: RegExp
    tokens: Token[]
}

// Each language's comments and literals, ahead of the shorter ones they start like.
let syntaxes: Record<Exclude<TestLanguage, "javascript">, Syntax> = {
    python: {
        starts: /[#'"]/g,
        tokens: [
            ...hashComments,
            { pattern: /"""([\s\S]*?)(?:"""|$)/y, kind: "literal" },
            { pattern: /'''([\s\S]*?)(?:'''|$)/y, kind: "literal" },
            quoted("'"),
            quoted('"'),
        ],
    },
    go: { starts: /[/"'`]/g, tokens: [...cComments, quoted('"'), quoted("'"), { pattern: /`([^`]*)`?/y, kind: "literal" }] },
    rust: {
        starts: /[/"'rb]/g,
        tokens: [
            ...cComments,
            { pattern: /(?<![\w])b?r(#*)"([\s\S]*?)(?:"\1|$)/y, kind: "literal" },
            quoted('"', true),
            // A quote starts a character only where one character or escape follows; otherwise it starts a lifetime.
            { pattern: /'((?:\\(?:x[0-9a-fA-F]{2}|u\{[0-9a-fA-F]{1,6}\}|.)|[^'\\\n]))'/y, kind: "literal" },
        ],
    },
    java: { starts: /[/"']/g, tokens: [...cComments, { pattern: /"""([\s\S]*?)(?:"""|$)/y, kind: "literal" }, quoted('"'), quoted("'")] },
    kotlin: { starts: /[/"']/g, tokens: [...cComments, { pattern: /"""([\s\S]*?)(?:"""|$)/y, kind: "literal" }, quoted('"'), quoted("'")] },
    csharp: {
        starts: /[/"'$@]/g,
        tokens: [...cComments, { pattern: /\$*"""([\s\S]*?)(?:"""|$)/y, kind: "literal" }, { pattern: /(?:\$@|@\$|@)"((?:[^"]|"")*)"?/y, kind: "literal" }, {
            pattern: /\$?"((?:[^"\\\n]|\\.)*)"?/y,
            kind: "literal",
        }, quoted("'")],
    },
    ruby: {
        starts: /[#'"=]/g,
        tokens: [{ pattern: /^=begin\b[\s\S]*?(?:^=end\b[^\n]*|$)/my, kind: "comment" }, ...hashComments, quoted("'", true), quoted('"', true)],
    },
}

/** Reads `text` as code in `language`. */
export function scanSource(text: string, language: TestLanguage): ScannedSource {
    let { code, literals } = language == "javascript"
        ? blankJavaScript(text)
        : blankTokens(language == "ruby" ? blankHeredocs(text) : text, syntaxes[language])
    let { partners, balanced } = pairBrackets(code)
    let lineStarts = [0, ...[...text.matchAll(/\n/g)].map(match => match.index + 1)]
    return { text, code, literals, partners, balanced, lineStarts }
}

/** The line, from 1, that holds `offset`. */
export function lineAt(source: ScannedSource, offset: number) {
    let low = 0
    let high = source.lineStarts.length - 1
    while (low < high) {
        let middle = Math.ceil((low + high) / 2)
        if (source.lineStarts[middle]! <= offset)
            low = middle
        else
            high = middle - 1
    }
    return low + 1
}

/** A line's code, from 1, without its line break. */
export function lineCode(source: ScannedSource, line: number) {
    return lineSlice(source.code, source, line)
}

/** A line's text, from 1, without its line break. */
export function lineText(source: ScannedSource, line: number) {
    return lineSlice(source.text, source, line)
}

function lineSlice(text: string, source: ScannedSource, line: number) {
    let start = source.lineStarts[line - 1] ?? text.length
    let end = source.lineStarts[line] ?? text.length + 1
    return text.slice(start, end - 1).replace(/\r$/, "")
}

/** How many lines `source` has; a final line break ends the last line rather than starting another. */
export function lineCount(source: ScannedSource) {
    return source.text.endsWith("\n") ? source.lineStarts.length - 1 : source.lineStarts.length
}

function blankTokens(text: string, syntax: Syntax) {
    let chunks: string[] = []
    let literals = new Map<number, string>()
    let position = 0
    let starts = new RegExp(syntax.starts)
    let found: RegExpExecArray | null
    while ((found = starts.exec(text))) {
        let token = matchToken(text, found.index, syntax.tokens)
        if (token) {
            chunks.push(text.slice(position, found.index), blank(token.text, token.kind == "literal"))
            if (token.kind == "literal")
                literals.set(found.index, token.value)
            position = starts.lastIndex = found.index + token.text.length
        }
    }
    chunks.push(text.slice(position))
    return { code: chunks.join(""), literals }
}

// A Ruby heredoc's lines follow the line that opens it, which goes on as code.
function blankHeredocs(text: string) {
    let blanked = text
    for (let opener of text.matchAll(/<<[~-]?(['"]?)([A-Za-z_]\w*)\1/g)) {
        let body = text.indexOf("\n", opener.index)
        let terminator = body < 0 ? undefined : new RegExp(`^[ \\t]*${opener[2]}\\r?$`, "m").exec(text.slice(body + 1))
        if (terminator) {
            let end = body + 1 + terminator.index + terminator[0].length
            blanked = blanked.slice(0, body) + text.slice(body, end).replace(/[^\n]/g, " ") + blanked.slice(end)
        }
    }
    return blanked
}

function matchToken(text: string, offset: number, language: Token[]) {
    for (let { pattern, kind } of language) {
        pattern.lastIndex = offset
        let match = pattern.exec(text)
        if (match?.[0])
            return { text: match[0], kind, value: match.slice(1).findLast(group => group != undefined) ?? "" }
    }
    return undefined
}

// Keeps line breaks, and a literal's first character.
function blank(text: string, literal: boolean) {
    let blanked = text.replace(/[^\n]/g, " ")
    return literal ? text[0] + blanked.slice(1) : blanked
}

// Words and arrows after which a slash starts a regular expression rather than dividing. After `<`, `>`, and `}` it
// doesn't, since there it closes a JSX tag far more often than it starts an expression.
let beforeExpression = new Set(["=>", "return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await"])

/**
 * JavaScript's and TypeScript's comments and literals. A template's `${}` holds code, which can hold templates of its
 * own, and a slash starts a regular expression wherever an expression can start.
 */
function blankJavaScript(text: string) {
    let out = text.split("")
    let literals = new Map<number, string>()
    // What each open brace closes: a block, or a template's code.
    let braces: ("block" | "template")[] = []
    // The code before the current character, as far as it decides what a slash means: a word, a mark, or a literal.
    let previous = ""
    let offset = 0
    while (offset < text.length) {
        let character = text[offset]!
        let next = text[offset + 1]
        if (character == "/" && next == "/")
            offset = blankUntil(out, text, offset, /\n|$/g, false)
        else if (character == "/" && next == "*")
            offset = blankUntil(out, text, offset, /\*\/|$/g, true)
        else if (character == "'" || character == '"') {
            let end = endOfQuote(text, offset, character)
            literals.set(offset, text.slice(offset + 1, end - (end > offset + 1 && text[end - 1] == character ? 1 : 0)))
            offset = blankLiteral(out, offset + 1, end)
            previous = "literal"
        } else if (character == "`" || character == "}" && braces.at(-1) == "template") {
            let end = endOfTemplatePart(text, offset + 1)
            if (character == "`")
                literals.set(offset, templateText(text, offset + 1))
            else
                braces.pop()
            // A template keeps its opening backtick; its text, and the braces around its code, are blanked.
            offset = blankLiteral(out, character == "`" ? offset + 1 : offset, end)
            if (text.startsWith("${", end - 2))
                braces.push("template")
            previous = "literal"
        } else if (character == "/" && startsExpression(previous)) {
            offset = blankLiteral(out, offset + 1, endOfExpression(text, offset))
            previous = "literal"
        } else {
            if (character == "{")
                braces.push("block")
            else if (character == "}")
                braces.pop()
            if (character == ">" && text[offset - 1] == "=")
                previous = "=>"
            else if (/[\w$]/.test(character)) {
                let start = offset
                while (offset + 1 < text.length && /[\w$]/.test(text[offset + 1]!))
                    offset++
                previous = text.slice(start, offset + 1)
            } else if (!/\s/.test(character)) {
                previous = character
            }
            offset++
        }
    }
    return { code: out.join(""), literals }
}

function blankUntil(out: string[], text: string, offset: number, end: RegExp, inclusive: boolean) {
    end.lastIndex = offset + 2
    let match = end.exec(text)!
    let stop = inclusive ? match.index + match[0].length : match.index
    for (let index = offset; index < stop; index++) {
        if (out[index] != "\n")
            out[index] = " "
    }
    return stop
}

function blankLiteral(out: string[], from: number, end: number) {
    for (let index = from; index < end; index++) {
        if (out[index] != "\n")
            out[index] = " "
    }
    return end
}

// A quoted string ends at its closing quote or, unclosed, at its line's end.
function endOfQuote(text: string, offset: number, quote: string) {
    let index = offset + 1
    while (index < text.length && text[index] != quote && text[index] != "\n")
        index += text[index] == "\\" ? 2 : 1
    return Math.min(text[index] == quote ? index + 1 : index, text.length)
}

// A template's text runs to its closing backtick or to the `${` that opens its code, whichever comes first.
function endOfTemplatePart(text: string, offset: number) {
    let index = offset
    while (index < text.length && text[index] != "`" && !text.startsWith("${", index))
        index += text[index] == "\\" ? 2 : 1
    return Math.min(text[index] == "`" ? index + 1 : index + 2, text.length)
}

// A template literal's source between its backticks, code and all, as a test's name shows it.
function templateText(text: string, offset: number) {
    let depth = 0
    let index = offset
    while (index < text.length && (depth > 0 || text[index] != "`")) {
        if (text.startsWith("${", index))
            depth++
        else if (text[index] == "}" && depth > 0)
            depth--
        index += text[index] == "\\" ? 2 : 1
    }
    return text.slice(offset, index)
}

function startsExpression(previous: string) {
    return previous == "" || beforeExpression.has(previous) || /^[(,=:[!&|?{;+\-*%~^]$/.test(previous)
}

// A regular expression ends at a slash outside its character classes, or unclosed at its line's end, and takes its flags.
function endOfExpression(text: string, offset: number) {
    let index = offset + 1
    let inClass = false
    while (index < text.length && text[index] != "\n" && (inClass || text[index] != "/")) {
        if (text[index] == "[")
            inClass = true
        else if (text[index] == "]")
            inClass = false
        index += text[index] == "\\" ? 2 : 1
    }
    if (text[index] == "/")
        index++
    while (index < text.length && /[a-z]/i.test(text[index]!))
        index++
    return Math.min(index, text.length)
}

let closers: Record<string, string> = { ")": "(", "]": "[", "}": "{" }

function pairBrackets(code: string) {
    let partners = new Map<number, number>()
    let open: number[] = []
    let balanced = true
    for (let match of code.matchAll(/[()[\]{}]/g)) {
        let bracket = match[0]
        let opener = closers[bracket]
        if (!opener)
            open.push(match.index)
        else if (open.length && code[open.at(-1)!] == opener) {
            let start = open.pop()!
            partners.set(start, match.index)
            partners.set(match.index, start)
        } else {
            balanced = false
        }
    }
    return { partners, balanced: balanced && open.length == 0 }
}
