// Which files hold tests, in which language, and how their diffs show.

/** How a test file's diff shows: as its source lines, or as the tests it adds, removes, and changes. */
export type TestView = "source" | "tests"

export type TestLanguage = "javascript" | "python" | "go" | "rust" | "java" | "kotlin" | "csharp" | "ruby"

// A file holds tests by its own name, or by the folder that holds only tests, as its language's tools find them.
let patterns: [RegExp, TestLanguage][] = [
    [/(?:\.(?:test|spec)|_test)\.[cm]?[jt]sx?$|(?:^|\/)__tests__\/.*\.[cm]?[jt]sx?$/, "javascript"],
    [/(?:^|\/)(?:test_[^/]*|[^/]*_test|tests)\.py$/, "python"],
    [/_test\.go$/, "go"],
    [/(?:^|\/)tests\/(?:[^/]+\/)*[^/]+\.rs$/, "rust"],
    [/(?:^|\/)(?:[^/]*Tests?|[^/]*IT|Test[^/]*)\.java$/, "java"],
    [/(?:^|\/)(?:[^/]*Tests?|Test[^/]*)\.kt$/, "kotlin"],
    [/(?:^|\/)(?:[^/]*Tests?\.cs|[^/]*\.Tests?\/(?:[^/]+\/)*[^/]+\.cs)$/, "csharp"],
    [/(?:^|\/)(?:[^/]*_spec|[^/]*_test|test_[^/]*)\.rb$/, "ruby"],
]

// Tests until a test file's diff chooses otherwise, then remembered for the session, so every test file's diff opens
// the way the last one was chosen.
let preferredView: TestView = "tests"

/** The language of a file's tests, when its path names it a test file. */
export function testLanguage(path: string) {
    return patterns.find(([pattern]) => pattern.test(path))?.[1]
}

export function isTestPath(path: string) {
    return testLanguage(path) != undefined
}

export function preferredTestView() {
    return preferredView
}

export function rememberTestView(view: TestView) {
    preferredView = view
}
