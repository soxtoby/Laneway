# Read tours in one viewer on diff-view

The viewer is now a part of the renderer's `tours` module, hosted only by the Tour Column ([ADR 0044](0044-keep-the-renderer-in-modules-by-feature.md)). How it's built and what it reads through still stand.

A tour is read in one React viewer, in the `tour` workspace, that any page can host: a page of its own beside a tour's folder now, the desktop app next, and a hosted page later. It draws diffs with `diff-view` and its controls with `ui`, so a tour's diffs look and behave as Laneway's own.

- It follows [the renderer conventions](../renderer.md): a framework-free controller holds where the reader is, views read its snapshot, colours come from the theme, and the page keeps the desktop app's strict CSP.
- A focused diff's gaps, the focused lines' marks in the whole diff, and names linked to their definitions are options of `diff-view`'s diff lines, which the desktop app leaves off.
- A gap is the tour's own element, shown in the diff through a slot, so the page's stylesheets reach it.
- A host gives the viewer the tour and where its screenshots are; reading the repository, the web, or the desktop app's IPC is the host's business.

## Considered Options

- Porting the prototype's page as it was: it inlined its diff renderer into every tour, and its diffs and controls would drift from Laneway's.
- Pierre's own file components, as the prototype used: they bring a second way of drawing diffs, without diff-view's drawing near the view or its highlighting.

## Consequences

- Pages scroll inside the viewer's middle column, because diff-view draws only lines near the view of the element that scrolls them.
- A definition is matched by name and place: versions of one file in two pull requests are one place, read in the reader's own pull request where it can be.
