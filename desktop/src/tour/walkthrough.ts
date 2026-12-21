import { type FromSchema, type Parsed, readJson } from "./json-schema"
import { drawMarks } from "./marks"
import { decodePng, encodePng, pngText } from "./png"

// A walkthrough shows a change's screens in a pull request's description, where anyone can read it, and Laneway reads it back
// as a clickable walkthrough. The description holds what a reader might edit: each screen's number, title and notes, and
// where each note leads. A screenshot holds only its hotspots' areas, under the letters marked on it, and those letters
// are all that tie the two together. So Laneway shows a walkthrough as its description stands now, whoever last edited it.

export let walkthroughKeyword = "laneway-walkthrough"
export let walkthroughVersion = 1

let id = { type: "string", pattern: String.raw`^[A-Za-z0-9][\w.-]*$` } as const
let text = { type: "string", minLength: 1 } as const

let hotspot = {
    type: "object",
    description: "A clickable area, in the screenshot's pixels",
    properties: {
        x: { type: "number", minimum: 0 },
        y: { type: "number", minimum: 0 },
        w: { type: "number", exclusiveMinimum: 0 },
        h: { type: "number", exclusiveMinimum: 0 },
        label: { ...text, description: "What it does, as its note says" },
        to: { description: "The screen it leads to; without one, its note only says what it does", anyOf: [id, { type: "null" }] },
    },
    required: ["x", "y", "w", "h", "label"],
    additionalProperties: false,
} as const

let screen = {
    type: "object",
    properties: {
        id,
        title: text,
        image: { type: "string", pattern: String.raw`^screens/[\w.-]+\.png$`, description: "A PNG in screens/ beside the file, such as screens/menu.png" },
        col: { type: "number", minimum: 0, description: "Its step down the flow of screens, from 0" },
        row: { type: "number", minimum: 0, description: "Its place across that step, from 0" },
        entry: { ...text, description: "How a user arrives at it" },
        hotspots: { type: "array", items: hotspot },
    },
    required: ["id", "title", "image", "col", "row"],
    additionalProperties: false,
} as const

/** The JSON Schema of the fields a walkthrough is written from. */
export let walkthroughSchema = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: "Screenshot walkthrough source",
    type: "object",
    properties: {
        overview: {
            type: "object",
            properties: { walkIntro: { ...text, description: "How to walk through the app, such as who to sign in as" } },
            additionalProperties: {},
        },
        screens: { type: "array", minItems: 1, items: screen },
    },
    required: ["screens"],
    additionalProperties: {},
} as const

/** What a walkthrough is written from. */
export type WalkthroughSource = FromSchema<typeof walkthroughSchema>

// A tour holds its screens with more than a walkthrough shows of them. Laneway writes a generated tour's walkthrough from the tour.
let tourOnly = ["short", "requests", "path"]

export function parseWalkthroughSource(input: unknown): Parsed<WalkthroughSource> {
    let screens = input && typeof input == "object" && "screens" in input ? input.screens : undefined
    if (Array.isArray(screens)) {
        let walked = screens.map((entry: unknown) =>
            entry && typeof entry == "object" ? Object.fromEntries(Object.entries(entry).filter(([key]) => !tourOnly.includes(key))) : entry
        )
        input = { ...input as object, screens: walked }
    }
    return readJson(walkthroughSchema, input)
}

export interface Area {
    x: number
    y: number
    w: number
    h: number
}

export interface Walkthrough {
    /** The walkthrough as Markdown, naming each screenshot by its file beside it. */
    markdown: string
    screenshots: { fileName: string; bytes: Uint8Array }[]
}

/** A screen as a description gives it. */
export interface WalkthroughScreen {
    /** Its place in the flow, as its caption numbers it: `2` is the second step down, `2.1` the first screen beside it. */
    number: string
    col: number
    row: number
    title: string
    entry?: string
    /** Its screenshot's address, as the description links it. */
    image: string
    hotspots: { letter: string; label: string; to?: string }[]
}

type Screen = WalkthroughSource["screens"][number]

let letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
let numberPattern = String.raw`\d+(?:\.\d+)?`
let caption = new RegExp(String.raw`^\*\*(${numberPattern})\s*[·:–—-]\s*(.+?)\*\*\s*$`)
let note = new RegExp(String.raw`^\s*[-*+]\s+\*\*([A-Z])\*\*\s+(.+?)(?:\s*(?:→|->|=>)\s*\*\*(${numberPattern})\*\*)?\s*$`)
let picture = /!\[[^\]]*\]\(\s*<?([^)\s>]+)|<img\b[^>]*\bsrc=["']([^"']+)["']/i

/** Writes a walkthrough from a tour's screens. `read` gives a screenshot's bytes, by its path in the source. */
export function writeWalkthrough(source: WalkthroughSource, read: (image: string) => Uint8Array): Parsed<Walkthrough> {
    let problems = sourceProblems(source)
    let marked = problems.length ? [] : source.screens.map(screen => markedScreenshot(screen, read))
    problems.push(...marked.flatMap(shot => shot.ok ? [] : shot.problems))

    return problems.length ? { ok: false, problems } : {
        ok: true,
        value: {
            markdown: walkthroughMarkdown(source),
            screenshots: marked.flatMap((shot, index) => shot.ok ? [{ fileName: fileName(source.screens[index]!), bytes: shot.value }] : []),
        },
    }
}

/** The screens a description walks through, in its order. A caption without a screenshot under it isn't a screen. */
export function readWalkthrough(markdown: string): WalkthroughScreen[] {
    let lines = markdown.split(/\r?\n/)
    let captions = lines.flatMap((line, index) => caption.test(line) ? [index] : [])
    return captions.flatMap((start, index) => readScreen(lines.slice(start, captions[index + 1])))
}

/** The areas a walkthrough's screenshot holds, by the letters marked on it; none if it isn't one this version reads. */
export function screenshotAreas(bytes: Uint8Array): Record<string, Area> | undefined {
    let text = pngText(bytes, walkthroughKeyword)
    try {
        return text == undefined ? undefined : heldAreas(JSON.parse(text))
    } catch {
        return undefined
    }
}

function heldAreas(held: unknown) {
    if (!isRecord(held) || held.version !== walkthroughVersion || !isRecord(held.areas))
        return undefined
    let given = Object.entries(held.areas)
    let areas = given.flatMap(([letter, area]) =>
        /^[A-Z]$/.test(letter) && isArea(area) ? [[letter, { x: area.x, y: area.y, w: area.w, h: area.h }] as const] : []
    )
    return areas.length == given.length ? Object.fromEntries(areas) : undefined
}

function isArea(value: unknown): value is Area {
    return isRecord(value) && ["x", "y", "w", "h"].every(side => Number.isFinite(value[side]))
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value == "object" && value != null && !Array.isArray(value)
}

/** Each screen's number, by its id: its step down the flow, then its place across that step when it isn't the first. */
export function walkthroughNumbers(screens: Pick<Screen, "id" | "col" | "row">[]) {
    let steps = [...new Set(screens.map(screen => screen.col))].sort((a, b) => a - b)
    return new Map(steps.flatMap((col, step) =>
        screens
            .filter(screen => screen.col == col)
            .sort((a, b) => a.row - b.row)
            .map((screen, across) => [screen.id, across ? `${step + 1}.${across}` : `${step + 1}`] as const)
    ))
}

function sourceProblems({ screens }: WalkthroughSource) {
    let ids = screens.map(screen => screen.id)
    let places = screens.map(screen => `${screen.col},${screen.row}`)
    return screens.flatMap((screen, index) => {
        let hotspots = screen.hotspots ?? []
        return [
            ...(ids.indexOf(screen.id) == index ? [] : ["another screen has its id"]),
            ...(places.indexOf(places[index]!) == index ? [] : [`another screen is at col ${screen.col}, row ${screen.row}`]),
            ...(hotspots.length > letters.length ? [`a walkthrough letters at most ${letters.length} hotspots on a screen`] : []),
            ...hotspots.flatMap(hotspot => hotspot.to && !ids.includes(hotspot.to) ? [`unknown target ${hotspot.to}`] : []),
        ].map(problem => `screen ${screen.id}: ${problem}`)
    })
}

function markedScreenshot(screen: Screen, read: (image: string) => Uint8Array): Parsed<Uint8Array> {
    let where = `screen ${screen.id}`
    let hotspots = screen.hotspots ?? []
    let marks = hotspots.map(({ x, y, w, h }, index) => ({ letter: letters[index]!, x, y, w, h }))
    try {
        let shot = decodePng(read(screen.image))
        let past = hotspots.filter(hotspot => hotspot.x + hotspot.w > shot.width || hotspot.y + hotspot.h > shot.height)
        if (past.length) {
            let size = `${shot.width}×${shot.height}`
            return { ok: false, problems: past.map(hotspot => `${where}: the hotspot "${hotspot.label}" runs past the ${size} screenshot`) }
        } else {
            drawMarks(shot, marks)
            let held = { version: walkthroughVersion, areas: Object.fromEntries(marks.map(({ letter, ...area }) => [letter, area])) }
            return { ok: true, value: encodePng(shot, { [walkthroughKeyword]: JSON.stringify(held) }) }
        }
    } catch (error) {
        return { ok: false, problems: [`${where}: its image couldn't be marked: ${error instanceof Error ? error.message : String(error)}`] }
    }
}

function walkthroughMarkdown(source: WalkthroughSource) {
    let numbers = walkthroughNumbers(source.screens)
    let ordered = [...source.screens].sort((a, b) => a.col - b.col || a.row - b.row)
    let paragraphs = ordered.flatMap(
        screen => [
            `**${numbers.get(screen.id)} · ${line(screen.title)}**`,
            screen.entry,
            `![${line(screen.title)}](./${fileName(screen)})`,
            screen.hotspots?.map((hotspot, index) => {
                let leads = hotspot.to ? ` → **${numbers.get(hotspot.to)}**` : ""
                return `- **${letters[index]}** ${line(hotspot.label)}${leads}`
            }).join("\n"),
        ],
    )
    return [source.overview?.walkIntro, ...paragraphs].filter(Boolean).join("\n\n") + "\n"
}

/** Two screens can share a screenshot and mark it differently, so a marked one is named for its screen. */
function fileName(screen: Screen) {
    return `${screen.id}.png`
}

/** A caption or note is one line of a description. */
function line(text: string) {
    return text.replace(/\s+/g, " ")
}

function readScreen([heading, ...lines]: string[]): WalkthroughScreen[] {
    let [, number, title] = caption.exec(heading!)!
    let shot = lines.findIndex(line => picture.test(line))
    if (shot < 0)
        return []

    let image = picture.exec(lines[shot]!)!
    let after = lines.slice(shot + 1)
    let end = after.findIndex(line => line.trim() != "" && !note.test(line))
    let notes = (end < 0 ? after : after.slice(0, end)).map(line => note.exec(line)).filter(match => match != null)
    let [step, across = 0] = number!.split(".").map(Number)
    return [{
        number: number!,
        col: step! - 1,
        row: across,
        title: title!,
        entry: lines.slice(0, shot).join("\n").trim() || undefined,
        image: (image[1] ?? image[2])!,
        hotspots: notes.map(([, letter, label, to]) => ({ letter: letter!, label: label!, to })),
    }]
}
