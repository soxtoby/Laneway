# Laneway Tours

A Tour is a guided, explained review of a pull request, a branch without one, or a stack of them ([GLOSSARY.md](../GLOSSARY.md), [ADR 0031](../docs/adr/0031-resolve-tours-from-git-into-versioned-data.md)). This workspace holds its format and `laneway-tour`, the command line tool that resolves a tour source into a tour.

`bun run build:tour` bundles the tool into `skills/laneway-tour/laneway-tour.mjs`, one file that runs on Node 20 or later with Git and nothing else, beside the authoring skill that ships it ([ADR 0036](../docs/adr/0036-ship-the-tour-authoring-skill-from-this-repository.md)). The bundle is committed, and a test fails when it isn't what the source builds, so run it and commit the bundle with any change to `src/`.

An author's agent writes tours with the skill. Install it pinned to the release of the Laneway you read tours in, `npx skills add soxtoby/Laneway@v<version> --skill laneway-tour`: a skill installed from master can write a format version that a released Laneway refuses.

```sh
node laneway-tour.mjs build tour-source.json --repo <repository>   # writes tour-source.tour/tour.json and its screens/
node laneway-tour.mjs check tour-source.json --repo <repository>   # reports problems, writes nothing
node laneway-tour.mjs verify tour-source.tour --repo <repository>  # checks a built tour against its commits
node laneway-tour.mjs sign-in <instance>                           # signs in to a tour-web instance, as publish does
node laneway-tour.mjs publish tour-source.tour                     # publishes it to your default, or --to another
node laneway-tour.mjs unpublish <tour address>                     # deletes a tour you published
node laneway-tour.mjs schema                                       # the source's JSON Schema, with each field described
```

The tool reads commits the repository already has and changes nothing. A problem names where it is, such as `stop pantry: key file menu isn't one of its files`, and then no tour is written. A tour shows every file its pull requests change, so a source lists each in its code map or `otherFiles`. Any reader with the tour's commits can check that what it shows from the code is what they give ([ADR 0035](../docs/adr/0035-check-a-tour-against-its-commits-wherever-its-read.md)). Publishing is described in [tour-web](../tour-web/README.md).

`bun tour/scripts/view.ts <tour folder>` builds the viewer ([ADR 0032](../docs/adr/0032-read-tours-in-one-viewer-on-diff-view.md)) and serves it with the tour beside it, at `http://localhost:47300/`. In the desktop app, **Open tour…** in the Command Lens opens a tour's `tour.json` beside its branch ([ADR 0033](../docs/adr/0033-open-tours-in-a-tour-column-beside-their-branch.md)).

- `src/format.ts` defines both documents and their versions; a reader refuses a version it doesn't know.
- `src/resolve.ts` resolves a source: patches, focused excerpts, and the names a tour can show.
- `src/check.ts` checks a tour against its commits, wherever they're read from: `src/local-commits.ts` reads them from a repository on disk.
- `src/patch.ts` turns a tour's patches into the lines Laneway's diff views draw.
- `src/viewer/` is the viewer: React on `@laneway/diff-view` and `@laneway/ui`, which a page hosts with a tour.
