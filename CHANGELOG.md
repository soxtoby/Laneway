# Changelog

## Unreleased

### Added

- Listen to a changed audio file in its diff, with a player each for the old and new versions. MP3, WAV, Ogg, Opus, FLAC, M4A, AAC, and WebM audio play, including files in Git LFS.

- Snooze repositories from the sidebar, or let Laneway snooze them after a week of inactivity. Change the interval or choose **Never** in **Settings → Repositories**. The moon button shows how many are tucked away. Click it or use the Command Lens to browse them. Local work wakes them.

- Delete a remote branch from the Branch Graph without deleting your local branch. Laneway asks first and warns when it finds commits by other people.

- Review GitHub pull requests in Laneway. Use **Comment** to start a conversation. Review comments appear together under each review. Hover over a clipped comment for a preview or click to reply in the diff, even on unchanged files. Enter adds a line and Ctrl+Enter sends. Conversation replies include Linear's marker when available. Click a line number to draft a comment on the original patch, even when ignoring whitespace or viewing whole files. Drafts survive base branch updates that leave the diff unchanged. Choose **Review** to submit comments with a message, approve, or request changes.

- Sign in to GitHub in **Settings → Accounts** to see a repository's pull requests. **Show Pull Requests**, beside the Branch Graph's toggle, lists them with a search and filters for author and status, starting with open pull requests from everyone but you. Double-click one to open a column with its description, its comments, and the files it changes, which open as diffs like any column's; its header opens the pull request on GitHub. Collapsible sections in descriptions and comments fold and open as they do on GitHub. A comment that replies to another shows under it, when it was written as a reply in Linear or opens by mentioning the person it answers. A comment on a line of a file is a single line, and pressing it opens that line in the diff column with the comment and its replies beneath it. The diff column shows every such comment under its line, folded to a single line so you can skim them between the code: press one to read it, or step through them with N and P. Resolved comments are dimmed, and one whose line has changed since it was written sits above its file's lines. Pictures attached to a description or a comment show, a private repository's included. Authors show their GitHub pictures beside their names, and a commit by someone GitHub knows shows their picture in place of their initials. A branch with a pull request shows it in the Branch Graph and in its column's header, and either opens the pull request's column. Laneway offers the sign-in once each time it runs when a repository is on GitHub, until you choose **Don't ask again**.

- Press a picture in rendered Markdown, such as one in a pull request's comment, to see it on its own at full size. A picture too large for the window is fitted to it: press it to see every pixel where you pressed, and scroll; press again to fit it. The left and right arrow keys, and the buttons at the window's sides, show the picture before and after it: in a pull request, through every picture in its description and comments.

- Markdown `diff` and `patch` fences show added and removed lines, with syntax highlighting from patch filenames or a hint such as `diff ts`.

- Render Mermaid flowcharts, state, sequence, class and ER diagrams in Markdown diffs. Hover or focus a node to trace its connections.

- As you scroll through a code diff, the first lines of enclosing classes, functions, and conditions stay pinned above the code, even when unchanged and folded away. Click a header to jump to its line.

- **Open or generate tour** in a diff column opens a guided review with screenshots, focused diffs and a code map. A tour without screenshots says why on its overview. While a tour generates, a small card shows what the agent is thinking and saying, which you can hide, and **Cancel** stops it. The agent approves its own tool use in Claude's Auto mode or Codex's Auto review, so Laneway asks you only about requests the agent passes on. Laneway reopens the saved tour for the same diff, even after a restart. Use **Regenerate tour** to replace it. A tour stays on this computer. Choose your model in **Settings → Tours**.
- Choose Codex or Claude Code in **Settings → AI** to generate a commit message when you leave both fields blank. Pick a model and thinking level from your provider and optionally add a custom prompt. For large changes, Laneway sends a file summary and prioritizes handwritten changes over generated files and lockfiles.
- From a commit’s menu, **Drop commit** removes it and replays later commits, **Revert commit** adds a new commit that undoes its changes, and **Merge with previous commit** combines both changes and messages. All three support Undo. A file’s menu in a commit does the same for that file, or for every file you’ve selected: **Revert changes** adds a commit that undoes just their changes, and **Drop from commit** takes them out of the commit, keeping its other changes.
- Find text across a diff column with Ctrl+F, starting in the current file and wrapping through the column. Enter or F3 finds the next match; Shift reverses direction. Ctrl+G goes to a line in the current file, using new-line numbers in unified view and the focused side in split view (new when ambiguous).
- Alpha installs receive automatic nightly updates when the default branch changes. Nightly releases include their source commit and the accumulated Unreleased notes.
- Choose **Check out detached** on a remote-only branch in the Branch Graph to check out its tip in the Main Worktree. The chevron lets you choose another worktree or create one. Commit menus also offer detached checkout in their column’s worktree. The Undo notice names the remote branch or commit subject.
- Compare branches, tags, or commits from their menus or with **Compare refs…** in the Command Lens. The picker suggests refs from your open columns. Swap sides in the comparison header and include either branch’s Working Changes.
- Hover a branch's ↑↓ badge in the Branch Graph to see what it counts: commits not yet published to its upstream, and commits on its upstream not yet pulled.
- Discard all of a worktree's Working Changes, staged or not, untracked files included, with **Discard Working Changes** at the end of the menu beside **Commit…**. Undo or Ctrl+Z brings them all back while the notice shows.
- A dot on a repository's icon in the sidebar shows that one of its worktrees has Working Changes. It's amber until you open the repository, then grey, and turns amber again if they change after you switch away. It stays grey when Laneway restarts, unless they changed while it was closed. Hover the repository to see how many of its worktrees have them.
- Run a script automatically in each new worktree, such as one that installs packages: tick **Run in each new worktree** when you create or configure it. Several run one after another, in the script menu's order.
- Save a script for every repository, such as one that opens your editor or a terminal: tick **Available in every repository** when you create or configure it. The script menu lists these above the repository's own scripts.
- A tour opens in a column of its own beside its diff's column, with a tab at the top of the window. You can maximize it. Its header shows the tour's title and its change's files and lines changed. Resize its list of steps, the step you're reading, and the map of where you are, or narrow one to a strip; collapse the list of steps, or fill the tour with the step or the map. On the map, the calls to and from the file you're reading stand out. The map wraps a busy layer of files onto more rows, and folds the files outside the step into a count you can open. Each file's diff has the same controls as a diff column's: side by side, wrapping, whitespace, picture comparisons, and rendered Markdown, and its header stays in view as you scroll through it. The overview shows a decision record the tour includes as its rendered diff. A file's script button runs your file scripts on it at the line the tour shows. The tour is checked against its commits in your repository, and says if it doesn't match them.
- Show a change's screens in its pull request's description: have an AI agent write a walkthrough with the `screenshot-walkthrough` skill, installed to match this release with `npx skills add soxtoby/Laneway@v<version> --skill screenshot-walkthrough`. Each screenshot is lettered beside every clickable area, leaving the control itself as captured, above notes saying what each does and the screen it leads to.
- When a Git lockfile stops an operation, the failure says where it is and how old it is, and **Remove it** removes it if no Git command is still using it. Then try again.
- Ignore whitespace in diffs: choose **Ignore whitespace** from the chevron beside **Show whitespace** on any file's diff, which stays highlighted while it's on. Lines that differ only in whitespace, such as indentation, show as unchanged in every diff until you turn it off again or Laneway restarts. While it's on, you can't choose lines in a diff.
- Open a file in your editor from its diff. In a diff column, the chevron beside a file's copy button saves a **file script**, such as `code --goto {file}[:{line}]`, for every repository unless you untick that. The button then runs your last file script, and a file's menu lists them all, in file lists too. Right-click a line in a diff column to run one at that line, or to copy the path with the line.
- A test file's diff lists the tests it adds, removes, and modifies, each marked with an icon, in the file's order. Press a test to see its lines, and again to hide them. A button below them lists the unchanged tests, and where lines outside the tests changed too, a note says so, with **Show all lines** to see them. Turn off **Show tests** in the diff's toolbar to see the file's lines; test files' diffs you open after that show their lines too, until you turn it back on or Laneway restarts. Test files are recognized in JavaScript, TypeScript, Python, Go, Rust, Java, Kotlin, C#, and Ruby.
- Open a stash in a column of its own to see everything in it before you apply or drop it: press its marker in the Branch Graph, or choose **Open in a column** from the ⋯ menu on its card above Working Changes. The column lists every file the stash holds, untracked files included, compared with the commit it was made on. Its files open in a diff column like a branch's. **Apply** restores the stash to its branch's worktree, or to another from the chevron, and **Drop** removes it; Undo brings it back, with its column.
- Move a stash to another branch, or to no branch, with **Move to…** in its column or **Move to** in its card's ⋯ menu. The stash shows on that branch from then on; its changes stay as they are until you apply it. Undo moves it back.
- Close the Branch Graph or the Pull Requests panel with the Close button at its top right. The buttons in the title bar show them again.
- Take commits back into Working Changes: in a worktree's column, choose **Soft reset … to here** from a commit's menu to move the branch back to that commit. The changes from the commits after it stay in your files, staged, beside any Working Changes you already had. Undo moves the branch forward again.

### Changed

- The Branch Graph keeps each branch on one line. Local and remote tips appear separately when they differ, with a cloud marking the remote instead of a prefix. Hover over the stacked avatars to see everyone else who contributed.

- Diff columns load the chosen file first, then the files below it. With more than 100 files, only the chosen file and the next two start expanded. **Expand all** and **Find** still reach the rest.
- Stashing many edits takes less time. The form closes as soon as Git confirms the stash, while Working Changes and the Branch Graph refresh.
- Undoing a stash keeps the other stashes’ dates and authors intact, even in long stash lists.
- Undo and Redo reuse the list of files changed by staging.
- Sidebar checks and background refreshes wait for interactive Git actions to finish.
- Working Changes refreshes faster when several columns are open.
- The commit form closes as soon as Git confirms a commit or amend.
- Commit previews, commits, Undo and Redo reuse a recently started Engine to reduce waiting.
- Stage, unstage, Undo and Redo are ready for another action while Working Changes refreshes.
- Staging a file keeps unrelated diffs and their selections in place.
- Staging several files in quick succession runs faster. Each action still has its own Undo.
- Staging and Undo stay responsive while open comparisons refresh.
- Staging and Undo refresh affected files first, then check the rest of the worktree in the background.
- Commits start fewer Git processes and stop if another Git client changes HEAD or the index during signing.
- Commits, branch renames and tags appear while the rest of the Branch Graph refreshes.
- Undo and Redo show recent staging changes, branch renames and tags while Git works.
- Files move immediately when you stage or unstage them. Keep staging while Git catches up. Each action keeps its own Undo.
- Staging, commits, checkouts, and branch, tag and stash actions run faster. A progress bar under the toolbar shows when Git is busy. Undoing staging leaves later edits and unrelated staged files alone.
- Find and Go to line float over the diff without moving its contents. Find keeps its input width as you step through matches; Go to line stays at the top of its file's diff. Find searches rendered Markdown without switching to source, including text across formatting and in folded blocks.
- **Create branch** checks the new branch out in the Main Worktree. Choose another worktree, a new worktree, or **Don't check out** from **Check out in**. One Undo removes the branch and returns the worktree to where it was. `lane worktree switch --new-branch` and `lane worktree create --new-branch` do the same from the command line.
- Comparisons, File History, merge parent choices, and change reviews identify commits by subject. Copy commit hash is still available from commit menus.
- Double-click a branch in the Branch Graph or press Enter to open its column. To switch branches, choose **Check out** from the branch menu.
- Dialogs and menus look more at home on Windows. Dialogs have a title bar with a Close button, and less space around their edges. Menus highlight the item under the pointer or keyboard in grey rather than amber. Buttons are flat, without gradients.
- Fetching in the background now brings an open column's Base, such as the Primary Branch, and the column's own branch up to date with their remotes. A checked-out branch moves only when its worktree has no Working Changes, and its files come along. Branches in the middle of an open stack wait for Pull latest, and the branches above a Base aren't restacked onto it until you Pull latest or Restack.
- Pull latest no longer moves a branch onto a Primary Branch that has moved on, published or not: it brings in the branch's upstream commits, and the Base's heading in the column offers Restack for the rest. Pull latest no longer lights up just because a branch is behind the Primary Branch. `lane pull --restack` still does both.
- Repository icons stay in the same place when the repository sidebar expands or collapses, and the sidebar no longer has a "Repositories" heading.
- When the collapsed repository sidebar has more repositories than fit, it shows a thin scroll indicator at its edge instead of a full scrollbar, so the icons stay centred.
- **Group by file kind** no longer puts everything in `build/` and `out/` folders under Generated, since files committed there are usually build scripts and resources. Minified files, bundles, and source maps in those folders are still Generated.
- A diff column closes once it has no files left to show, such as when you commit or discard every change it was showing.
- A file's diff has one **Side by side** toggle in place of the **Unified** and **Side by side** buttons. Turn it off for the unified layout.
- A diff column doesn't show generated files' diffs by default, such as lock files, minified bundles, and source maps, the files **Group by file kind** puts under Generated. Each says so, with **Show diff** to show it. Double-clicking a generated file, or opening it with Enter or its **Open in diff column** button, shows its diff straight away.
- The header's **Stashes** button and its dialog are gone. Open a stash's column from its marker in the Branch Graph or its card above Working Changes; a stash on no branch lists below the Branch Graph.
- A branch's stashes can be dropped from its column when no worktree has the branch checked out.
- A diff column's group headings, such as **Docs** and **Tests** under **Group by file kind**, are blue, so they stand out from the files' toolbars.

### Fixed

- The buttons in remote branch deletion, Publish, Rebase and Return dialogs now have more space above them.

- **Amend last commit…** fills in the branch's current last commit after another action moves the branch, such as Undo, a reset, or rewording a commit.

- **Retry** now loads the latest comparison after a failed refresh, so a pull request can be reviewed once its files load.

- Repositories open when `.git\worktrees` holds a leftover folder from a removed worktree, such as one with only a Git LFS cache. Laneway ignores it, as Git does, instead of failing with "no such file or directory … gitdir".
- If a commit or amend fails, the AI-generated title and message stay in the form so you can edit them or retry without generating them again.
- Generating a tour uses local Git LFS files and leaves missing ones as pointers, so a failed download no longer blocks checkout.
- Generate tours when the repository and the system temporary folder are on different drives.
- Large file lists respond faster when you hover, move with the arrow keys, or select files.
- Select and copy text in rendered Markdown diffs in diff columns and File History, as in code diffs. A selection stays within its file, and side by side, on the side you start it on.
- Turning **Show entire files** on or off keeps each diff on screen until it has been read again, rather than replacing it with "Reading diff…" meanwhile.
- Undoing the discard of a partly staged file puts back what was staged, rather than staging the whole file.
- Undoing a discard always brings the file back into Working Changes. Before, a file discarded within a second of being edited could come back without showing as changed, so committing all changes would leave it out.
- A Git lockfile on a remote-tracking branch, such as one another tool's fetch left behind, no longer stops commits, amends, undo, and other operations, which never change remote-tracking branches.

## v0.1.0-alpha.2

### Added

- Create a tag at a branch's tip or at any commit, from its menu in the Branch Graph or a column. The tag is created on the Branch Graph's remote too, and gets a message if you give it one.
- Tagged commits in a column show a tag icon; hover it to see the tags' names.
- MDX files can switch to the rendered Markdown view, like other Markdown files.
- The rendered Markdown view shows GitHub alerts (`> [!NOTE]`, `> [!WARNING]`, …) and Docusaurus admonitions (`:::tip`, `:::danger[Title]`, …) as titled callouts, and other `:::` blocks, such as `:::details`, as grey callouts named for their kind. Callouts compare their titles and contents like other blocks.
- When a branch is behind its Base, the Base's heading in the branch's column says how many commits ahead it is, with a Restack button. Restack moves the branch, and the branches built on it, onto the Base at once, with Undo.
- `lane pull --restack` restacks published branches too, as every pull used to.
- When the header's column tabs don't all fit, the mouse wheel scrolls along them, the focused column's tab scrolls into view, and a menu beside them lists every open column.
- A branch comparison column can include the compared branch's Working Changes while it's checked out in a worktree: turn on Include Working Changes in the column's header. The comparison follows your edits as you make them, untracked files included, and remembers the choice.

### Changed

- Diffs wrap long lines by default. Turning wrapping off still applies to every diff until Laneway restarts.
- Markdown files' diffs show the rendered documents by default. Switching a diff to its source lines still applies to every Markdown diff until Laneway restarts.
- Worktree columns and their tabs are named for the branch checked out in them, rather than the worktree's folder, whose path still shows under the name. A detached worktree's column keeps its folder's name. Rename a worktree from its column's actions menu.
- Check out in, and choosing where to apply a stash, list each worktree by its branch first.
- Pull latest no longer restacks a published branch just because the Primary Branch moved forward, so a pull no longer leaves it needing a Force publish. The branch still gets the new commits from its own remote branch, and Restack moves it when you want it moved. A branch with a published branch built on it stays put too; branches with nothing published restack as before.
- When a branch's column closes because the branch no longer exists, the notice names the branch.
- The Staged divider in Working Changes has an arrow pointing up at the staged files above it.
- Clicking a file in a column selects it, instead of opening its diff underneath it; Ctrl+click still adds files to the selection. Double-click a file, press Enter on it, or use the button that appears when you hover it to open the diff column beside the column. While the diff column is open, clicking a file also scrolls to it.
- A column can only be maximized while its diff column is open, and closing the diff column restores the column's width.
- Clicking a file in a branch comparison column opens the diff column, as double-clicking it does elsewhere.
- Clicking a file in a commit diff column opens the commit's diff in a diff column beside it, scrolled to that file, instead of showing the file's diff under its row.
- A commit diff column opens as wide as a branch column.
- A diff column that opens scrolls into view beside the column it came from. If the two don't fit side by side, the column it came from stays in view.
- Switching repositories is faster, especially to one with a diff column open. Each repository you switch back to shows its columns, diffs, and scroll positions as you left them.
- Expanding a collapsed column scrolls it into view.

### Fixed

- In rendered Markdown diffs, a picture that was added or deleted on its own line is outlined in green or red, like a picture swapped within a line, instead of looking unchanged.
- Pull latest brings in a remote branch's new commits when another tool fetched them first. Before, a branch whose remote branch had been rewritten or had moved alongside it looked up to date, and offered a Force publish that would have discarded those commits.
- An open diff no longer says "File changed. Change Selection cleared." when its file changes with no lines selected, and the message goes away once you select lines again.
- Opening the diff of a file that was renamed without changes no longer leaves a blank window.
- Pull latest no longer stays highlighted after a pull restacks a branch onto its Base. The commits the restack replaced on the remote branch aren't new; the branch is ready to publish instead.
- Publish works out what it would push much faster in repositories with many branches, and the Branch Graph loads faster there too, after a commit conflict.
- A conflicted commit's file actions stay in view when its column is narrowed, instead of being cut off at the column's edge.
- The Branch Graph now shows a merged branch joining the Primary Branch even when another branch is stacked on top of it.
- Rewording a commit, rebasing a branch, moving changes between commits, and applying a Historical Edit no longer fail when a commit hook needs installed tools such as `node_modules`. Commit hooks no longer run on each rewritten commit. Instead, the pre-commit hook checks the result afterwards in each worktree whose files changed. If it fails, the notice stays open with the hook's output, and Undo reverses the change.

## v0.1.0-alpha.1

The first alpha release.
