import type { Tour } from "../format"
import { allFileCards, type Card, type Definition, definitions, type Page, pageShowing, shows, stopCards, tourPages } from "./tour-data"

// Where a reader is in a tour: the page, the way back to where they came from, the screens they've clicked through,
// how each file shows, and what to bring into view. Views read its snapshot; it knows nothing of the page's elements,
// so they hand it where the reader had scrolled whenever it might take them elsewhere.

export interface ScreenState {
    screen?: string
    /** The screens clicked through to reach it, from the page's first. */
    trail: string[]
}

export interface CardState {
    mode: "focus" | "full"
    collapsed: boolean
}

export interface TourSnapshot {
    page: number
    /** Where the reader came from, when following the map or a name took them to another page. */
    back?: { page: number; scrollTop: number; screens: ScreenState }
    /** Where the page opens: at the top, where the reader was, or at a file. */
    scrollTop: number
    screens: ScreenState
    /** How the page's cards show where the reader changed them, by card ID. */
    cards: Record<string, CardState>
    /** A file, or a line of it, to bring into view; `serial` rises each time, though it's the same again. */
    target?: { serial: number; card: string; line?: number }
    /** The places a name is defined, for the reader to choose among. */
    chooser?: { name: string; definitions: Definition[] }
    /** Whether a screenshot's clickable areas show, or only under the pointer. */
    showHotspots: boolean
    /** The folder of the reader's checkout, where VS Code links open files. */
    localRoot?: string
}

/** Where a reader's preferences are kept between visits, if anywhere. */
export interface Preferences {
    get(key: string): string | undefined
    set(key: string, value: string): void
}

export interface TourController {
    readonly tour: Tour
    readonly pages: Page[]
    subscribe(listener: () => void): () => void
    snapshot(): TourSnapshot
    /** The cards a page shows, the same objects each time. */
    cards(page: number): Card[]
    goPage(page: number): void
    back(): void
    /** Opens the file a code map node shows: here if this page shows it, else the stop that shows it, else All files. */
    openNode(id: string, scrollTop: number): void
    /** Follows a name to where it's defined, or offers the places when there are several. */
    follow(name: string, file: string, line: number | undefined, scrollTop: number): void
    choose(definition: Definition, scrollTop: number): void
    closeChooser(): void
    setCard(card: string, change: Partial<CardState>): void
    goScreen(id: string): void
    /** Returns to a screen the reader passed on the way to this one. */
    trailTo(index: number): void
    setShowHotspots(shown: boolean): void
    setLocalRoot(root: string): void
}

export function createTourController(tour: Tour, preferences: Preferences, notify: (message: string) => void): TourController {
    let pages = tourPages(tour)
    let listeners = new Set<() => void>()
    let serial = 0
    let state: TourSnapshot = {
        page: 0,
        scrollTop: 0,
        screens: startingScreens(0),
        cards: {},
        showHotspots: preferences.get("showHotspots") != "false",
        ...optional("localRoot", preferences.get("localRoot")),
    }

    function publish(next: Partial<TourSnapshot>) {
        state = { ...state, ...next }
        for (let listener of listeners)
            listener()
    }

    function startingScreens(page: number): ScreenState {
        let shown = pages[page]
        let start = shown?.kind == "overview" ? tour.overview.walkStart : shown?.kind == "stop" ? shown.stop.screens?.[0] : undefined
        return { ...optional("screen", start), trail: start ? [start] : [] }
    }

    // A diff draws its lines again for another page object, so each page's cards are made once.
    let pageCards = new Map<number, Card[]>()
    function cards(page: number) {
        let shown = pages[page]
        let made = pageCards.get(page) ?? (shown?.kind == "stop" ? stopCards(tour, shown.stop) : shown?.kind == "all" ? allFileCards(tour) : [])
        pageCards.set(page, made)
        return made
    }

    function cardState(card: Card): CardState {
        return state.cards[card.id] ?? { mode: card.mode, collapsed: card.collapsed }
    }

    // Leaving for another page keeps the way back, unless the reader is only moving through the pages.
    function leave(page: number, scrollTop: number, changes: Partial<TourSnapshot>) {
        publish({
            back: { page: state.page, scrollTop, screens: state.screens },
            page,
            scrollTop: 0,
            screens: startingScreens(page),
            cards: {},
            target: undefined,
            ...changes,
        })
    }

    // Shows a line of a file in the card that shows the file, on the page that can, switching it to the whole diff
    // when the focused one hides the line.
    function reveal(file: string, line: number, scrollTop: number) {
        let here = cards(state.page).find(card => card.view.file == file)
        let page = here ? state.page : pageShowing(tour, file, line)
        let card = here ?? cards(page).find(candidate => candidate.view.file == file)
        if (!card) {
            notify(`Line ${line} isn't in this tour`)
            return
        }
        let current = here ? cardState(card) : { mode: card.mode, collapsed: card.collapsed }
        let mode = shows(card, current.mode, line) ? current.mode : card.view.focus && shows(card, "focus", line) ? "focus" : "full"
        let target = { serial: ++serial, card: card.id, line }
        if (here)
            publish({ cards: { ...state.cards, [card.id]: { mode, collapsed: false } }, target })
        else
            leave(page, scrollTop, { cards: { [card.id]: { mode, collapsed: false } }, target })
    }

    return {
        tour,
        pages,
        subscribe(listener) {
            listeners.add(listener)
            return () => {
                listeners.delete(listener)
            }
        },
        snapshot: () => state,
        cards,
        goPage(page) {
            if (page < 0 || page >= pages.length || page == state.page)
                return
            publish({ page, back: undefined, scrollTop: 0, screens: startingScreens(page), cards: {}, target: undefined, chooser: undefined })
        },
        back() {
            let back = state.back
            if (back)
                publish({ page: back.page, back: undefined, scrollTop: back.scrollTop, screens: back.screens, cards: {}, target: undefined })
        },
        openNode(id, scrollTop) {
            let card = `file-${id}`
            if (cards(state.page).some(candidate => candidate.id == card)) {
                publish({
                    cards: { ...state.cards, [card]: { ...cardState(cards(state.page).find(candidate => candidate.id == card)!), collapsed: false } },
                    target: { serial: ++serial, card },
                })
                return
            }
            let stops = [...tour.stops.filter(stop => stop.key?.includes(id)), ...tour.stops.filter(stop => stop.nodes.includes(id))]
            let page = stops[0] ? tour.stops.indexOf(stops[0]) + 1 : pages.length - 1
            leave(page, scrollTop, { target: { serial: ++serial, card } })
        },
        follow(name, file, line, scrollTop) {
            let found = definitions(tour, name, file, line)
            if (found.length > 1)
                publish({ chooser: { name, definitions: found } })
            else if (found[0])
                reveal(found[0].file, found[0].line, scrollTop)
        },
        choose(definition, scrollTop) {
            publish({ chooser: undefined })
            reveal(definition.file, definition.line, scrollTop)
        },
        closeChooser() {
            publish({ chooser: undefined })
        },
        setCard(card, change) {
            let current = cards(state.page).find(candidate => candidate.id == card)
            if (current)
                publish({ cards: { ...state.cards, [card]: { ...cardState(current), ...change } } })
        },
        goScreen(id) {
            let at = state.screens.trail.indexOf(id)
            publish({ screens: { screen: id, trail: at >= 0 ? state.screens.trail.slice(0, at + 1) : [...state.screens.trail, id] } })
        },
        trailTo(index) {
            let trail = state.screens.trail.slice(0, index + 1)
            publish({ screens: { ...optional("screen", trail.at(-1)), trail } })
        },
        setShowHotspots(shown) {
            preferences.set("showHotspots", String(shown))
            publish({ showHotspots: shown })
        },
        setLocalRoot(root) {
            preferences.set("localRoot", root)
            publish({ localRoot: root })
        },
    }
}

function optional<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
    return value == undefined ? {} : { [key]: value } as Record<K, V>
}
