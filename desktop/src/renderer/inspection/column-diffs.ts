import { type ChangedFile, type DiffLine, type DiffView, type FileDiffPage, type FileImagePage, type FileVersion, type PatchLines, type RemoteImageResult, unchangedFile } from "@laneway/shared"
import type { FileDiffLoadedChangedFiles } from "@pierre/diffs"
import type { DiffSide } from "../diffs/diff-navigation"
import { type ImageDiffMode, rememberImageMode } from "../diffs/image-files"
import { type MarkdownVersions, type MarkdownView, rememberMarkdownView } from "../diffs/markdown-files"
import type { TestView } from "../diffs/test-files"
import { readDiffContext, readDiffImage, readFileVersion, readMarkdownVersions, readPatchLines } from "./diff-readers"
import { type FileFilter, fileKind, matchesFilter } from "./file-list-view"
import type { FilesState } from "./inspection"
import { createDiffSession, type FileDiffState, unread } from "./inspection-diff-session"

type Api = Window["laneway"]

/** A file's diff in one of a column's lists, by its list and path. */
export function diffKey(group: string, path: string) {
    return JSON.stringify([group, path])
}

/** A list's whole diff, in an auxiliary column beside the Workspace Column or Commit Diff column it came from. */
export interface DiffColumnView {
    kind: "diff"
    /** The auxiliary column's ID. */
    id: string
    /** The column it came from: a Workspace Column, or a Commit Diff column. */
    sourceId: string
    /** The column state whose list and diffs it shows, which inspection calls take as their column. */
    ownerId: string
    width: number
    /** The list whose files it shows. */
    group: string
    /** The commit's subject, when the list is a commit's. */
    subject?: string
    /** Files folded down to their toolbar. */
    collapsed: string[]
    /**
     * The file it scrolls to, and the line in it when a place was asked for; `serial` rises each time a file is chosen,
     * so choosing one again scrolls to it again.
     */
    focus?: { path: string; serial: number } & Partial<DiffPlace>
    /** Whether its diffs show their files whole rather than only around the changes. */
    entireFiles: boolean
}

/** A line of a file's diff: on its new side, or on its old side, where a removed line is. */
export interface DiffPlace {
    line: number
    side: DiffSide
}

/** A diff column as the diffs keep it, in the auxiliary columns beside its owner. */
export interface DiffColumnState<Column> {
    kind: "diff"
    id: string
    owner: Column
    group: string
    subject?: string
    /** The diffs it opened, which close with it; diffs already open under their rows stay open. */
    created: Set<string>
    initialized?: boolean
    collapsed: Set<string>
    /** Generated files whose diffs were asked for; the others' are left unread. */
    shownGenerated: Set<string>
    focus?: string
    /** The line of `focus` asked for with it. */
    place?: DiffPlace
    serial: number
    /** The file at the top of its files: the one chosen, until the user scrolls it to another. */
    shown?: string
    entireFiles: boolean
}

/** What a column's diffs keep, which only they change. */
export interface DiffsState<Column> {
    /** Open diffs by `diffKey`. */
    diffs: Record<string, FileDiffState>
    session: ReturnType<typeof createDiffSession>
    /** The column's diff column, while it has one. */
    diffColumn?: DiffColumnState<Column>
}

/** A column as its diffs need it. */
export interface DiffsColumn<Column> extends DiffsState<Column> {
    readonly id: string
    readonly repositoryId: string
    /** The column's lists by group, which the diffs read at the version each was listed. */
    readonly files: Readonly<Record<string, FilesState>>
    readonly filter?: FileFilter
    /** For an auxiliary column's state, its own auxiliary column. */
    readonly auxiliaryId?: string
}

/** Options for opening a file's diff in its column's diff column. */
export interface OpenFileDiffOptions {
    focus?: boolean
    /** A line to navigate to once the file has been read (omitted when opening an unchanged file). */
    place?: DiffPlace
    /** Open a path outside a comparison's changes as read-only context, clearing a filter that hides it. */
    allowUnchanged?: boolean
}

/** What a column's diffs and its diff column are asked for. */
export interface ColumnDiffs {
    /** Shows or hides a file's diff under its row, in a File History column. */
    toggleDiff(columnId: string, group: string, path: string): void
    /** Closes the diffs of files a folded folder or group hides. */
    closeDiffs(columnId: string, group: string, paths: string[]): void
    /** Shows a list's whole diff in the column's diff column, and focuses it. */
    openDiffColumn(columnId: string, group: string, subject?: string): void
    /**
     * Scrolls the column's diff column to a file without taking focus, moving it to the file's list when it shows
     * another. With no diff column, `open` opens one there; otherwise nothing happens.
     */
    showInDiffColumn(columnId: string, group: string, path: string, open?: boolean): void
    /**
     * Scrolls the column's diff column to a file, opening one there if it has none, and focuses it with `focus`. A
     * generated file's diff, which a diff column otherwise leaves until it is asked for, shows too.
     */
    openFileDiff(columnId: string, group: string, path: string, options?: OpenFileDiffOptions): void
    /** Opens the diff column on the Working Changes, staged first. */
    openWorkingDiffColumn(columnId: string): void
    /** Folds a diff column's files down to their toolbars, or unfolds them. */
    foldDiffs(id: string, paths: string[], folded: boolean): void
    /** Shows a generated file's diff in a diff column, which leaves it until it is asked for. */
    showGeneratedDiff(id: string, path: string): void
    /** Marks the file a diff column has scrolled to the top of its files in its source column's list. */
    scrolledTo(id: string, path: string): void
    /** Shows a diff column's files whole, or only around their changes, reading its diffs again. */
    toggleEntireFiles(id: string): void
    /** Reads a diff again after it failed, or its next page. */
    readDiff(columnId: string, key: string, more?: boolean): void
    /** Shows a Working Changes diff's staged or unstaged side, or a conflict's side. */
    changeView(columnId: string, key: string, view: DiffView): void
    toggleWhitespace(columnId: string, key: string): void
    /** Wraps every diff's long lines, or scrolls them sideways again, until Laneway restarts. */
    toggleWrapLines(): void
    /**
     * Compares every diff's lines without their whitespace, or with it again, until Laneway restarts, reading every
     * open diff again and settling once they have all been read. While whitespace is ignored, no diff's lines can be
     * chosen.
     */
    toggleIgnoreWhitespace(): Promise<void>
    /** Toggles lines together: all already chosen clears them, otherwise all become chosen. */
    selectLines(columnId: string, key: string, lineIds: number[]): void
    clearLines(columnId: string, key: string): void
    cancelDiff(columnId: string, key: string): void
    /** Discards a Working Changes diff's chosen lines, with Undo while the notice shows. */
    discardLines(columnId: string, key: string): Promise<void>
    /** Reads the whole file around a diff page, so the lines between its hunks can show. */
    readContext(page: FileDiffPage, signal: AbortSignal): Promise<FileDiffLoadedChangedFiles>
    /** Reads the standard `--unified=3` line ranges for a comparison file. */
    readPatchLines(page: FileDiffPage, signal: AbortSignal): Promise<PatchLines>
    /** Reads a changed picture's old and new versions; `fetchLfs` downloads them through Git LFS. */
    readImage(page: FileDiffPage, signal: AbortSignal, fetchLfs?: boolean): Promise<FileImagePage>
    /** Compares a picture another way; every picture opens in the last mode chosen until Laneway restarts. */
    setImageMode(columnId: string, key: string, mode: ImageDiffMode): void
    /** Shows a Markdown file's source lines or rendered documents; every Markdown diff opens the last way chosen until Laneway restarts. */
    setMarkdownView(columnId: string, key: string, view: MarkdownView): void
    /** Shows a test file's tests or its lines; every test file's diff opens the last way its toggle chose until Laneway restarts. */
    setTestView(columnId: string, key: string, view: TestView): void
    /** Reads a Markdown document's old and new text for its rendered diff. */
    readMarkdown(page: FileDiffPage, signal: AbortSignal): Promise<MarkdownVersions>
    /** Reads a picture a rendered Markdown document shows from the repository, as one side of its diff has it. */
    readMarkdownPicture(page: FileDiffPage, side: "old" | "new", path: string): Promise<FileVersion>
    /** Downloads a picture from the web that a rendered Markdown document shows. */
    readRemoteImage(url: string): Promise<RemoteImageResult>
    /** Opens a rendered Markdown document's web or email link outside Laneway. */
    openLink(url: string): void
}

interface Options<Column extends DiffsColumn<Column>> {
    api: Api
    /** The repository that shows. */
    activeId(): string | undefined
    /** One of the active repository's columns. */
    column(columnId: string): Column | undefined
    /** Every repository's columns, hidden repositories' among them. */
    everyColumn(): Iterable<Column>
    alive(column: Column): boolean
    publish(): void
    /** Publishes while the column still shows, in the repository that does. */
    publishFor(repositoryId: string, column: Column): void
    /** Puts a list's files in the order its rows show them. */
    displayOrder(files: ChangedFile[]): ChangedFile[]
    /** Reads a commit's files into the column's list for it, which then shows in its diff column. */
    readCommit(column: Column, objectId: string): Promise<void>
    /** The subject of a commit the column shows. */
    subject(column: Column, objectId: string): string | undefined
    /** Clears a column's file filter when opening a file it hides. */
    clearFilter(column: Column): void
    discardLines(repositoryId: string, worktreePath: string, path: string, lines: DiffLine[], lineIds: number[]): Promise<void>
    /** The auxiliary columns, which hold each diff column beside the column it came from. */
    auxiliary: {
        /** Opens a diff column beside `sourceId`, at `width` when given; its auxiliary column's ID. */
        open(repositoryId: string, sourceId: string, column: DiffColumnState<Column>, dispose: () => void, width?: number): string
        /** How wide a diff column's auxiliary column is. */
        width(column: DiffColumnState<Column>): number | undefined
        close(repositoryId: string, id: string): void
        /** The active repository's diff column with this auxiliary column ID. */
        diffColumn(id: string): DiffColumnState<Column> | undefined
        /** Gives an auxiliary column focus once it shows. */
        focus(id: string): void
        /** Brings an auxiliary column into view once it shows, leaving focus where it is. */
        reveal(id: string): void
    }
}

/**
 * The diffs each column has open, under their files' rows or in its diff column, read through the column's session
 * at the version its lists were read at.
 */
export function createColumnDiffs<Column extends DiffsColumn<Column>>(
    {
        api,
        activeId,
        column: columnState,
        everyColumn,
        alive,
        publish,
        publishFor,
        displayOrder,
        readCommit,
        subject: commitSubject,
        clearFilter,
        discardLines,
        auxiliary,
    }: Options<Column>,
) {
    let wrapLines = true
    let ignoreWhitespace = false
    let diffViews = new WeakMap<FileDiffState, FileDiffState>()
    let patchCache = new Map<string, Promise<PatchLines>>()

    // A diff's reads and choices change it in place, so the snapshot shows a copy, kept until the diff changes again:
    // a view can then skip the diffs that didn't change, which in a large diff column is nearly all of them.
    function diffView(diff: FileDiffState) {
        let view = diffViews.get(diff)
        if (!view || !sameFields(view, diff)) {
            view = { ...diff }
            diffViews.set(diff, view)
        }
        return view
    }

    function diffRequestId(state: Column, diff: FileDiffState) {
        return `inspection:${state.id}:diff:${diffKey(diff.group, diff.path)}`
    }

    // A diff reads its list's source at the version the list was read at, so it can't show newer lines than the list.
    function diffInput(state: Column, group: string) {
        let files = state.files[group]
        return {
            source: files?.source,
            inventoryVersion: files?.inventory?.version,
            workingVersions: files?.inventory?.workingVersions,
            entireFile: state.diffColumn?.entireFiles,
            ...(ignoreWhitespace ? { ignoreWhitespace } : {}),
            unavailable: !!files?.error,
        }
    }

    function closeDiff(state: Column, diff: FileDiffState) {
        let key = diffKey(diff.group, diff.path)
        state.session.cancel(diff)
        delete state.diffs[key]
        state.diffColumn?.created.delete(key)
    }

    // Reading a diff another way keeps it on screen until the new page arrives; lines chosen in the old one no longer apply.
    function rereadDiff(state: Column, diff: FileDiffState) {
        return state.session.reread(diff, diffInput(state, diff.group))
    }

    // Working Changes diffs belong to the staged and unstaged views of the `working` list.
    function closeGroup(state: Column, group: string) {
        for (let diff of Object.values(state.diffs)) {
            if (diff.group == group)
                closeDiff(state, diff)
        }
        if (state.diffColumn?.group == group)
            auxiliary.close(state.repositoryId, state.diffColumn.id)
    }

    /**
     * Shows one list's whole diff in the column's diff column, scrolled to `path` when given; a diff column showing
     * another list gives way to it, keeping its width. Opening it focuses it; choosing files in the column doesn't.
     * Opening a file shows its diff even where it is generated.
     */
    async function showDiffColumn(
        state: Column,
        group: string,
        path: string | undefined,
        subject: string | undefined,
        focus: boolean,
        opened = false,
        place?: DiffPlace,
        unchanged?: string,
    ) {
        let current = state.diffColumn
        if (current?.group == group) {
            if (path) {
                current.focus = path
                current.place = place
                current.shown = path
                current.serial++
                if (opened && fileKind(path) == "generated")
                    current.shownGenerated.add(path)
                if (current.collapsed.delete(path) || !state.diffs[diffKey(group, path)])
                    populate(state, current, unchanged)
                state.session.prioritize()
            }
            if (focus)
                auxiliary.focus(current.id)
            return publish()
        }
        // A Commit Diff column's state opens it beside that column.
        let sourceId = state.auxiliaryId ?? state.id
        let previous = current && { id: current.id, width: auxiliary.width(current) }
        let column: DiffColumnState<Column> = {
            kind: "diff",
            id: "",
            owner: state,
            group,
            subject: subject ?? commitSubject(state, group),
            created: new Set(),
            collapsed: new Set(),
            shownGenerated: new Set(opened && path ? [path] : []),
            focus: path,
            place,
            serial: (current?.serial ?? 0) + 1,
            shown: path,
            entireFiles: current?.entireFiles ?? false,
        }
        state.diffColumn = column
        if (previous)
            auxiliary.close(state.repositoryId, previous.id)
        column.id = auxiliary.open(state.repositoryId, sourceId, column, () => disposeDiffColumn(column), previous?.width)
        if (focus)
            auxiliary.focus(column.id)
        else
            auxiliary.reveal(column.id)
        // A commit's or a stash's list is named for its object, and may not have been unfolded yet.
        if (!state.files[group]?.inventory && !group.startsWith("working") && group != "comparison" && group != "stash")
            await readCommit(state, group)
        else {
            populate(state, column, unchanged)
            publishFor(state.repositoryId, state)
        }
    }

    function visibleFiles(column: DiffColumnState<Column>) {
        let { filter } = column.owner
        let listed = column.owner.files[column.group]?.inventory?.files ?? []
        let files = displayOrder(listed.filter(file => !file.ignored && (!filter || matchesFilter(filter, file))))
        return { files, start: Math.max(0, files.findIndex(file => file.path == column.shown)) }
    }

    // Fold large lists once, leaving the chosen file and the next two open. Folded files still participate in Find.
    // A generated file's diff, rarely worth reading and often long, isn't opened until it is asked for, so nothing
    // reads it: not this, nor reading the column's diffs again.
    function populate(state: Column, column: DiffColumnState<Column>, unchanged?: string) {
        let files = state.files[column.group]
        if (files?.error || !files?.inventory)
            return
        if (!column.initialized) {
            column.initialized = true
            let listed = files.inventory.files.filter(file => !file.ignored)
            if (listed.length > 100) {
                let { files: visible, start } = visibleFiles(column)
                column.collapsed = new Set(listed.map(file => file.path))
                for (let file of visible.slice(start, start + 3))
                    column.collapsed.delete(file.path)
            }
        }
        let listed = files.inventory.files
        for (let file of unchanged ? [unchangedFile(unchanged), ...listed] : listed) {
            let key = diffKey(column.group, file.path)
            if (file.ignored || state.filter && !matchesFilter(state.filter, file))
                continue
            if (!state.diffs[key] && fileKind(file.path) == "generated" && !column.shownGenerated.has(file.path))
                continue
            let diff = state.diffs[key]
            if (!diff) {
                diff = state.session.create(column.group, file.path, diffInput(state, column.group))
                if (file.status == "unchanged") {
                    diff.unchanged = file
                    diff.markdownView = "source"
                }
                state.diffs[key] = diff
                column.created.add(key)
            }
            if (!column.collapsed.has(file.path) && unread(diff))
                void state.session.read(diff, diffInput(state, column.group))
        }
    }

    function disposeDiffColumn(column: DiffColumnState<Column>) {
        let state = column.owner
        if (state.diffColumn == column)
            state.diffColumn = undefined
        for (let key of column.created) {
            let diff = state.diffs[key]
            if (diff)
                closeDiff(state, diff)
        }
    }

    function toggleDiffIn(state: Column, group: string, path: string) {
        let open = state.diffs[diffKey(group, path)]
        if (open) {
            closeDiff(state, open)
            return publish()
        }
        let diff = state.session.create(group, path, diffInput(state, group))
        state.diffs[diffKey(group, path)] = diff
        if (diff.page)
            publish()
        else
            void state.session.read(diff, diffInput(state, group))
    }

    function diffFor(columnId: string, key: string) {
        let state = columnState(columnId)
        let diff = state?.diffs[key]
        return state && diff ? { state, diff } : undefined
    }

    let commands: ColumnDiffs = {
        toggleDiff(columnId, group, path) {
            let state = columnState(columnId)
            if (state)
                toggleDiffIn(state, group, path)
        },

        closeDiffs(columnId, group, paths) {
            let state = columnState(columnId)
            // A diff column keeps showing its list's files whatever folds in the column.
            if (!state || state.diffColumn?.group == group)
                return
            for (let path of paths) {
                let diff = state.diffs[diffKey(group, path)]
                if (diff)
                    closeDiff(state, diff)
            }
            publish()
        },

        openDiffColumn(columnId, group, subject) {
            let state = columnState(columnId)
            if (state)
                void showDiffColumn(state, group, undefined, subject, true)
        },

        showInDiffColumn(columnId, group, path, open = false) {
            let state = columnState(columnId)
            if (state && (state.diffColumn || open))
                void showDiffColumn(state, group, path, undefined, false)
        },

        openFileDiff(columnId, group, path, options) {
            let state = columnState(columnId)
            if (!state)
                return
            let file = state.files[group]?.inventory?.files.find(candidate => candidate.path == path)
            let unchanged = !file && options?.allowUnchanged ? path : undefined
            if (options?.allowUnchanged && state.filter && !matchesFilter(state.filter, file ?? unchangedFile(path))) {
                clearFilter(state)
                if (state.diffColumn)
                    populate(state, state.diffColumn)
            }
            let place = file || !options?.allowUnchanged ? options?.place : undefined
            void showDiffColumn(state, group, path, undefined, options?.focus ?? false, true, place, unchanged)
        },

        openWorkingDiffColumn(columnId) {
            let state = columnState(columnId)
            if (!state)
                return
            if (state.diffColumn?.group.startsWith("working")) {
                auxiliary.focus(state.diffColumn.id)
                return publish()
            }
            let group = listsFiles(state.files["working-staged"]) ? "working-staged" : "working-unstaged"
            // It starts at the top, which the file list's view may give to any of its files.
            if (listsFiles(state.files[group]))
                void showDiffColumn(state, group, undefined, undefined, true)
        },

        foldDiffs(id, paths, folded) {
            let column = auxiliary.diffColumn(id)
            if (!column)
                return
            for (let path of paths) {
                if (folded)
                    column.collapsed.add(path)
                else
                    column.collapsed.delete(path)
            }
            if (!folded)
                populate(column.owner, column)
            publish()
        },

        showGeneratedDiff(id, path) {
            let column = auxiliary.diffColumn(id)
            if (!column)
                return
            column.shownGenerated.add(path)
            populate(column.owner, column)
            publish()
        },

        scrolledTo(id, path) {
            let column = auxiliary.diffColumn(id)
            if (!column || column.shown == path)
                return
            column.shown = path
            column.owner.session.prioritize()
            publish()
        },

        toggleEntireFiles(id) {
            let column = auxiliary.diffColumn(id)
            if (!column)
                return
            column.entireFiles = !column.entireFiles
            for (let diff of Object.values(column.owner.diffs))
                void rereadDiff(column.owner, diff)
            publish()
        },

        readDiff(columnId, key, more = false) {
            let found = diffFor(columnId, key)
            if (found)
                void found.state.session.read(found.diff, diffInput(found.state, found.diff.group), more)
        },

        changeView(columnId, key, view) {
            let found = diffFor(columnId, key)
            if (!found)
                return
            Object.assign(found.diff, { view, page: undefined, selection: undefined })
            void found.state.session.read(found.diff, diffInput(found.state, found.diff.group))
        },

        toggleWhitespace(columnId, key) {
            let found = diffFor(columnId, key)
            if (found) {
                found.diff.showWhitespace = !found.diff.showWhitespace
                publish()
            }
        },

        toggleWrapLines() {
            wrapLines = !wrapLines
            publish()
        },

        async toggleIgnoreWhitespace() {
            ignoreWhitespace = !ignoreWhitespace
            // Hidden repositories' diffs read again too, so none shows the other way when its repository shows again.
            let reads: Promise<void>[] = []
            for (let state of everyColumn()) {
                for (let diff of Object.values(state.diffs))
                    reads.push(rereadDiff(state, diff))
            }
            publish()
            await Promise.all(reads)
        },

        selectLines(columnId, key, lineIds) {
            let found = diffFor(columnId, key)
            if (found)
                found.state.session.select(found.diff, lineIds)
        },

        clearLines(columnId, key) {
            let found = diffFor(columnId, key)
            if (found) {
                found.diff.selection = undefined
                publish()
            }
        },

        cancelDiff(columnId, key) {
            let found = diffFor(columnId, key)
            if (!found)
                return
            found.state.session.cancel(found.diff)
            found.diff.error = "Diff read cancelled."
            publish()
        },

        async discardLines(columnId, key) {
            let found = diffFor(columnId, key)
            let page = found?.diff.page
            let selection = found?.diff.selection
            if (!found || !page || page.source.kind != "working" || !selection?.lineIds.length)
                return
            await discardLines(found.state.repositoryId, page.source.worktreePath, found.diff.path, page.lines, selection.lineIds)
        },

        readContext: (page, signal) => readDiffContext(api, activeId() ?? "", page, signal),

        readPatchLines: (page, signal) => readPatchLines(api, activeId() ?? "", page, signal, patchCache),

        readImage: (page, signal, fetchLfs) => readDiffImage(api, activeId() ?? "", page, signal, fetchLfs),

        setImageMode(columnId, key, mode) {
            let found = diffFor(columnId, key)
            if (!found)
                return
            found.diff.imageMode = mode
            rememberImageMode(mode)
            publish()
        },

        setMarkdownView(columnId, key, view) {
            let found = diffFor(columnId, key)
            if (!found)
                return
            found.diff.markdownView = view
            rememberMarkdownView(view)
            publish()
        },

        setTestView(columnId, key, view) {
            let found = diffFor(columnId, key)
            if (!found)
                return
            found.diff.testView = view
            publish()
        },

        readMarkdown: (page, signal) => readMarkdownVersions(api, activeId() ?? "", page, signal),

        readMarkdownPicture: (page, side, path) => readFileVersion(api, activeId() ?? "", { source: page.source, view: page.view, side, path, fetchLfs: true }),

        readRemoteImage: url => api.readRemoteImage(url),

        openLink: url => void api.openLink(url),
    }

    return {
        commands,

        /** A new column's diffs: none open, and the session that reads them. `column` gives the column once it is made. */
        initial(repositoryId: string, column: () => Column): DiffsState<Column> {
            return {
                diffs: {},
                session: createDiffSession({
                    api,
                    repositoryId,
                    alive: () => alive(column()),
                    requestId: diff => diffRequestId(column(), diff),
                    update: () => publishFor(repositoryId, column()),
                    order: () => {
                        let state = column()
                        let view = state.diffColumn
                        if (!view)
                            return []
                        let { files, start } = visibleFiles(view)
                        let order = [...files.slice(start), ...files.slice(0, start).reverse()]
                            .map(file => state.diffs[diffKey(view.group, file.path)]).filter(diff => !!diff)
                        // A thread outside the list still gets the reserved slot for a jump.
                        let current = view.shown ? state.diffs[diffKey(view.group, view.shown)] : undefined
                        if (current?.unchanged)
                            order.unshift(current)
                        return order
                    },
                }),
            }
        },

        /** How every diff shows. */
        settings: () => ({ wrapLines, ignoreWhitespace }),

        /** A column's open diffs and where its diff column is, as its snapshot shows them. */
        view(state: Column) {
            return {
                diffs: Object.fromEntries(Object.entries(state.diffs).map(([key, diff]) => [key, diffView(diff)])),
                diffColumn: state.diffColumn && { group: state.diffColumn.group, shown: state.diffColumn.shown },
            }
        },

        /** A diff column as its snapshot shows it, apart from where its auxiliary column sits. */
        columnView(column: DiffColumnState<Column>): Omit<DiffColumnView, "id" | "sourceId" | "width"> {
            return {
                kind: "diff",
                ownerId: column.owner.id,
                group: column.group,
                subject: column.subject,
                collapsed: [...column.collapsed],
                focus: column.focus ? { path: column.focus, serial: column.serial, ...column.place } : undefined,
                entireFiles: column.entireFiles,
            }
        },

        /**
         * Follows a list as it is read again. Called before the column takes the new list, it gives what to call once
         * the column has it: with the list as it was, as it is, whether the read was a quiet one, and whether a file's
         * Working Changes are what they were. Diffs of files the list lost close, changed ones read again after a quiet
         * read, and a diff column on the list fills, or closes once the list has emptied.
         */
        listing(state: Column, group: string) {
            let diffColumn = state.diffColumn
            let shown = diffColumn && (diffColumn.group == group || group == "working" && diffColumn.group.startsWith("working-")) ? diffColumn : undefined
            let shownBefore = shown && listsFiles(state.files[shown.group])
            return (files: FilesState, next: FilesState, quiet: boolean, unchanged: (path: string) => boolean) => {
                let inventory = next.inventory
                let visible = new Map<string, Set<string>>()
                for (let diff of Object.values(state.diffs)) {
                    if (diff.group != group && !(group == "working" && diff.group.startsWith("working-")))
                        continue
                    if (next.error || !inventory) {
                        state.session.cancel(diff)
                        diff.selection = undefined
                        diff.page = undefined
                        continue
                    }
                    let paths = visible.get(diff.group)
                    if (!paths) {
                        paths = new Set(state.files[diff.group]?.inventory?.files.filter(file => !file.ignored).map(file => file.path))
                        visible.set(diff.group, paths)
                    }
                    if (diff.unchanged || !paths.has(diff.path))
                        closeDiff(state, diff)
                    else if (quiet && !unread(diff) && (!unchanged(diff.path) || diff.error || files.error)) {
                        queueMicrotask(() => {
                            if (state.diffs[diffKey(diff.group, diff.path)] == diff && state.files[group] == next)
                                void state.session.read(diff, diffInput(state, diff.group), false, true)
                        })
                    }
                }
                // A diff column whose list has emptied, as once every Working Change is committed, has nothing left to show.
                if (shown) {
                    if (shownBefore && !listsFiles(state.files[shown.group]))
                        auxiliary.close(state.repositoryId, shown.id)
                    else
                        populate(state, shown)
                }
            }
        },

        /** Closes a list's diffs, and the column's diff column when it shows that list. */
        closeGroup,

        /** Shows or hides a file's diff under its row. */
        toggle: toggleDiffIn,

        /** Follows the column's file filter: its diff column shows the files that match, and other diffs of files that don't close. */
        filtered(state: Column) {
            if (state.diffColumn)
                populate(state, state.diffColumn)
            // The diff column keeps its own list's diffs, which it filters as it shows them.
            for (let diff of state.filter ? Object.values(state.diffs) : []) {
                if (diff.group == state.diffColumn?.group)
                    continue
                let file = state.files[diff.group]?.inventory?.files.find(candidate => candidate.path == diff.path)
                if (file && !matchesFilter(state.filter!, file))
                    closeDiff(state, diff)
            }
        },

        /** Forgets the lines chosen in every diff of the column. */
        clearLines(state: Column) {
            for (let diff of Object.values(state.diffs))
                diff.selection = undefined
        },

        /** Closes every diff of a column that is closing. */
        dispose(state: Column) {
            for (let diff of Object.values(state.diffs))
                closeDiff(state, diff)
        },
    }
}

/** Whether a list has files a diff column would show: any that Git doesn't ignore. */
function listsFiles(files?: FilesState) {
    return files?.inventory?.files.some(file => !file.ignored) == true
}

function sameFields<T extends object>(a: T, b: T) {
    let keys = Object.keys(a) as (keyof T)[]
    return keys.length == Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && a[key] === b[key])
}
