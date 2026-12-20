# Writing a tour

A tour walks a reviewer through a change. It has an overview, stops grouped in tiers (each with focused diffs and decisions), screenshots of the app, and a map of the code. Write the explanations in `tour/tour.json`. The tour tool adds patches, focused excerpts and names from Git and checks the tour against its commits.

Below, `tour-tool` means `node tools/tour-tool.mjs`, which needs Node 20 or later and Git. `tour-tool --help` lists its commands.

The change is in `project/`: one branch, checked out there, against `tour-base`. The tour's `base` is `tour-base`, and its `stack` is that one entry, with a title saying what the change does and the branch as its `head`. It has no pull request, so it has no number, and the tour names it by its head in each `pr` field.

Put screenshots in `tour/screens/`. Write only the fields from `tour-tool schema`. On edits, leave `resolved` to the build and rebuild before you finish.

## Steps

1. **Read the change.** Read any decision record it adds, and its whole diff as the tour shows it: `git -c core.quotePath=false diff tour-base...<branch>` in `project/`.

    Done when you can say, for every changed file, what it does differently now.

2. **Read the fields**. Run `tour-tool schema` for the JSON Schema describing the fields to write in `tour.json`.

3. **Map the code.**
    - Lanes run top to bottom in the order a request flows through this codebase, such as Pages, Components, Loaders, API routes, Commands, Rules & data. When nothing in the change calls anything else, lanes are the areas it touches, and the map has no edges.
    - Each node is a file in its lane, numbered by `row` along it from 0, with a summary of what it does now. Edges show what calls what. A seam marks where the client ends and the server begins, when the change crosses it.
    - A deleted file is a node summarised by what's gone. Files that need no explaining, such as tests or generated code, are `otherFiles` entries with a note, such as "Tests for rounding".
    - Paths are as Git stores them, in UTF-8, as `core.quotePath=false` shows them: `src/crème.ts`.

    Done when every changed file is a node, an `otherFiles` entry, or a document, whose `pr` is the branch.

4. **Choose stops and tiers.** A stop is one part of the change a reviewer reads in one sitting. Its tier says how to read it:
    - **Look closely** (`look`): where a mistake would cost most, or the change is subtle.
    - **Core** (`core`): the main behaviour.
    - **Supporting** (`supporting`): tests, wiring, and configuration.

    Each stop's key files show their diffs, focused on their skeleton. Its other files collapse to a name and a note. Each stop has a why; give it points and decisions where they help, as [Writing well](#writing-well) says. List stops in the order to read them; the viewer groups them by tier.

    Done when every changed node is in a stop.

5. **Write the title and overview.** The title names the change's outcome. The overview gives its goal (for unrelated changes, each one's), its merge risk, and its issue. List the decision records the change adds or changes as `documents`; the overview shows each one's diff, rendered.

6. **Capture the app** when the change shows in an app you can run here, as `skills/screenshot-walkthrough/SKILL.md` says, up to looking at each marked screenshot:
    - Write its screens in `tour/tour.json`, as the tour's `screens`, in place of a `walkthrough.json`, with screenshots in `tour/screens/`.
    - Give each screen the fields a tour adds: its `short` name, the `requests` it makes, and as `path` the code map nodes it runs. Set the walkthrough's first screen as the overview's `walkStart`.
    - Run the skill's `write` command on `tour/tour.json`, which writes `tour/walkthrough/`.
    - Stop there. Nothing here has a pull request, so the walkthrough goes into no description.

    Otherwise leave screens out and say why in the overview's `noScreens`, which the reader sees in place of the walkthrough: that the change doesn't show in an app, or what stopped the app running here.

7. **Check until clean**. Run `tour-tool check tour/tour.json --repo project --no-web`. Each problem names where it is. Fix it and run again until it reports no problems.

8. **Build and verify**. Run `tour-tool build tour/tour.json --repo project --no-web` to replace the `resolved` section in that file. Run `tour-tool verify tour --repo project`. Done when it says the tour matches its commits and each key file's `focus.lines` holds about 20 lines at most. When screens changed after their walkthrough was written, write the walkthrough again.

## Writing well

- **Behaviour first.** Say what changed for the user or the system, then the code where the code is the point: "Totals round to the cent", before "`total` calls `round`".
- **What changed leads.** A summary or note for a file leads with how it behaves now that's new; what stayed the same comes after, if at all.
- **Decisions.** One for each choice in the change a reviewer might question, as the choice, its rationale, and its trade-off. Take the rationale from a decision record or the code's own comments. When none states it, give the rationale the repository shows and set `inferred`, which shows it as "Not stated in the PR"; when the repository shows none, leave the decision out.

    ```json
    { "choice": "Delete `oldHelper`", "why": "Nothing in the repository calls it.", "tradeoff": "Code elsewhere that did breaks.", "inferred": true }
    ```

- **Merge risk.** `Low`, `Medium`, or `High`, then why, judged by how far the change reaches and how cleanly it reverts: "Low: nothing persists, and reverting removes it."
- **Issue.** `<keyword> <issue>`: `Fixes` for a bug it resolves, `Completes` for other work it finishes, `Part of` for some of it, `Related to` for work it bears on. Leave it out when the change names no issue.
- **Focus.** A key file's focus is the change's skeleton: the signatures and interfaces other files use, the conditions that decide its behaviour, and the calls that carry it out, each as an anchor: `["export function restock", "if (shelf.count < shelf.minimum)", "orders.place("]`. Function bodies stay behind "lines hidden", a click away. `"changes"` suits a change of a few lines. An unchanged file on the map shows only the lines the change relies on. Check `resolved.nodes[i].focus.lines` for the node at index `i`, or `resolved.stops[i][nodeId].focus.lines` for a stop's override.
- **Short.** A why is one or two sentences; a point, a note, or a summary is one. Where behaviour turns on conditions, give its logic as a few lines of pseudo-code in a fenced block after the why, in place of a point per condition:

    ```json
    { "why": "Shelves restock themselves as they run low.\n\n```\nrestock(shelf):\n    if shelf.count < shelf.minimum:\n        order(shelf.item, shelf.minimum - shelf.count)\n```" }
    ```

A tour copies its diffs. When a diff holds a secret, stop and say so in place of writing the tour.
