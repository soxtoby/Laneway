# Laneway Tours

A Tour is a guided, explained review of a pull request, a branch without one, or a stack of them ([GLOSSARY.md](../GLOSSARY.md), [ADR 0042](../docs/adr/0042-edit-and-read-one-tour-file.md)). Edit and open the same `tour.json`. Keep screenshots in `screens/` beside it and reference them by relative path, such as `screens/menu.png`. After edits, rebuild to replace `resolved` with the commits, patches, excerpts and screenshot dimensions.

`bun run build:tour` bundles the tool into `skills/laneway-tour/laneway-tour.mjs`, one file that runs on Node 20 or later with Git and nothing else, beside the authoring skill that ships it ([ADR 0036](../docs/adr/0036-ship-the-tour-authoring-skill-from-this-repository.md)). The bundle is committed, and a test fails when it isn't what the source builds, so run it and commit the bundle with any change to `src/`.

An author's agent writes tours with the skill. Install it pinned to the release of the Laneway you read tours in, `npx skills add soxtoby/Laneway@v<version> --skill laneway-tour`: a skill installed from master can write a format version that a released Laneway refuses.

```sh
node laneway-tour.mjs schema                                    # the fields to write in tour.json
node laneway-tour.mjs check <folder>/tour.json --repo <repo>    # reports problems, writes nothing
node laneway-tour.mjs build <folder>/tour.json --repo <repo>    # updates tour.json in place
node laneway-tour.mjs verify <folder> --repo <repo>             # checks the tour against its commits
node laneway-tour.mjs walk <folder>/tour.json                   # writes its screens as a walk for a pull request's description
node laneway-tour.mjs sign-in <instance>                        # signs in to a tour-web instance, as publish does
node laneway-tour.mjs publish <folder>                          # publishes it to your default, or --to another
node laneway-tour.mjs unpublish <tour address>                  # deletes a tour you published
```

The tool reads local commits and leaves the repository alone. A problem names where it is, such as `stop pantry: key file menu isn't one of its files`, and then no tour is written. A tour shows every file its pull requests change, so a source lists each in its code map or `otherFiles`. A tour without screens says why in its overview's `noScreens`, which the overview shows. Any reader with the tour's commits can check that what it shows from the code is what they give ([ADR 0035](../docs/adr/0035-check-a-tour-against-its-commits-wherever-its-read.md)). Publishing is described in [tour-web](../tour-web/README.md).

Version 1 tours still open. Old `laneway-tour-source` files still build to a separate `.tour` folder. For an older viewer, use `build --out <separate folder>` to export a version 1 snapshot with its screenshots. Re-exporting replaces matching filenames in the destination's `screens/` folder. In-place builds leave screenshots untouched. Publishing also sends a version 1 snapshot.

`bun tour/scripts/view.ts <tour folder>` builds the viewer ([ADR 0032](../docs/adr/0032-read-tours-in-one-viewer-on-diff-view.md)) and serves it with the tour beside it, at `http://localhost:47300/`. In the desktop app, **Open tour…** in the Command Lens opens a tour's `tour.json` beside its branch ([ADR 0033](../docs/adr/0033-open-tours-in-a-tour-column-beside-their-branch.md)).

- `src/format.ts` defines both documents and their versions; a reader refuses a version it doesn't know.
- `src/resolve.ts` resolves a source: patches, focused excerpts, and the names a tour can show.
- `src/check.ts` checks a tour against its commits, wherever they're read from: `src/local-commits.ts` reads them from a repository on disk.
- `src/patch.ts` turns a tour's patches into the lines Laneway's diff views draw.
- `src/walk.ts` writes a tour's screens as a walk for a pull request's description, and reads one back: the description holds each screen's number, title and notes, and each screenshot holds its hotspots' areas in a PNG text chunk, under the letters the notes go by, which `src/marks.ts` draws beside each hotspot, clear of it.
- `src/viewer/` is the viewer: React on `@laneway/diff-view` and `@laneway/ui`, which a page hosts with a tour.
