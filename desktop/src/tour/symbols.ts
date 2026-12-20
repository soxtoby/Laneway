// Names defined on lines a tour can show, for going from a use to its definition. Matching is by declaration shape in
// JavaScript and TypeScript, line by line, so it finds top-level functions, classes, types, and module-level variables,
// and methods declared on a line of their own.

let definitionPatterns = [
    // Only top-level functions: one nested inside another is local, and would link unrelated names.
    /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/,
    /^\s*(?:export\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/,
    /^\s*(?:export\s+)?(?:interface|type|enum)\s+([A-Za-z_$][\w$]*)/,
    /^(?:export\s+)?(?:let|const|var)\s+([A-Za-z_$][\w$]*)\s*[=:]/,
    /^\s+(?:(?:public|private|protected|static|readonly|async|override)\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\((?!\s*["'`]).*\{\s*$/,
]
let notNames = new Set(["if", "for", "while", "switch", "catch", "return", "function", "constructor", "super", "await", "new", "typeof", "else"])

/** Tests define helpers whose names would link unrelated uses. */
export function isTestPath(path: string) {
    return /(^|\/)(tests?|__tests__)\//.test(path) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(path)
}

/** The name a line defines, if any. */
export function definedName(line: string) {
    for (let pattern of definitionPatterns) {
        let name = line.match(pattern)?.[1]
        if (name && !notNames.has(name))
            return name
    }
    return undefined
}
