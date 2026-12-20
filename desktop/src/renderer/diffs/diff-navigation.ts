import type { DiffLayout, FileDiffPage } from "@laneway/shared"
import { type MarkdownVersions, type RenderedMarkdown, renderMarkdown } from "./markdown-files"
import { searchMarkdown } from "./markdown-search"

export type DiffSide = "additions" | "deletions"

export interface DiffLocation {
    path: string
    line: number
    side: DiffSide
    offset?: number
    /** Rendered Markdown's block index; source locations have none. */
    block?: number
}

export interface NavigationFile {
    path: string
    page?: FileDiffPage
    loading: boolean
    error?: string
    rendered?: DiffLayout
}

export interface DiffNavigationState {
    mode?: "find" | "line"
    query: string
    line: string
    current?: { path: string; side: DiffSide }
    matches: DiffLocation[]
    index: number
    loading: boolean
    error?: string
    target?: DiffLocation & { serial: number }
}

type DocumentRead = { document?: RenderedMarkdown; error?: string }

/** Search and line navigation over a column's data, including pages and files that have not been drawn. */
export function createDiffNavigation(
    read: (path: string, more: boolean) => void,
    show: (target: DiffLocation) => void,
    readMarkdown?: (page: FileDiffPage, signal: AbortSignal) => Promise<MarkdownVersions>,
) {
    let state: DiffNavigationState = { query: "", line: "", matches: [], index: -1, loading: false }
    let files: NavigationFile[] = []
    let listeners = new Set<() => void>()
    let pendingLine: number | undefined
    let pendingStep: 1 | -1 | undefined
    let serial = 0
    let origin: string | undefined
    let documents = new WeakMap<FileDiffPage, DocumentRead>()
    let requests = new AbortController()
    return {
        snapshot: () => state,
        subscribe(listener: () => void) {
            listeners.add(listener)
            return () => {
                listeners.delete(listener)
            }
        },
        update(next: NavigationFile[]) {
            let changed = next.length != files.length || next.some((file, index) => {
                let previous = files[index]
                return file.path != previous?.path || file.page != previous.page || file.loading != previous.loading || file.error != previous.error
                    || file.rendered != previous.rendered
            })
            files = next
            if (changed && state.mode)
                refresh()
        },
        open(mode: "find" | "line", current: { path: string; side: DiffSide } | undefined) {
            origin = current?.path
            pendingLine = undefined
            pendingStep = undefined
            publish({ mode, current: current && { path: current.path, side: current.side }, error: undefined, target: undefined, index: -1 })
            if (mode == "find")
                refresh()
        },
        close() {
            pendingLine = undefined
            pendingStep = undefined
            requests.abort()
            requests = new AbortController()
            documents = new WeakMap()
            publish({ mode: undefined, target: undefined, loading: false, error: undefined })
        },
        search(query: string) {
            publish({ query, index: -1, target: undefined, error: undefined })
            refresh()
        },
        setLine(line: string) {
            publish({ line, error: undefined })
        },
        go() {
            let line = Number(state.line)
            if (!/^\d+$/.test(state.line.trim()) || !Number.isSafeInteger(line) || line < 1)
                publish({ error: "Enter a positive line number." })
            else if (!state.current)
                publish({ error: "Choose a file first." })
            else {
                pendingLine = line
                refresh()
            }
        },
        next(direction: 1 | -1) {
            if (!state.query || state.loading)
                return
            pendingLine = undefined
            pendingStep = direction
            publish({ mode: "find", error: undefined })
            refresh()
        },
        failed(targetSerial: number, message: string) {
            if (state.target?.serial == targetSerial)
                publish({ error: message })
        },
    }

    function publish(change: Partial<DiffNavigationState>) {
        state = { ...state, ...change }
        listeners.forEach(listener => listener())
    }

    function reveal(location: DiffLocation) {
        publish({ target: { ...location, serial: ++serial } })
        show(location)
    }

    function refresh() {
        let searching = state.mode == "find" && state.query.length > 0
        let requested = searching ? files : pendingLine != undefined ? files.filter(file => file.path == state.current?.path) : []
        let rendered = (file: NavigationFile) => searching && file.rendered && readMarkdown
        requested.filter(file => rendered(file) && file.page && !file.loading && !file.error && !documents.has(file.page)).forEach(file =>
            void loadDocument(file.page!)
        )
        let loading = requested.some(file =>
            !file.error && (file.loading || !file.page
                || (rendered(file) ? !documents.get(file.page)?.document && !documents.get(file.page)?.error : file.page.nextOffset != undefined))
        )
        let errors = requested.filter(file => file.error || rendered(file) && file.page && documents.get(file.page)?.error)
        publish({ loading, error: errors.length ? `Could not read ${errors.map(file => file.path).join(", ")}. Retry the diff to continue.` : undefined })
        if (loading) {
            requested.filter(file => !file.loading && !file.error && (!file.page || !rendered(file) && file.page.nextOffset != undefined))
                .forEach(file => read(file.path, !!file.page))
        } else if (pendingLine != undefined && state.current) {
            let line = pendingLine
            pendingLine = undefined
            if (!errors.length && requested.length)
                reveal({ ...state.current, line })
            else if (!requested.length)
                publish({ error: "This file has no text diff." })
        } else if (searching) {
            let matches = files.flatMap(file => {
                let document = file.page && documents.get(file.page)?.document
                return rendered(file)
                    ? document ? searchMarkdown(document, file.path, file.rendered!, state.query) : []
                    : file.page
                    ? searchDiff(file.page, state.query)
                    : []
            })
            let previous = state.matches[state.index]
            let index = previous ? matches.findIndex(match => sameLocation(match, previous)) : -1
            if (index >= 0 && pendingStep)
                index = (index + pendingStep + matches.length) % matches.length
            if (index < 0 && matches.length) {
                let originIndex = files.findIndex(file => file.path == origin)
                let fileIndexes = new Map(files.map((file, index) => [file.path, index]))
                index = Math.max(
                    0,
                    matches.findIndex(match => fileIndexes.get(match.path)! >= originIndex),
                )
            }
            let moved = index >= 0 && (pendingStep != undefined || !sameLocation(matches[index]!, state.target))
            pendingStep = undefined
            publish({ matches, index, target: index >= 0 ? state.target : undefined })
            if (moved)
                reveal(matches[index]!)
        } else if (state.mode == "find") {
            publish({ matches: [], index: -1 })
        }
    }

    async function loadDocument(page: FileDiffPage) {
        let loaded: DocumentRead = {}
        let { signal } = requests
        documents.set(page, loaded)
        try {
            loaded.document = await renderMarkdown(readMarkdown!(page, signal), signal)
        } catch (error) {
            loaded.error = error instanceof Error ? error.message : String(error)
        }
        if (!signal.aborted && state.mode == "find" && files.some(file => file.page == page && file.rendered))
            refresh()
    }
}

export type DiffNavigation = ReturnType<typeof createDiffNavigation>

/** Context lines count once, even in split layout; both changed sides remain searchable. */
export function searchDiff(page: FileDiffPage, query: string): DiffLocation[] {
    if (!query)
        return []
    return page.lines.flatMap(line => {
        let number = line.kind == "deletion" ? line.oldLine : line.newLine
        return number == undefined ? [] : matchOffsets(line.text, query).map(offset => ({
            path: page.file.path,
            line: number,
            side: line.kind == "deletion" ? "deletions" as const : "additions" as const,
            offset,
        }))
    })
}

export function matchOffsets(text: string, query: string) {
    if (!query)
        return []
    // Escaping a literal for a case-insensitive regexp keeps offsets in the original text, including Unicode.
    let pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi")
    return [...text.matchAll(pattern)].map(match => match.index)
}

function sameLocation(left: DiffLocation, right?: DiffLocation) {
    return left.path == right?.path && left.line == right.line && left.side == right.side && left.offset == right.offset && left.block == right.block
}
