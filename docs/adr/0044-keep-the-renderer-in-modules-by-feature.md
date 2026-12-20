# Keep the renderer in the desktop app, in modules by feature

Only the desktop app draws Laneway's views now that tours aren't hosted ([ADR 0043](0043-share-a-changes-screens-in-its-pull-request-and-keep-tours-local.md)), so the `ui`, `diff-view` and `tour` workspaces fold back into it, and the renderer's code is one folder per feature instead of one flat folder named for its framework. This supersedes [ADR 0030](0030-share-the-kit-and-diff-views-as-workspaces.md), and the "any page can host it" part of [ADR 0032](0032-read-tours-in-one-viewer-on-diff-view.md).

- Each module names the files other modules may import, and a lint rule refuses the rest, so a module's interface is a list that can shrink.
- `state`, `ui`, `diffs` and `workspace`, the model of a repository's open columns, are built on by features and import none. `ui`, `diffs` and the tour viewer still read only what they're given: no Electron, no IPC.
- The tour format and its two tools sit outside the renderer and import nothing of Electron's, React's or the renderer's, so they still bundle to plain Node.
- The lists start as what modules import of each other today. Narrowing them, module by module, is the work that follows.

## Considered Options

- Keeping the workspaces: three packages and their export maps to keep for one consumer.
- An entry file per module that re-exports its interface: controllers are framework-free and tested without a DOM, and one entry would load a module's views with them; modules also import each other in cycles today.
- `markdown-diff` folded in too: it imports nothing of Laneway's so it can become a library ([ADR 0028](0028-diff-rendered-markdown-with-an-extractable-engine.md)).

## Consequences

- Stylesheets bundle in the order modules import them, which sorting imports by path can change, so the page's entry names them in order.
