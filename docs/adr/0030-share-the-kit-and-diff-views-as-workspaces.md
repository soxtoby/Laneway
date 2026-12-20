# Share the kit and diff views as workspaces

Superseded by [ADR 0044](0044-keep-the-renderer-in-modules-by-feature.md): no other page shows Laneway's views, so both workspaces are modules of the renderer.

Laneway Tours show diffs outside the desktop app's window: in a viewer the desktop app opens and a web page hosts. So what the renderer shares moves into two workspaces that import nothing of Electron's or the desktop app's.

- `ui` holds React Aria's kit, Laneway's theme, its icons, and its generic controls. Every page built to [the renderer conventions](../renderer.md) needs them.
- `diff-view` holds Pierre's diff rendering and highlighting, the Image Diff and Rendered Markdown Diff, a diff's controls, and a list of diffs' mechanics: drawing files near the view, gliding to a chosen file, and marking the file at the top.
- `diff-view` reads through a controller interface that the desktop's inspection controller already satisfies. The desktop passes that same object, so its memoized lists stay memoized.
- The desktop app keeps what only it does: reading over IPC, moving and discarding chosen lines, a Working Changes diff's sides, File Scripts, and a diff column's header and menus.
- A lint rule stops both workspaces importing Electron or desktop code, or reaching the IPC bridge.
- Tours add `tour`, for the format, its command line tool, and the viewer, and later `tour-web`, for hosting; each gets its own ADR.

## Considered Options

- The kit inside `diff-view`: `diff-view` would own every page's controls, not just its diffs.
- The kit left in the desktop app: a tour viewer would copy its tooltip and hint, and depend on the page loading the kit's stylesheets.
- The whole diff column in `diff-view`: its header, menus, and scripts are the desktop app's.

## Consequences

- A page imports `diff-view`'s stylesheet after its own, rather than its components importing it, so its rules keep their place in the cascade.
- The React Compiler compiles both workspaces' components in development, tests, and builds, as it does the desktop renderer's.
