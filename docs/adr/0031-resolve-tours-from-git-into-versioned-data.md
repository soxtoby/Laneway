# Resolve tours from Git into versioned data

The two-document layout is superseded by [ADR 0042](0042-edit-and-read-one-tour-file.md). The Git resolution and verification rules still apply.

A Tour is two JSON documents. The author's agent writes a tour source: what to say, and which lines to show. A command line tool resolves it against the repository into a tour, which viewers read. The agent never types code, and every excerpt is checked against both versions of its file.

- Each document names its format and an integer version, and a reader refuses a version it doesn't know. Any change a reader must understand bumps the version.
- The source is strict: a misspelt key is a problem the tool reports, not a field it drops.
- A tour is a folder of `tour.json` and its screenshots. The viewer is built once, not copied into every tour.
- The tool is one Node file that needs only Git, bundled from the `tour` workspace, so it ships with the authoring skill.
- It only reads commits the repository has, with `show`, `diff`, and `merge-base`, and pins Git's output against the user's settings, so the same commits give the same tour anywhere.
- Each pull request in a stack is diffed from where it forks from the one below it, or from the base.
- Patches stay unified diff text, and lines keep their carriage returns, as Laneway's own diffs do.

## Considered Options

- One HTML file per tour, with the viewer inside: every tour would carry the 11 MB diff bundle.
- Diff lines stored as objects: several times larger, when patch text converts to them in the viewer.
- A JSON Schema written by hand: zod gives the parser and the schema from one definition, and bundled, the tool still needs nothing to run.

## Consequences

- Until a viewer has read version 1, it can still change without a bump.
- Links are derived only from a GitHub remote; other hosts get none unless the author passes the repository's page.
