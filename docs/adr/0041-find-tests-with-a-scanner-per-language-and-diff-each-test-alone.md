# Find tests with a scanner per language and diff each test alone

A Test Diff finds a test file's tests with a small scanner per language rather than a parser. The scanner blanks comments and literals, pairs brackets, and matches each test framework's declarations. Each test's lines come from a line diff of that test's own old and new text.

- A parser for each of eight languages would load megabytes to find a few names and line ranges; the scanners share one module and take about 2ms a file.
- Where brackets don't balance, the scanner gives up and the diff shows its lines, so a misread never hides a change.
- Git's hunks pair lines across tests, as when one test is removed and another added beside it; diffing each test alone keeps its lines to itself.

## Considered Options

- Babel: covers only JavaScript and TypeScript, where the scanner found the same tests in every test file in this repository.
- tree-sitter: a WebAssembly grammar per language, loaded before the first Test Diff draws.
- Cutting Git's hunks at test boundaries: pairs one test's deletions with another's additions.

## Consequences

- A test's lines can be chosen for a Change Selection only where they are Git's own: each changed line is one Git changed, and each unchanged line is unchanged in Git. A moved test's lines can be chosen only in the file's lines.
- Declarations the scanner doesn't know, such as a project's own test helpers, aren't listed as tests; their changes show only in the file's lines, which the Test Diff notes.
