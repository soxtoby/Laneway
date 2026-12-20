---
name: screenshot-walkthrough
description: Use when showing the app's screens a change touches in its pull request's description, as a walkthrough of marked screenshots, or when asked for a walkthrough of a pull request or a change's screens.
---

# Screenshot walkthrough

A walkthrough shows the screens a change touches in its pull request's description: each screenshot lettered beside every hotspot, above notes saying what each letter does and the screen it leads to. Anyone reads it there, and it keeps a shape Laneway can read back as a clickable walkthrough, taking the notes as the description then stands. Its screenshots go only to the pull request.

Below, `screenshot-walkthrough` means `node <this skill's folder>/screenshot-walkthrough.mjs`, which needs Node 20 or later. `screenshot-walkthrough --help` lists its commands.

Write `walkthrough.json` in a folder outside the repository, such as a temporary one, or one the user names, with screenshots in `screens/` beside it. Write only the fields `screenshot-walkthrough schema` prints.

When the change doesn't show in an app you can run here, say so, or what stopped the app running, in place of a walkthrough.

## Steps

1. **Capture the screens.** Run the app signed in as a test user, on test data: everyone who can read the pull request sees its screenshots. Save each as a PNG in `screens/`, and use that relative path for its screen's `image`, such as `screens/menu.png`. Use one window size and a device scale factor of 1, so an element's box on the page is its box in the image. Done when every screen the change touches is captured.
2. **Mark the hotspots.** Each clickable area that matters is a hotspot: its element's box in the image's pixels, a label saying what it does, and the screen it leads to, if any.
3. **Place each screen in the flow.** `col` is a screen's step down the flow, and `row` its place across that step, both from 0. The walkthrough numbers screens by them: `1`, `2`, `3` down the main path, and `2.1`, `2.2` for the screens beside `2`. A screen's `entry` says how a user arrives at it, and the overview's `walkIntro` how to follow the walkthrough, such as who to sign in as.
4. **Write the walkthrough.** Run `screenshot-walkthrough write <walkthrough.json>`. It writes `walkthrough/` beside the file: `walkthrough.md`, and each screen's screenshot marked, named for its screen. Fix each problem it names and run it again.
5. **Look at each marked screenshot.** A letter sits beside its hotspot, clear of it, so the control's border and spacing show as captured. The tool checks that a hotspot lies within its image, not that it covers the right element. Done when every letter is beside the control its note in `walkthrough.md` describes.
6. **Put it in the description.** `walkthrough.md`'s content goes where the description shows the change working. Save the whole description as a file in `walkthrough/`, so its `./<screen>.png` links find the screenshots, and attach each one: `gh pr create --body-file walkthrough/<body file> --attach walkthrough/<screen>.png`, or `gh pr edit <number>` with the same flags, repeating `--attach` for each screenshot. When `gh pr create --help` lists no `--attach`, give the user the folder to add them by hand.
7. **Read the description back** with `gh pr view <number> --json body --jq .body`. Done when every screen's caption sits above an uploaded image's address, with its notes under it.

## Editing a walkthrough in a description

The description is the walkthrough Laneway reads, so it survives an edit only in this shape. Each screen is three parts in order, and a screen ends at the first line after its notes that isn't one:

```markdown
**2 · Add an item**

Opened from the list's Add button.

![Add an item](https://github.com/user-attachments/assets/…)

- **A** Save → **1**
- **B** Choose an aisle
```

- **The caption** is a screen's number and title, alone on a bold line. Lines between it and the screenshot say how a user arrives.
- **The screenshot** holds each hotspot's area under its letter. A changed screen, hotspot or area needs the walkthrough written and attached again.
- **Each note** is a letter drawn on the screenshot, what it does, and after `→` the number of the screen it leads to, if any. Reword a note or change where it leads in place, keeping its letter.
