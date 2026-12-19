# Writing a walk for a pull request's description

A walk shows the screens a change touches in its pull request's description: each screenshot lettered beside every hotspot, above notes saying what each letter does and the screen it leads to. Anyone reads it there, and Laneway reads it back as a clickable walk, taking the notes as the description then stands. Its screenshots go only to the pull request.

1. **Capture the screens**, as [screens.md](screens.md) says, each screenshot as a PNG. With a tour, they're its `screens`. Without one, write them as `walk.json` where a `tour.json` would go, with only the fields `laneway-tour schema walk` prints, leaving out each screen's `requests` and `path`.
2. **Place each screen in the flow.** `col` is a screen's step down the flow, and `row` its place across that step, both from 0. The walk numbers screens by them: `1`, `2`, `3` down the main path, and `2.1`, `2.2` for the screens beside `2`.
3. **Write the walk.** Run `laneway-tour walk <tour.json or walk.json>`. It writes `walk/` beside the file: `walk.md`, and each screen's screenshot marked, named for its screen. Fix each problem it names and run it again.
4. **Look at each marked screenshot.** A letter sits beside its hotspot, clear of it, so the control's border and spacing show as captured. Done when every letter is beside the control its note in `walk.md` describes.
5. **Put it in the description.** `walk.md`'s content goes where the description shows the change working. Save the whole description as a file in `walk/`, so its `./<screen>.png` links find the screenshots, and attach each one: `gh pr create --body-file walk/<body file> --attach walk/<screen>.png`, or `gh pr edit <number>` with the same flags, repeating `--attach` for each screenshot. When `gh pr create --help` lists no `--attach`, give the user the folder to add them by hand.
6. **Read the description back** with `gh pr view <number> --json body --jq .body`. Done when every screen's caption sits above an uploaded image's address, with its notes under it.

## Editing a walk in a description

The description is the walk Laneway shows, so it survives an edit only in this shape. Each screen is three parts in order, and a screen ends at the first line after its notes that isn't one:

```markdown
**2 · Add an item**

Opened from the list's Add button.

![Add an item](https://github.com/user-attachments/assets/…)

- **A** Save → **1**
- **B** Choose an aisle
```

- **The caption** is a screen's number and title, alone on a bold line. Lines between it and the screenshot say how a user arrives.
- **The screenshot** holds each hotspot's area under its letter. A changed screen, hotspot or area needs the walk written and attached again.
- **Each note** is a letter drawn on the screenshot, what it does, and after `→` the number of the screen it leads to, if any. Reword a note or change where it leads in place, keeping its letter.
