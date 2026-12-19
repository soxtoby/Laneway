# Edit and read one tour file

Publishing is superseded by [ADR 0043](0043-share-a-changes-screens-in-its-pull-request-and-keep-tours-local.md). The format stands, as what the desktop app's agent writes and its tool builds.

Version 2 of a [Tour](../../GLOSSARY.md) keeps the author's fields in the same `tour.json` the reader opens. This supersedes the separate source and build folders in [ADR 0031](0031-resolve-tours-from-git-into-versioned-data.md). The author can rebuild a tour without keeping a second copy of the explanations or screenshots.

- Building replaces `resolved` in place. Screenshots stay in `screens/` beside the file.
- Generated arrays follow the authored arrays in order. Readers check their lengths, file references and a hash of the authored fields before combining them. The hash catches accidental edits between builds. It depends on the schema's key order and normalization, so changing either requires a format version change.
- Viewing, [verification against Git](0035-check-a-tour-against-its-commits-wherever-its-read.md), publishing and explicit exports use the version 1 snapshot. Existing tours and hosted viewers keep working. Legacy sources still build separately.
