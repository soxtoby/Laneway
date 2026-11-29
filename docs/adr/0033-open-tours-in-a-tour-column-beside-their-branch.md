# Open tours in a Tour Column beside their branch

Where the Tour Column opens, and finding the branch it opens beside, are superseded by [ADR 0038](0038-open-a-tour-in-a-column-of-its-own.md). The rest stands.

The desktop app opens a [Tour](../../GLOSSARY.md) the reader chooses with **Open tour…** in the Command Lens, in a [Tour Column](../../GLOSSARY.md) beside the Workspace Column of the branch that holds the tour's top pull request. It hosts the [tour viewer](0032-read-tours-in-one-viewer-on-diff-view.md) as an auxiliary column, so it maximizes, closes, and ends with Laneway as a diff column does.

- The branch is the one at the head the tour shows, else one with the head's name, else one that holds the head; a tour no branch here holds the top of is refused.
- A pull request whose branch has moved on or been rewritten since the tour says so beside its chip, offering a comparison from the tour's head to the branch.
- Lines a focused diff hides are read from the tour's own commits in this repository, never from the worktree.
- Main reads the chosen `tour.json` and, by the tour's ID, only the screenshots in its `screens` folder; the renderer never names a path.
- A file's tools are the repository's File Scripts, run in the column's worktree at the line shown.
- J, K, and Escape act only while focus is in the column.

## Considered Options

- Finding tours by themselves, such as in the repository or beside a pull request: the reader asked for opening one on request only.
- A Workspace Column of its own: tours aren't saved with the workspace, and beside its branch it can share a maximized row with that branch.
- Opening a tour's files in Laneway's own diff columns: deferred; the viewer's diffs show the pull request as the tour does.

## Consequences

- Tours aren't kept across restarts, nor in Workspace State.
- A tour of a branch the Branch Graph leaves out, such as someone else's remote branch, turns on showing every branch, which that branch's column needs.
- A tour whose commits were never fetched here can't show its hidden lines; each diff says why.
