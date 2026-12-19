# Check a tour against its commits wherever it's read

The check at publish and on the web is superseded by [ADR 0043](0043-share-a-changes-screens-in-its-pull-request-and-keep-tours-local.md). The desktop app's check stands.

A tour keeps its patches, so it opens fast and can be made and shared from local commits. Any reader with its commits, such as `tour-web` when one is published ([ADR 0034](0034-host-tours-on-azure-for-whoever-can-read-their-repository.md)) or the desktop app when one is opened, can check that everything it shows from the code is what those commits give.

- Each patch must turn the file at its pull request's base into the file at its head, row for row, and each diff must start where its pull request forks from the one below it, or from the tour's base.
- Everything else a tour derives from the code is derived again and compared: focused excerpts and the gaps they say they leave, stats, unchanged files, documents, links, and defined names.
- A tour shows every file its pull requests change, so All files is all of them and a check can tell when one is left out. Only a submodule's change is exempt.
- Whether a file is binary comes from its commits alone: a NUL in its first 8000 bytes, or `.gitattributes` in the commit that turn its diff off. The user's own Git settings and working tree don't count, so every reader decides the same.
- A check comes out checked, not checked because the repository lacks some of the tour's commits, or mismatched, with what doesn't match.

## Considered Options

- Tours of references to code, resolved on reading: no patch to trust, but every reader would need the repository to open one, and opening would wait on it.
- Signing tours: a key on the author's machine shows who made a tour, not that it matches its commits.

## Consequences

- A tour of version 1 written before this rule can leave out files, and then can't pass a check.
- What a tour says about the code, and its screenshots, are its author's; a check covers only what comes from the commits.
- Where the stack starts is its author's to say, as commits alone can't tell. `tour-web`, which can ask GitHub, also checks that each open pull request's diff there starts where the tour's does.
