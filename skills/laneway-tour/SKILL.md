---
name: laneway-tour
description: Use when writing a Laneway tour of a pull request, a branch, or a stack of them, before or after its pull request exists, or a walk through an app's screens for a pull request's description.
---

# Laneway tour

A tour walks a reviewer through a pull request, a branch without one yet, or a stack of them. It has an overview, stops grouped in tiers (each with focused diffs and decisions), screenshots of the app, and a map of the code. Write the explanations in `tour.json`. The tool beside this file adds patches, focused excerpts and names from Git and checks the tour against its commits.

For a walk alone, which shows the app's screens in a pull request's description without a tour, follow [walk.md](walk.md) in place of the steps below.

Below, `laneway-tour` means `node <this skill's folder>/laneway-tour.mjs`, which needs Node 20 or later and Git. `laneway-tour --help` lists its commands.

Write `tour.json` in `laneway-tours/<repository folder's name>/<top branch>/` under the user's home folder, replacing `/` in the branch name with `-`. Use a folder the user names instead. Put screenshots in `screens/` beside the file. Write only the fields from `laneway-tour schema`. On edits, leave `resolved` to the build and rebuild before handing over the tour.

## Steps

1. **Read the change.**
    - When the user asked you to open the pull request too, push its branch and open it first, so the tour has its number.
    - Find the stack: what it's built on, such as `origin/main`, and each entry from the bottom up, with its title and head, and its number when it's a pull request. A branch without a pull request has no number: the tour names it by its head, so its head is the branch, such as `pantry` or `origin/pantry`, and its title says what it does, as its latest commit's subject may. Name refs that hold each entry's latest commits: the author's own branches, or `origin/<branch>` once you've fetched someone else's. For an existing pull request, fetch its branches first; `gh pr view` gives its description and comments, and without `gh`, ask the user for them.
    - Read each pull request's description, its issue, any decision record each entry adds, and each entry's whole diff from where it forks from the one below, as the tour shows it: `git -c core.quotePath=false diff <below>...<head>`. The three dots matter: the diff starts where the entry forks, so it shows only that entry's changes.
    - Check that each entry sits on the latest commit of the one below (`git merge-base --is-ancestor <below> <head>`). One that doesn't is behind, forking at `git merge-base <below> <head>`: say so in its `note`, such as "Behind #11: it forks from #11's first commit", and weigh it in the merge risk.

    Done when you can say, for every changed file, what it does differently now.

2. **Read the fields**. Run `laneway-tour schema` for the JSON Schema describing the fields to write in `tour.json`.

3. **Map the code.**
    - Lanes run top to bottom in the order a request flows through this codebase, such as Pages, Components, Loaders, API routes, Commands, Rules & data. When nothing in the change calls anything else, lanes are the areas it touches, and the map has no edges.
    - Each node is a file in its lane, numbered by `row` along it from 0, with a summary of what it does now. Edges show what calls what. A seam marks where the client ends and the server begins, when the stack crosses it.
    - A file belongs to the stack entry that changes it. A file two entries change is a node for each, labelled apart, such as `pantry.ts (restock)`. A deleted file is a node summarised by what's gone. Files that need no explaining, such as tests or generated code, are `otherFiles` entries with a note, such as "Tests for rounding".
    - Paths are as Git stores them, in UTF-8, as `core.quotePath=false` shows them: `src/crème.ts`.

    Done when every file each entry changes is a node, an `otherFiles` entry, or a document, whose `pr` names that entry: its number, or its head for a branch without a pull request.

4. **Choose stops and tiers.** A stop is one part of the change a reviewer reads in one sitting. Its tier says how to read it:
    - **Look closely** (`look`): where a mistake would cost most, or the change is subtle.
    - **Core** (`core`): the main behaviour.
    - **Supporting** (`supporting`): tests, wiring, and configuration.

    Each stop's key files show their diffs, focused on their skeleton. Its other files collapse to a name and a note. Each stop has a why; give it points and decisions where they help, as [Writing a tour](#writing-a-tour) says. List stops in the order to read them; the viewer groups them by tier.

    Done when every changed node is in a stop.

5. **Write the title and overview.** The title names the stack's outcome. The overview gives its goal (for a stack of unrelated changes, each one's), its merge risk, and its issue. List the decision records the stack adds or changes as `documents`; the overview shows each one's diff, rendered.

6. **Capture the app** when the change shows in an app the user can run here, as [screens.md](screens.md) says. Otherwise leave screens out and say why in the overview's `noScreens`, which the reader sees in place of the walk: that the change doesn't show in an app, or what stopped the app running here.

7. **Check until clean**. Run `laneway-tour check <tour.json> --repo <repository>`. Each problem names where it is. Fix it and run again until it reports no problems.

8. **Build and verify**. Run `laneway-tour build <tour.json> --repo <repository>` to replace the `resolved` section in that file. A note that it links to no web pages is fine for a repository outside GitHub. Run `laneway-tour verify <tour folder> --repo <repository>` on the folder containing that same file. Done when it says the tour matches its commits and each key file's `focus.lines` holds about 20 lines at most.

9. **Hand it over.** Tell the user where the tour is, and that **Open tour…** in Laneway's Command Lens opens its `tour.json` in a column of its own.

10. **Publish when the user asks**, and only then, as [publish.md](publish.md) says: publishing sends the tour's code and screenshots to a server.

11. **Put the walk in the pull request's description when the user asks**, as [walk.md](walk.md) says, from its third step: it shows the tour's screens there without publishing.

## Writing a tour

- **Behaviour first.** Say what changed for the user or the system, then the code where the code is the point: "Totals round to the cent", before "`total` calls `round`".
- **What changed leads.** A summary or note for a file leads with how it behaves now that's new; what stayed the same comes after, if at all.
- **Decisions.** One for each choice in the change a reviewer might question, as the choice, its rationale, and its trade-off. Take the rationale from the pull request, its issue, a decision record, or the user. When none states it, give the rationale the repository shows and set `inferred`, which shows it as "Not stated in the PR"; when the repository shows none, leave the decision out.

    ```json
    { "choice": "Delete `oldHelper`", "why": "Nothing in the repository calls it.", "tradeoff": "Code elsewhere that did breaks.", "inferred": true }
    ```

- **Merge risk.** `Low`, `Medium`, or `High`, then why, judged by how far the change reaches and how cleanly it reverts: "Low: nothing persists, and reverting removes it."
- **Issue.** `<keyword> <issue>`: `Fixes` for a bug it resolves, `Completes` for other work it finishes, `Part of` for some of it, `Related to` for work it bears on. Leave it out when there's no issue.
- **Focus.** A key file's focus is the change's skeleton: the signatures and interfaces other files use, the conditions that decide its behaviour, and the calls that carry it out, each as an anchor: `["export function restock", "if (shelf.count < shelf.minimum)", "orders.place("]`. Function bodies stay behind "lines hidden", a click away. `"changes"` suits a change of a few lines. An unchanged file on the map shows only the lines the change relies on. Check `resolved.nodes[i].focus.lines` for the node at index `i`, or `resolved.stops[i][nodeId].focus.lines` for a stop's override.
- **Short.** A why is one or two sentences; a point, a note, or a summary is one. Where behaviour turns on conditions, give its logic as a few lines of pseudo-code in a fenced block after the why, in place of a point per condition:

    ```json
    { "why": "Shelves restock themselves as they run low.\n\n```\nrestock(shelf):\n    if shelf.count < shelf.minimum:\n        order(shelf.item, shelf.minimum - shelf.count)\n```" }
    ```

A tour copies its diffs. When a diff holds a secret, stop and tell the user before writing the tour.
