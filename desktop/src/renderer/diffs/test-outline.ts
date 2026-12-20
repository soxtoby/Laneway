import type { TestLanguage } from "./test-files"
import { lineAt, lineCode, lineCount, lineText, type ScannedSource, scanSource } from "./test-scan"

/** A test in a file: its name under the suites that hold it, and its lines. */
export interface FoundTest {
    /** The suites it's in, outermost first, then its own name. */
    names: string[]
    /** Its first and last lines, from 1, with the comments and attributes just above it. */
    start: number
    end: number
}

/** A test or suite as its language declares it, from the line that declares it to its last line. */
interface Block {
    kind: "test" | "suite"
    displayName: string
    start: number
    end: number
}

/**
 * The tests in `text`, in order. Where its brackets don't pair, a language that ends its tests with brackets has none
 * found, since where they end can't be told.
 */
export function findTests(text: string, language: TestLanguage): FoundTest[] | undefined {
    let source = scanSource(text, language)
    let indented = language == "python" || language == "ruby"
    if (!source.balanced && !indented)
        return undefined
    let context = { source, depths: lineDepths(source) }
    return nest(finders[language](context), context, attributeMarkers[language])
}

interface Context {
    source: ScannedSource
    /** How many brackets are open where each line starts, by line from 1. */
    depths: number[]
}

let finders: Record<TestLanguage, (context: Context) => Block[]> = {
    javascript: javaScriptBlocks,
    python: pythonBlocks,
    ruby: rubyBlocks,
    go: context => goBlocks(context),
    rust: context => attributedBlocks(context, rustTests),
    java: context => attributedBlocks(context, jvmTests),
    kotlin: context => attributedBlocks(context, jvmTests),
    csharp: context => attributedBlocks(context, csharpTests),
}

// What starts a line of attributes above a declaration.
let attributeMarkers: Record<TestLanguage, RegExp | undefined> = {
    javascript: undefined,
    python: /^@/,
    ruby: undefined,
    go: undefined,
    rust: /^#!?\[/,
    java: /^@/,
    kotlin: /^@/,
    csharp: /^\[/,
}

/** Each test with the suites around it and the comments and attributes above it; a test inside another isn't one. */
function nest(blocks: Block[], context: Context, attributes: RegExp | undefined): FoundTest[] {
    let sorted = blocks.toSorted((a, b) => a.start - b.start || b.end - a.end)
    let tests = sorted.filter(block => block.kind == "test")
    let suites = sorted.filter(block => block.kind == "suite")
    return tests
        .filter(test => !tests.some(other => other != test && other.start <= test.start && other.end >= test.end && other.start != test.start))
        .map(test => ({
            names: [
                ...suites.filter(suite => suite.start <= test.start && suite.end >= test.end && suite != test).map(suite => suite.displayName),
                test.displayName,
            ],
            start: leadingStart(context, test.start, attributes),
            end: test.end,
        }))
}

/** The first line of the comments and attributes just above `line`, or `line` itself where there are none. */
function leadingStart({ source, depths }: Context, line: number, attributes: RegExp | undefined) {
    let start = line
    let candidate = line - 1
    let leading = true
    while (leading && candidate >= 1) {
        // A line inside brackets belongs to the line that opened them.
        let first = candidate
        while (first > 1 && depths[first]! > depths[line]!)
            first--
        let code = lineCode(source, first).trim()
        leading = lineText(source, first).trim() != "" && (code == "" || attributes?.test(code) == true)
        if (leading) {
            start = first
            candidate = first - 1
        }
    }
    return start
}

function lineDepths(source: ScannedSource) {
    let depths = [0]
    let depth = 0
    for (let line = 1; line <= lineCount(source); line++) {
        depths[line] = Math.max(depth, 0)
        for (let character of lineCode(source, line))
            depth += "([{".includes(character) ? 1 : ")]}".includes(character) ? -1 : 0
    }
    return depths
}

// JavaScript and TypeScript: calls to describe, test, it, and their kin, named by their first argument.

let suiteCalls = new Set(["describe", "context", "suite"])
// What may follow a test's call before its arguments, as in `test.skip.each(table)("name", …)`.
let modifiers = new Set([
    "only",
    "skip",
    "todo",
    "each",
    "concurrent",
    "failing",
    "fails",
    "serial",
    "sequential",
    "parallel",
    "shuffle",
    "fixme",
    "ignore",
    "runIf",
    "skipIf",
    "if",
    "for",
    "describe",
])

function javaScriptBlocks({ source }: Context): Block[] {
    let calls = /(?<![\w$.])(?:Deno\s*\.\s*)?(describe|context|suite|test|it|specify|bench)\b/g
    return [...source.code.matchAll(calls)].flatMap(match => {
        let call = readCall(source, match.index + match[0].length, suiteCalls.has(match[1]!) ? "suite" : "test")
        let displayName = call && callName(source, call.open)
        return call && displayName != undefined
            ? [{ kind: call.kind, displayName, start: lineAt(source, match.index), end: lineAt(source, source.partners.get(call.open)!) }]
            : []
    })
}

/** The parenthesis that opens a test's arguments, past any modifiers and the tables they take. */
function readCall(source: ScannedSource, offset: number, kind: Block["kind"]): { kind: Block["kind"]; open: number } | undefined {
    let { code, partners, literals } = source
    let position = skipSpace(code, offset)
    let found: { kind: Block["kind"]; open: number } | undefined
    let reading = true
    while (reading) {
        let member = code[position] == "." ? /\s*([\w$]+)/y : undefined
        if (member) {
            member.lastIndex = position + 1
            let word = member.exec(code)?.[1]
            reading = word != undefined && modifiers.has(word)
            kind = word == "describe" ? "suite" : kind
            position = skipSpace(code, member.lastIndex)
        } else if (code[position] == "`" && literals.has(position))
            position = skipSpace(code, position + literals.get(position)!.length + 2)
        else if (code[position] == "<" && typeArgumentsEnd(source, position) != undefined)
            position = skipSpace(code, typeArgumentsEnd(source, position)!)
        else if (code[position] == "(" && partners.has(position)) {
            let after = skipSpace(code, partners.get(position)! + 1)
            // A call whose result is called again took a modifier's table; the last call takes the test.
            if (code[after] == "(" || code[after] == "`")
                position = after
            else {
                found = { kind, open: position }
                reading = false
            }
        } else {
            reading = false
        }
    }
    return found
}

// Where TypeScript's type arguments end, as in `test.each<[string, number]>(table)`; nowhere where they don't.
function typeArgumentsEnd({ code, partners }: ScannedSource, open: number) {
    let depth = 0
    let position = open
    do {
        let character = code[position]!
        depth += character == "<" ? 1 : character == ">" && code[position - 1] != "=" ? -1 : 0
        position = "([{".includes(character) && partners.has(position) ? partners.get(position)! + 1 : position + 1
    } while (depth > 0 && position < code.length && !";)}".includes(code[position]!))
    return depth == 0 ? position : undefined
}

/**
 * A test's name: its first argument's text, or the source of a name it gives otherwise, as a class does; none where
 * its first argument is no name, as a function is.
 */
function callName(source: ScannedSource, open: number) {
    let { code, text, literals, partners } = source
    let first = skipSpace(code, open + 1)
    if (literals.has(first))
        return unescape(literals.get(first)!)
    // Deno's tests can take their name in an object.
    if (code[first] == "{") {
        let named = /\bname\s*:\s*/g
        named.lastIndex = first
        let match = named.exec(code)
        let at = match && match.index < partners.get(first)! ? match.index + match[0].length : undefined
        return at != undefined && literals.has(at) ? unescape(literals.get(at)!) : undefined
    }
    let end = first
    while (end < code.length && !",)".includes(code[end]!))
        end = partners.has(end) && "([{".includes(code[end]!) ? partners.get(end)! + 1 : end + 1
    let argument = text.slice(first, end).trim()
    return argument && !/[\n=]/.test(argument) ? argument : undefined
}

function unescape(literal: string) {
    return literal.replace(/\\([\\'"`$])/g, "$1")
}

function skipSpace(code: string, offset: number) {
    let position = offset
    while (position < code.length && /\s/.test(code[position]!))
        position++
    return position
}

// Python: functions named test, in classes or not, ending where the code is indented no further than they are.

function pythonBlocks(context: Context): Block[] {
    let { source } = context
    return lines(source).flatMap(line => {
        let match = /^(\s*)(?:async\s+)?(def|class)\s+(\w+)/.exec(lineCode(source, line))
        let keyword = match?.[2]
        let displayName = match?.[3] ?? ""
        let header = keyword == "def" ? headerEnd(context, line) : line
        return match && (keyword == "class" || displayName.startsWith("test"))
            ? [{ kind: keyword == "class" ? "suite" as const : "test" as const, displayName, start: line, end: indentedEnd(context, line, header) }]
            : []
    })
}

// The line where a function's parameters close, so lines between its parentheses don't end it.
function headerEnd({ source }: Context, line: number) {
    let open = source.code.indexOf("(", source.lineStarts[line - 1])
    let close = source.partners.get(open)
    return close == undefined ? line : lineAt(source, close)
}

/**
 * The last line of a block declared on `line` and opened by `header`: the line before the next line of code indented
 * no further than the declaration, without the comments that lead into it.
 */
function indentedEnd({ source, depths }: Context, line: number, header: number) {
    let indent = indentation(lineText(source, line))
    let end = header
    let ended = false
    let candidate = header + 1
    while (!ended && candidate <= lineCount(source)) {
        let text = lineText(source, candidate)
        let code = lineCode(source, candidate).trim()
        let inside = depths[candidate]! > 0 || code == "" && text.trim() != "" && !text.trim().startsWith("#")
        ended = code != "" && depths[candidate] == 0 && indentation(text) <= indent
        if (!ended && text.trim() != "" && (inside || indentation(text) > indent))
            end = candidate
        candidate++
    }
    return end
}

function indentation(text: string) {
    return /^\s*/.exec(text)![0].length
}

function lines(source: ScannedSource) {
    return Array.from({ length: lineCount(source) }, (_, index) => index + 1)
}

// Ruby: RSpec's examples and groups, and Minitest's and Rails' tests, ending at the `end` indented as they are.

function rubyBlocks(context: Context): Block[] {
    let { source } = context
    return lines(source).flatMap(line => {
        let code = lineCode(source, line)
        let group = /^\s*(?:RSpec\s*\.\s*)?(?:describe|context|feature|shared_examples(?:_for)?|shared_context)\b\s*\(?\s*/.exec(code)
        let example = /^\s*(?:it|specify|example|scenario|its|test|xit|fit)\b\s*\(?\s*/.exec(code)
        let method = /^\s*def\s+(test_\w+)/.exec(code)
        let type = /^\s*class\s+([\w:]+)/.exec(code)
        let call = group ?? example
        let block = /\bdo\b|\{/.test(code.slice(call?.[0].length ?? 0))
        let displayName = method?.[1] ?? type?.[1] ?? (call && block ? rubyName(source, line, call[0].length) : undefined)
        let kind = group || type ? "suite" as const : "test" as const
        return displayName == undefined ? [] : [{ kind, displayName, start: line, end: rubyEnd(context, line) }]
    })
}

// An example's description, or the source of what it describes, up to the block it opens.
function rubyName(source: ScannedSource, line: number, column: number) {
    let offset = source.lineStarts[line - 1]! + column
    let literal = source.literals.get(offset)
    let text = lineText(source, line).slice(column)
    let described = text.replace(/\s*(?:,[^\n]*?)?\s*\)?\s*(?:do\b.*|\{.*)$/, "").trim()
    // An example without a description is named by what it expects.
    return literal ?? (described || text.trim())
}

function rubyEnd(context: Context, line: number) {
    let { source } = context
    let end = indentedEnd(context, line, line)
    let closing = end + 1
    while (closing <= lineCount(source) && lineCode(source, closing).trim() == "")
        closing++
    let closes = /^\s*(?:end\b|\})/.test(lineCode(source, closing)) && indentation(lineText(source, closing)) == indentation(lineText(source, line))
    return closes ? closing : end
}

// Go: functions named Test, Benchmark, Fuzz, or Example, as `go test` runs them.

function goBlocks({ source }: Context): Block[] {
    return [...source.code.matchAll(/^func\s+((?:Test|Benchmark|Fuzz|Example)\w*)\s*\(/gm)]
        .filter(match => match[1] != "TestMain")
        .flatMap(match => {
            let end = bodyEnd(source, match.index + match[0].length - 1)
            return end == undefined ? [] : [{ kind: "test" as const, displayName: match[1]!, start: lineAt(source, match.index), end }]
        })
}

/**
 * The last line of a function whose parameters open at `open`: its body's closing brace, or the end of its expression
 * body or of its statement.
 */
function bodyEnd(source: ScannedSource, open: number) {
    let { code, partners } = source
    let close = partners.get(open)
    let position = (close ?? code.length) + 1
    let end: number | undefined
    while (end == undefined && position < code.length) {
        let character = code[position]!
        if (character == "{")
            end = partners.get(position)
        else if (character == ";")
            end = position
        else if (character == "=")
            end = expressionEnd(source, position)
        position = "([".includes(character) && partners.has(position) ? partners.get(position)! + 1 : position + 1
    }
    return end == undefined ? undefined : lineAt(source, end)
}

// An expression body ends at its semicolon, or at the end of its line, or of the braces it opens there.
function expressionEnd(source: ScannedSource, offset: number) {
    let { code, partners } = source
    let position = offset
    let end: number | undefined
    while (end == undefined && position < code.length) {
        let character = code[position]!
        if (character == ";")
            end = position
        else if (character == "\n" && !/[=>(,.+\-*/&|?:]\s*$/.test(code.slice(offset, position)))
            end = position - 1
        position = partners.has(position) && "([{".includes(character) ? partners.get(position)! + 1 : position + 1
    }
    return end ?? code.length - 1
}

// Rust, Java, Kotlin, and C#: functions marked as tests by an attribute, in the classes or modules that hold them.

interface Attributed {
    /** Attributes that mark a test, as the code shows them. */
    test: RegExp
    /** A declaration of a class or module whose braces hold tests. */
    suite: RegExp
    /** An attribute that names its test, with the name in its first literal. */
    displayName?: RegExp
}

let rustTests: Attributed = {
    test: /#\s*\[\s*(?:[\w:]+::)?(?:test|rstest|test_case|wasm_bindgen_test)\b/,
    suite: /\bmod\s+(\w+)\s*\{/g,
}

let jvmTests: Attributed = {
    test: /@(?:[\w.]+\.)?(?:Test|ParameterizedTest|RepeatedTest|TestFactory|TestTemplate|Property)\b/,
    suite: /\b(?:class|object)\s+(\w+)(?:\s*\([^)]*\))?[^{;()=\n]*\n?\s*\{/g,
    displayName: /@DisplayName\s*\(\s*/,
}

let csharpTests: Attributed = {
    test:
        /\[\s*(?:[^\]]*?[\s,])?(?:[\w.]+\.)?(?:Fact|Theory|Test|TestCase|TestCaseSource|TestMethod|DataTestMethod|SkippableFact|SkippableTheory)(?:Attribute)?\s*[(,\]]/,
    suite: /\b(?:class|record|struct)\s+(\w+)(?:\s*\([^)]*\))?[^{;()=\n]*\n?\s*\{/g,
}

function attributedBlocks(context: Context, language: Attributed): Block[] {
    let { source } = context
    let suites = [...source.code.matchAll(language.suite)].map(match => {
        let open = match.index + match[0].length - 1
        return { kind: "suite" as const, displayName: match[1]!, start: lineAt(source, match.index), end: lineAt(source, source.partners.get(open)!) }
    })
    let tests = [...source.code.matchAll(/(?:\bfn\s+|\bfun\s+)?(`[^`\n]+`|[A-Za-z_]\w*)\s*(?:<[^<>()]*>\s*)?\(/g)]
        .filter(match => !/^(?:if|for|while|switch|catch|using|lock|fixed|return|new|foreach|nameof|typeof|sizeof|default|when|base|this)$/.test(match[1]!))
        .flatMap(match => {
            let line = lineAt(source, match.index)
            let start = attributeStart(context, line, match.index)
            let attributes = source.code.slice(source.lineStarts[start - 1], match.index)
            let open = match.index + match[0].length - 1
            let end = language.test.test(attributes) && declares(attributes) ? bodyEnd(source, open) : undefined
            return end == undefined
                ? []
                : [{ kind: "test" as const, displayName: attributedName(source, match[1]!, attributes, start, language), start: line, end }]
        })
    return [...suites, ...tests]
}

// The first line of the attributes above a declaration on `line`, or the declaration's own line where they're on it.
function attributeStart({ source, depths }: Context, line: number, offset: number) {
    let start = line
    let candidate = line - 1
    let above = true
    while (above && candidate >= 1) {
        let first = candidate
        while (first > 1 && depths[first]! > depths[line]!)
            first--
        let code = lineCode(source, first).trim()
        above = /^(?:@|\[|#\[)/.test(code) || code == "" && lineText(source, first).trim() != ""
        if (above) {
            start = first
            candidate = first - 1
        }
    }
    return source.code.slice(source.lineStarts[line - 1], offset).trim() == "" || start != line ? start : line
}

/**
 * Attributes mark a declaration only where nothing but attributes and modifiers stand between them and its name, and
 * the name isn't inside an attribute.
 */
function declares(attributes: string) {
    let opened = [...attributes].filter(character => "([".includes(character)).length
    let closed = [...attributes].filter(character => ")]".includes(character)).length
    let rest = attributes.replace(/@[\w.]+(?:\s*\([^)]*\))?|#!?\[[^\]]*\]|\[[^\]]*\]/g, " ")
    return opened == closed && /^[\s\w<>,.?:]*$/.test(rest)
}

function attributedName(source: ScannedSource, declared: string, attributes: string, start: number, language: Attributed) {
    let named = language.displayName?.exec(attributes)
    let at = named ? source.lineStarts[start - 1]! + named.index + named[0].length : undefined
    let given = at == undefined ? undefined : source.literals.get(at)
    return given ?? declared.replace(/^`|`$/g, "")
}
