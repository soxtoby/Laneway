# Let a tour's stack hold branches without pull requests

A [Tour](../../GLOSSARY.md) can be of work before its pull request exists, such as an author's own branch or a stack of them. A stack entry's number is optional: one without is a branch, named by its head wherever the tour names an entry, in its source's `pr` fields and its tour's file keys.

- It shows its branch's name where a pull request shows its number, and links nowhere.
- The desktop app finds its branch as it finds any other ([ADR 0033](0033-open-tours-in-a-tour-column-beside-their-branch.md)), and the check treats it as any other entry ([ADR 0035](0035-check-a-tour-against-its-commits-wherever-its-read.md)).
- `tour-web` never looks it up on GitHub, so it has no status there and no base to compare. A tour's retention follows its pull requests, and one with none is kept 30 days after it's published ([ADR 0034](0034-host-tours-on-azure-for-whoever-can-read-their-repository.md)).
- Version 1 of the format widens in place: no release has read it, and every tour written before stays valid.

## Considered Options

- Opening a pull request before the tour: an author couldn't tour their own work before showing it to anyone.
- A made-up number: it would link to, and be looked up as, someone else's pull request.

## Consequences

- Its head must name a branch: a commit, `HEAD`, or a name that's all digits or `unchanged` would collide with a number or a file key, or show as no name at all.
- Where a branch entry's diff starts is its author's to say, as nothing on GitHub anchors it.
