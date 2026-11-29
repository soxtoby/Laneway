---
name: laneway-tour
description: Use when writing a Laneway tour of a pull request or a stack of them, a guided review with stops, focused diffs, and screenshots, at pull request creation or for an existing pull request.
---

# Laneway tour

A tour walks a reviewer through a pull request or a stack of them. It has an overview, stops grouped in tiers (each with focused diffs and decisions), screenshots of the app, and a map of the code. You write the judgement in a tour source. The tool beside this file resolves everything else from Git (patches, focused excerpts, the names a reviewer can follow) and checks the source against the commits.

Below, `laneway-tour` means `node <this skill's folder>/laneway-tour.mjs`, which needs Node 20 or later and Git. `laneway-tour --help` lists its commands.

Write the source as `tour-source.json` in `laneway-tours/<repository>/<top branch>/` under the user's home folder, with `/` in a branch name as `-`, unless the user names another place. Its screenshots go beside it.

## Steps

1. **Read the change.**
    - Find the stack: what it's built on, such as `origin/main`, and each pull request from the bottom up, with its number, title, and head. Name refs that hold each pull request's latest commits: the author's branches at pull request creation, `origin/<branch>` once you've fetched someone else's. For an existing pull request, fetch its branches first; `gh pr view` gives its description and comments.
    - Read each pull request's description, its issue, any decision record it adds, and its whole diff from where it forks from the one below: `git -c core.quotePath=false diff <below>...<head>`.
    - Check that each pull request sits on the latest commit of the one below (`git merge-base --is-ancestor <below> <head>`). One that doesn't is behind: say so in its `note`, such as "Behind #11: it forks from #11's first commit", and weigh it in the merge risk.

    Done when you can say, for every changed file, what it does differently now.

2. **Read the source's reference.** `laneway-tour schema` prints the JSON Schema of a tour source with every field described. It's the reference for fields; this skill is the reference for what to put in them.

3. **Map the code.**
    - Lanes run top to bottom in the order a request flows through this codebase, such as Pages, Components, Loaders, API routes, Commands, Rules & data. When nothing in the change calls anything else, lanes are the areas it touches, and the map has no edges.
    - Each node is a file in its lane, numbered by `row` along it from 0, with a summary of what it does now. Edges show what calls what. A seam marks where the client ends and the server begins, when the stack crosses it.
    - A tour shows every file its pull requests change, as that pull request's. Each changed file is a node, an `otherFiles` entry with a note such as "Tests for rounding", or a document, with its pull request's number. A file two pull requests change is a node for each. A deleted file is a node like any other, summarised by what's gone. `check` names any file a pull request changes that the tour doesn't show.

4. **Choose stops and tiers.** A stop is one part of the change a reviewer reads in one sitting. Its tier says how to read it:
    - **Look closely** (`look`): where a mistake would cost most, or the change is subtle.
    - **Core** (`core`): the main behaviour.
    - **Supporting** (`supporting`): tests, wiring, and configuration.

    Each stop's key files show their diffs, focused on the lines a reviewer must read, with the rest behind "lines hidden". Its other files collapse to a name and a note. Each stop has a why; give it points and decisions where they help, as [Writing a tour](#writing-a-tour) says.

5. **Write the title and overview.** The title names the stack's outcome. The overview gives its goal (for a stack of unrelated changes, each one's), its merge risk, and its issue. Decision records the stack adds show whole on the overview, as `documents`.

6. **Capture the app**, when the change shows in an app the user can run here:
    - Run it signed in as a test user, on test data. Everyone who can read the tour sees its screenshots, for as long as the tour is kept.
    - Screenshot each screen the change touches as PNG or JPEG, at one window size and a device scale factor of 1, so an element's box on the page is its box in the image.
    - Mark each clickable area that matters as a hotspot, in the image's pixels, labelled, with the screen it leads to. `check` confirms a hotspot lies within its image, not that it covers the right element, so look at each.
    - Give each screen its place in the flow, the requests it makes, and the code map nodes it runs. Set the walk's first screen, and how to follow it, such as who to sign in as.

    Leave screens out when there's no app to run, or nothing on screen changed.

7. **Check until clean**: `laneway-tour check <tour-source.json> --repo <repository>`. Each problem names where it is. Fix it and run again until it reports no problems.

8. **Build and verify**: `laneway-tour build <tour-source.json> --repo <repository>` writes the tour to `tour-source.tour/`: `tour.json` and its screenshots. `laneway-tour verify <tour folder> --repo <repository>` checks the tour against its commits. Done when it says the tour matches its commits.

9. **Open it.** In Laneway, with the repository open, choose **Open tour…** in the Command Lens and pick the tour's `tour.json`: it opens beside the branch of its top pull request. Read it through once as the reviewer will, then tell the user where it is.

10. **Publish when the user asks**, and only then: `publish` sends the tour, with its patches, code excerpts, and screenshots, to a tour-web instance. `laneway-tour publish <tour folder> --to <instance address>` needs the tour to link to its repository on GitHub, which `build` takes from the `origin` remote, or from `--web https://github.com/<owner>/<name>`; `build` says when it found no link. The first time, `publish` prints a code for the user to enter at GitHub, and waits up to 15 minutes. Give the user the address it prints, for the pull request's description.

## Writing a tour

- **Behaviour first.** Say what changed for the user or the system, then the code where the code is the point: "Totals round to the cent", before "`total` calls `round`".
- **What changed leads.** A summary or note for a file leads with how it behaves now that's new; what stayed the same comes after, if at all.
- **Decisions.** One for each choice in the change a reviewer might question, as the choice, its rationale, and its trade-off. Take the rationale from the pull request, its issue, or a decision record. When none states it, give the rationale the code shows and set `inferred`, which shows it as "Not stated in the PR"; when the code shows none, leave the decision out.

    ```json
    { "choice": "Restock flour first", "why": "It runs out soonest.", "tradeoff": "Sugar waits a day.", "inferred": true }
    ```

- **Merge risk.** `Low`, `Medium`, or `High`, then why, judged by how far the change reaches and how cleanly it reverts: "Low: nothing persists, and reverting removes it."
- **Issue.** `<keyword> <issue>`: `Fixes` for a bug it resolves, `Completes` for other work it finishes, `Part of` for some of it, `Related to` for work it bears on. Leave it out when there's no issue.
- **Focus.** A key file's focus picks the changed lines and what a reviewer needs beside them to follow them; `"changes"` alone is a fine start. Unchanged files on the map show only the lines the change relies on.
- **Short.** A why is two or three sentences; a point, a note, or a summary is one.

A tour copies its diffs. When a diff holds a secret, stop and tell the user before writing the tour.
