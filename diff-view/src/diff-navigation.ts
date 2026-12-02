import type { FileDiffPage } from "@laneway/shared"

export type DiffSide = "additions" | "deletions"

export interface DiffLocation {
    path: string
    line: number
    side: DiffSide
    offset?: number
}

export interface NavigationFile {
    path: string
    page?: FileDiffPage
    loading: boolean
    error?: string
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

/** Search and line navigation over a column's data, including pages and files that have not been drawn. */
export function createDiffNavigation(read: (path: string, more: boolean) => void, show: (target: DiffLocation) => void) {
    let state: DiffNavigationState = { query: "", line: "", matches: [], index: -1, loading: false }
    let files: NavigationFile[] = []
    let listeners = new Set<() => void>()
    let pendingLine: number | undefined
    let pendingStep: 1 | -1 | undefined
    let serial = 0
    let origin: string | undefined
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
            })
            files = next
            if (changed && state.mode)
                refresh()
        },
        open(mode: "find" | "line", current: { path: string; side: DiffSide } | undefined) {
            origin = current?.path
            pendingLine = undefined
            pendingStep = undefined
            publish({ mode, current, error: undefined, target: undefined, index: -1 })
            if (mode == "find")
                refresh()
        },
        close() {
            pendingLine = undefined
            pendingStep = undefined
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
        let loading = requested.some(file => !file.error && (file.loading || !file.page || file.page.nextOffset != undefined))
        let errors = requested.filter(file => file.error)
        publish({ loading, error: errors.length ? `Could not read ${errors.map(file => file.path).join(", ")}. Retry the diff to continue.` : undefined })
        if (loading) {
            requested.filter(file => !file.loading && !file.error && (!file.page || file.page.nextOffset != undefined))
                .forEach(file => read(file.path, !!file.page))
        } else if (pendingLine != undefined && state.current) {
            let line = pendingLine
            pendingLine = undefined
            if (!errors.length && requested.length)
                reveal({ ...state.current, line })
            else if (!requested.length)
                publish({ error: "This file has no text diff." })
        } else if (searching) {
            let matches = files.flatMap(file => file.page ? searchDiff(file.page, state.query) : [])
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
    return left.path == right?.path && left.line == right.line && left.side == right.side && left.offset == right.offset
}
