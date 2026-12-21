# Laneway Tours

A Tour is a guided, explained review of a diff, and a Walkthrough shows a change's screens in its pull request's description ([GLOSSARY.md](../GLOSSARY.md), [ADR 0043](adr/0043-share-a-changes-screens-in-its-pull-request-and-keep-tours-local.md)). The desktop app holds both formats, the two tools that write them, and the viewer that reads a Tour.

The format and both tools are in `desktop/src/tour/`, which imports nothing of Electron's, React's or the renderer's, so each tool bundles to one file that runs on Node. The viewer is in `desktop/src/renderer/tours/viewer/`.

## The walkthrough tool

`bun run build:skill` bundles the walkthrough tool into `skills/screenshot-walkthrough/screenshot-walkthrough.mjs`, one file that runs on Node 20 or later and nothing else, beside the skill that ships it ([ADR 0036](adr/0036-ship-the-tour-authoring-skill-from-this-repository.md)). The bundle is committed, and a test fails when it isn't what the source builds, so run it and commit the bundle with any change to what it's built from.

The bundle is installed with the skill, so it carries no library: the walkthrough's fields are a JSON Schema in `walkthrough.ts`, which `json-schema.ts` reads a source against. The tour format, which only the desktop app bundles, keeps zod.

An author's agent writes a walkthrough with the skill, installed pinned to a release: `npx skills add soxtoby/Laneway@v<version> --skill screenshot-walkthrough`.

```sh
node screenshot-walkthrough.mjs schema                            # the fields to write in walkthrough.json
node screenshot-walkthrough.mjs write <folder>/walkthrough.json    # writes walkthrough/: walkthrough.md and each screen's marked screenshot
```

The pull request's description holds each screen's number, title and notes, and each screenshot holds its hotspots' areas in a PNG text chunk, under the letters the notes go by, so a walkthrough reads as its description stands after edits.

## The tour tool

The desktop app has an agent write a Tour of a diff in a temporary copy of it. It gives the agent the guide in `desktop/src/main/tour-guide.md`, the walkthrough skill for the app's screens, and the tour tool, which the desktop build bundles from `main.ts`:

```sh
node tour-tool.mjs schema                                    # the fields to write in tour.json
node tour-tool.mjs check <folder>/tour.json --repo <repo>    # reports problems, writes nothing
node tour-tool.mjs build <folder>/tour.json --repo <repo>    # updates tour.json in place
node tour-tool.mjs verify <folder> --repo <repo>             # checks the tour against its commits
```

The agent edits one `tour.json`, with screenshots in `screens/` beside it, and building replaces its `resolved` section with the commits, patches, excerpts and screenshot dimensions ([ADR 0042](adr/0042-edit-and-read-one-tour-file.md)). The tool reads local commits and leaves the repository alone. A problem names where it is, such as `stop pantry: key file menu isn't one of its files`, and then no tour is written. A tour shows every file its change touches, so a source lists each in its code map or `otherFiles`. A tour without screens says why in its overview's `noScreens`, which the overview shows. The desktop app checks that what a tour shows from the code is what its commits give ([ADR 0035](adr/0035-check-a-tour-against-its-commits-wherever-its-read.md)).

Version 1 tours still open. Old `laneway-tour-source` files still build to a separate `.tour` folder, and `build --out <separate folder>` exports a version 1 snapshot with its screenshots.

## Source

- `walkthrough.ts` writes screens as a walkthrough and reads one back; `marks.ts` draws each letter beside its hotspot, clear of it, and `png.ts` reads and writes the pictures.
- `format.ts` defines a tour's documents and their versions; a reader refuses a version it doesn't know.
- `resolve.ts` resolves a source: patches, focused excerpts, and the names a tour can show.
- `check.ts` checks a tour against its commits, wherever they're read from: `local-commits.ts` reads them from a repository on disk.
- `patch.ts` turns a tour's patches into the lines Laneway's diff views draw.
- The viewer is React on the renderer's `diffs` and `ui` modules, which the Tour Column hosts ([ADR 0032](adr/0032-read-tours-in-one-viewer-on-diff-view.md)).
