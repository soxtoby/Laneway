# Open a tour in a column of its own

Opening a tour from a folder with **Open tour…**, and placing it by its branches, are superseded by [ADR 0043](0043-share-a-changes-screens-in-its-pull-request-and-keep-tours-local.md): a Tour Column opens only from a diff, beside that diff's column. The rest stands.

The desktop app opens a [Tour](../../GLOSSARY.md) in a [Tour Column](../../GLOSSARY.md) of its own, tied to no Workspace Column. It opens after the column of the highest of its branches that has one open, else after every column, and has a tab among the columns'. This supersedes where [ADR 0033](0033-open-tours-in-a-tour-column-beside-their-branch.md) put it. The branch's column added little and cost the tour its room:

- Collapsing that column hid the tour, and maximizing kept the column at full width beside it.
- A tour that no branch here held at its top was refused, though hidden lines and the check need only the tour's commits.
- A tour of a branch the Branch Graph left out turned on showing every branch, just to give that branch a column.

What the column did provide comes from the repository instead:

- File Scripts run in the worktree that has the tour's highest checked-out branch, else the Main Worktree.
- **Compare** opens its comparison as any Branch Comparison Column opens.

## Considered Options

- Collapsing the branch's column while keeping the tour: it fixes the room but keeps the refusal and the Branch Graph change.
- Saving the column in Workspace State: tours stay open only until Laneway quits, as before.

## Consequences

- A Tour Column and a Workspace Column don't both fill the row's view: maximizing one restores the other.
- A Tour Column stays after the column it opened beside while that column is open, and moves after every column once it closes.
- A tour opened again shows the column already showing it; closing its repository ends its tours.
