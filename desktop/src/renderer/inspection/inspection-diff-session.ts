import type { ChangedFile, ChangeSelection, DiffSource, DiffView, FileDiffPage } from "@laneway/shared"
import type { ImageDiffMode } from "../diffs/image-files"
import type { MarkdownView } from "../diffs/markdown-files"
import { isTestPath, preferredTestView, type TestView } from "../diffs/test-files"

export interface FileDiffState {
    showWhitespace: boolean
    /** Opened for a note outside the comparison's changed files. */
    unchanged?: ChangedFile
    /** How a changed picture is compared; unset until chosen, when the session's preferred mode applies. */
    imageMode?: ImageDiffMode
    /** How a Markdown file's diff shows; unset until chosen, when the session's preferred view applies. */
    markdownView?: MarkdownView
    /** How a test file's diff shows: the session's preferred view when it opens, so choosing in another diff leaves it be. */
    testView?: TestView
    group: string
    path: string
    view: DiffView
    page?: FileDiffPage
    loading: boolean
    /** A quiet re-read keeps the current page on screen until a different version arrives. */
    refreshing?: boolean
    error?: string
    selection?: ChangeSelection
    generation: number
    notice?: string
}

interface DiffInput {
    source?: DiffSource
    inventoryVersion?: string
    workingVersions?: Record<string, string>
    entireFile?: boolean
    checkPatch?: boolean
    ignoreWhitespace?: boolean
    unavailable?: boolean
}

/** A folded file can have a toolbar before anyone has asked for its first page. */
export function unread(diff: FileDiffState) {
    return !diff.page && !diff.loading && !diff.error
}

interface Options {
    api: Pick<Window["laneway"], "readFileDiff" | "cancelInspection">
    repositoryId: string
    alive(): boolean
    requestId(diff: FileDiffState): string
    update(): void
    order(): FileDiffState[]
}

// Each read can start a Git process. Keep one extra slot for a jump while all four are busy.
let parallelReads = 4

/** One column's diff reads, bounded page cache, and exact-content line selections. */
export function createDiffSession(options: Options) {
    let pages = new Map<string, FileDiffPage>()
    let waiting = new Map<FileDiffState, () => void>()
    let running = new Set<FileDiffState>()
    let first: FileDiffState | undefined
    let scheduled = false
    let changed = false
    let background: ReturnType<typeof setTimeout> | undefined

    return { create, read, reread, cancel, prioritize, select }

    // Collect a whole list's reads before starting them. A jump or scroll reorders only those still waiting.
    function prioritize() {
        if (scheduled || !waiting.size)
            return
        scheduled = true
        queueMicrotask(() => {
            scheduled = false
            if (waiting.size) {
                let order = options.order()
                first = order[0]
                let next = new Map<FileDiffState, () => void>()
                for (let diff of order) {
                    let start = waiting.get(diff)
                    if (start)
                        next.set(diff, start)
                }
                // Keep reads outside the visible list, such as entries in a file's history.
                waiting = new Map([...next, ...waiting])
            }
            flush()
        })
    }

    function flush() {
        for (let [diff, start] of waiting) {
            if (running.size >= (diff == first ? parallelReads + 1 : parallelReads))
                break
            waiting.delete(diff)
            running.add(diff)
            start()
        }
        if (changed) {
            changed = false
            options.update()
        }
    }

    // Give input and paint a turn between batches, combining pages that arrived together.
    function settled(diff: FileDiffState) {
        if (!waiting.size || diff == first)
            return flush()
        background ??= setTimeout(() => {
            background = undefined
            flush()
        }, 16)
    }

    function cancel(diff: FileDiffState) {
        diff.generation++
        diff.loading = false
        diff.refreshing = false
        if (first == diff)
            first = undefined
        waiting.get(diff)?.()
        waiting.delete(diff)
        if (running.delete(diff))
            void options.api.cancelInspection(options.repositoryId, options.requestId(diff))
        prioritize()
    }

    function create(group: string, path: string, input: DiffInput): FileDiffState {
        let view: DiffView = group == "working-staged" ? "staged" : group == "working-unstaged" ? "unstaged" : "combined"

        return {
            group,
            path,
            view,
            page: input.unavailable ? undefined : pages.get(pageKey(input, path, view)),
            loading: false,
            generation: 0,
            showWhitespace: false,
            ...isTestPath(path) && { testView: preferredTestView() },
        }
    }

    /** Reads a diff, or with `more` its next page; `refresh` keeps the page on screen until a different version arrives. */
    function read(diff: FileDiffState, input: DiffInput, more = false, refresh = false) {
        return load(diff, input, more, refresh ? "refresh" : "fresh")
    }

    /**
     * Reads a diff another way, as showing files whole or ignoring whitespace does, in place of any read under way. Its
     * page stays on screen until the new one arrives, so the column keeps its place; lines chosen in it no longer apply.
     */
    function reread(diff: FileDiffState, input: DiffInput) {
        if (unread(diff))
            return Promise.resolve()
        diff.notice = diff.selection?.lineIds.length ? viewChanged : undefined
        diff.selection = undefined
        return load(diff, input, false, "reread")
    }

    async function load(diff: FileDiffState, input: DiffInput, more: boolean, how: "fresh" | "refresh" | "reread") {
        let source = input.source
        if (!source || !options.alive())
            return

        cancel(diff)
        let previous = diff.page
        let generation = diff.generation
        let quiet = how != "fresh" && !!previous
        if (quiet)
            diff.refreshing = true
        else {
            diff.loading = true
            diff.error = undefined
            changed = true
        }

        await new Promise<void>(start => {
            waiting.set(diff, start)
            prioritize()
        })
        if (generation != diff.generation || !options.alive())
            return

        try {
            let result = await options.api.readFileDiff(options.repositoryId, options.requestId(diff), {
                source,
                path: diff.path,
                ...diff.unchanged && { unchanged: true },
                ...input.checkPatch && !diff.unchanged && { checkPatch: true },
                view: diff.view,
                entireFile: input.entireFile,
                ignoreWhitespace: input.ignoreWhitespace,
                inventoryVersion: input.inventoryVersion,
                ...(more && previous ? { offset: previous.nextOffset, expectedVersion: previous.version } : {}),
            })
            if (options.alive() && generation == diff.generation) {
                if (!result.ok)
                    throw new Error(result.error.message)

                let page = result.page
                if (!more && textLength(page) <= 128_000) {
                    let id = pageKey(input, diff.path, diff.view)
                    pages.delete(id)
                    pages.set(id, page)
                    if (pages.size > 16)
                        pages.delete(pages.keys().next().value!)
                }

                if (previous && previous.version != page.version) {
                    // Only a diff with lines chosen has lost anything worth reporting. Lines chosen in the old page while
                    // it was read another way no longer apply either, and what was reported then still holds.
                    if (how == "reread")
                        diff.notice = diff.selection?.lineIds.length ? viewChanged : diff.notice
                    else
                        diff.notice = diff.selection?.lineIds.length ? "File changed. Change Selection cleared." : undefined
                    diff.selection = undefined
                }
                diff.page = more && previous
                    ? { ...page, lines: [...previous.lines, ...page.lines] }
                    : quiet && previous?.version == page.version
                    ? previous
                    : page
            }
        } catch (error) {
            if (options.alive() && generation == diff.generation) {
                diff.error = error instanceof Error ? error.message : String(error)
                diff.selection = undefined
                if (!more)
                    diff.page = undefined
            }
        } finally {
            if (generation == diff.generation) {
                diff.loading = false
                diff.refreshing = false
                // An unchanged quiet read leaves the screen alone.
                running.delete(diff)
                changed ||= !quiet || diff.page != previous || !!diff.error
                settled(diff)
            }
        }
    }

    function select(diff: FileDiffState, ids: number[]) {
        let page = diff.page
        if (!page?.selectable)
            return

        let selection = diff.selection ?? { source: page.source, path: page.file.path, version: page.version, lineIds: [], rename: false }
        let current = new Set(selection.lineIds)
        let remove = ids.every(id => current.has(id))
        for (let id of ids) {
            if (remove)
                current.delete(id)
            else
                current.add(id)
        }
        diff.selection = { ...selection, lineIds: [...current].sort((a, b) => a - b) }
        diff.notice = undefined
        options.update()
    }
}

let viewChanged = "Diff view changed. Change Selection cleared."

function pageKey(input: DiffInput, path: string, view: DiffView) {
    let version = input.workingVersions?.[path] ?? input.inventoryVersion
    return JSON.stringify([input.source, version, path, view, !!input.entireFile, !!input.ignoreWhitespace])
}

function textLength(page: FileDiffPage) {
    let length = 0
    for (let line of page.lines)
        length += line.text.length

    return length
}
