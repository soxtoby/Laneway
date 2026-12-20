import { type StackKey, stackKey, type Tour, type TourFile, type TourView } from "../../../tour/format"

// What a tour's pages show, worked out from the tour alone.

export type Page = { kind: "overview" } | { kind: "stop"; stop: Tour["stops"][number]; number: number } | { kind: "all" }

export let tierLabels = { look: "Look closely", core: "Core", supporting: "Supporting" } as const
export let tiers = ["look", "core", "supporting"] as const

/** The overview, each stop in turn, then every file. */
export function tourPages(tour: Tour): Page[] {
    return [{ kind: "overview" }, ...tour.stops.map((stop, index): Page => ({ kind: "stop", stop, number: index + 1 })), { kind: "all" }]
}

export function pageTitle(page: Page) {
    return page.kind == "overview" ? "the overview" : page.kind == "all" ? "All files" : `step ${page.number}: ${page.stop.title}`
}

/** A stack entry's place in the stack, which picks its colour; none for a file the tour shows unchanged. */
export function prIndex(tour: Tour, pr: StackKey | undefined) {
    let index = stackIndex(tour, pr)
    return index < 0 ? undefined : index % 6
}

/** A stack entry's place in the stack, from the base up, or -1 for none. */
export function stackIndex(tour: Tour, pr: StackKey | undefined) {
    return pr == undefined ? -1 : tour.stack.findIndex(entry => stackKey(entry) == pr)
}

/**
 * The folder the code map's files share, which paths leave out where they're shown: a tour of one project in a larger
 * repository reads its paths from that project. A path outside it shows whole.
 */
export function sharedFolder(tour: Tour) {
    let folders = tour.nodes.map(node => tour.files[node.view.file]?.path.split("/").slice(0, -1) ?? [])
    let shared = folders[0] ?? []
    for (let folder of folders) {
        let length = 0
        while (length < shared.length && length < folder.length && shared[length] == folder[length])
            length++
        shared = shared.slice(0, length)
    }
    return shared.length ? `${shared.join("/")}/` : ""
}

export function displayPath(tour: Tour, path: string) {
    let folder = sharedFolder(tour)
    return path.startsWith(folder) ? path.slice(folder.length) : path
}

/** Nodes down the code map's lanes, then along each lane. */
export function byFlow(tour: Tour) {
    let lanes = new Map(tour.lanes.map((lane, index) => [lane.id, index]))
    return (a: Tour["nodes"][number], b: Tour["nodes"][number]) => (lanes.get(a.lane) ?? 0) - (lanes.get(b.lane) ?? 0) || a.row - b.row
}

export function nodeById(tour: Tour, id: string) {
    return tour.nodes.find(node => node.id == id)
}

/** A file card on a page: what it shows, and what it says about it. */
export interface Card {
    id: string
    view: TourView
    file: TourFile
    summary?: string
    /** The code map node it shows, which the map marks as it's read. */
    node?: string
    collapsed: boolean
    /** How it opens: focused, or with its whole diff. */
    mode: "focus" | "full"
}

export function stopCards(tour: Tour, stop: Tour["stops"][number]): Card[] {
    return stop.nodes.flatMap(id => {
        let node = nodeById(tour, id)
        if (!node)
            return []
        let key = stop.key?.includes(id) ?? false
        let view = stop.views[id] ?? node.view
        return [{
            id: `file-${id}`,
            view,
            file: tour.files[view.file]!,
            summary: key ? stop.notes?.[id] ?? node.summary : stop.notes?.[id],
            node: id,
            collapsed: !key,
            mode: "focus",
        }]
    })
}

/** The documents, each as its whole diff, which the overview shows under their titles. */
export function documentCards(tour: Tour, summary?: (document: Tour["documents"][number]) => string): Card[] {
    return tour.documents.map((document, index): Card => ({
        id: `document-${index}`,
        view: document.view,
        file: tour.files[document.file]!,
        ...summary ? { summary: summary(document) } : {},
        collapsed: false,
        mode: "focus",
    }))
}

/** Every file: the code map's in its flow, then the documents, then the other files. */
export function allFileCards(tour: Tour): Card[] {
    let nodes = [...tour.nodes].sort(byFlow(tour)).map((node): Card => {
        let file = tour.files[node.view.file]!
        return { id: `file-${node.id}`, view: node.view, file, summary: node.summary, node: node.id, collapsed: false, mode: file.patch ? "full" : "focus" }
    })
    let documents = documentCards(tour, document => `${document.title}, also shown on the overview.`)
    let others = tour.otherFiles.map((other, index): Card => ({
        id: `other-${index}`,
        view: other.view,
        file: tour.files[other.file]!,
        summary: other.note,
        collapsed: false,
        mode: "focus",
    }))
    return [...nodes, ...documents, ...others]
}

/** Whether a card in this mode shows a line of the new file. */
export function shows(card: Pick<Card, "view" | "file">, mode: "focus" | "full", line: number) {
    if (mode == "focus")
        return card.view.focus?.lines.includes(line) ?? false
    return card.file.patch ? card.file.hunkLines.includes(line) : card.file.contents != undefined
}

/**
 * The page that can show a file's line: a stop that shows the file's diff, then one that only names it, then All
 * files. Returns the page's index.
 */
export function pageShowing(tour: Tour, file: string, line: number) {
    let named = tour.stops.flatMap(stop => stop.nodes.map(id => ({ stop, id, key: stop.key?.includes(id) ?? false })))
    for (let { stop, id } of [...named.filter(entry => entry.key), ...named.filter(entry => !entry.key)]) {
        let node = nodeById(tour, id)
        let view = node && (stop.views[id] ?? node.view)
        let card = view && { view, file: tour.files[view.file]! }
        if (view && card && view.file == file && (shows(card, "focus", line) || shows(card, "full", line)))
            return tour.stops.indexOf(stop) + 1
    }
    return tour.stops.length + 1
}

/** Where a name is defined: once per place, whichever pull requests show it there. */
export interface Definition {
    file: string
    path: string
    line: number
}

/**
 * The definitions a use of `name` in `file` at `line` leads to: every place it's defined but this one. A place two
 * pull requests both show leads to the reader's own pull request's version, or else to the latest one.
 */
export function definitions(tour: Tour, name: string, file: string, line?: number): Definition[] {
    let from = tour.files[file]
    let found = Object.hasOwn(tour.symbols, name) ? tour.symbols[name]! : []
    let places = new Map<string, Definition & { pr?: StackKey }>()
    for (let candidate of found) {
        let defined = tour.files[candidate.file]
        if (!defined || (defined.path == from?.path && candidate.line == line))
            continue
        let place = `${defined.path}:${candidate.line}`
        let known = places.get(place)
        let better = !known || defined.pr == from?.pr || (known.pr != from?.pr && stackIndex(tour, defined.pr) > stackIndex(tour, known.pr))
        if (better)
            places.set(place, { file: candidate.file, path: defined.path, line: candidate.line, pr: defined.pr })
    }
    return [...places.values()].map(({ file, path, line }) => ({ file, path, line }))
}
