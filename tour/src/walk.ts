import { z } from "zod"
import type { Parsed, WalkSource } from "./format"
import { drawMarks } from "./marks"
import { decodePng, encodePng, pngText } from "./png"

// A walk shows a change's screens in a pull request's description, where anyone can read it, and Laneway reads it back
// as a clickable walk. The description holds what a reader might edit: each screen's number, title and notes, and
// where each note leads. A screenshot holds only its hotspots' areas, under the letters marked on it, and those letters
// are all that tie the two together. So Laneway shows a walk as its description stands now, whoever last edited it.

export let walkKeyword = "laneway-walk"
export let walkVersion = 1

export interface Area {
    x: number
    y: number
    w: number
    h: number
}

export interface Walk {
    /** The walk as Markdown, naming each screenshot by its file beside it. */
    markdown: string
    screenshots: { fileName: string; bytes: Uint8Array }[]
}

/** A screen as a description gives it. */
export interface WalkScreen {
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

type Screen = WalkSource["screens"][number]

let letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
let numberPattern = String.raw`\d+(?:\.\d+)?`
let caption = new RegExp(String.raw`^\*\*(${numberPattern})\s*[·:–—-]\s*(.+?)\*\*\s*$`)
let note = new RegExp(String.raw`^\s*[-*+]\s+\*\*([A-Z])\*\*\s+(.+?)(?:\s*(?:→|->|=>)\s*\*\*(${numberPattern})\*\*)?\s*$`)
let picture = /!\[[^\]]*\]\(\s*<?([^)\s>]+)|<img\b[^>]*\bsrc=["']([^"']+)["']/i

let areas = z.object({
    version: z.literal(walkVersion),
    areas: z.record(z.string().regex(/^[A-Z]$/), z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })),
})

/** Writes a walk from a tour's screens. `read` gives a screenshot's bytes, by its path in the source. */
export function writeWalk(source: WalkSource, read: (image: string) => Uint8Array): Parsed<Walk> {
    let problems = sourceProblems(source)
    let marked = problems.length ? [] : source.screens.map(screen => markedScreenshot(screen, read))
    problems.push(...marked.flatMap(shot => shot.ok ? [] : shot.problems))

    return problems.length ? { ok: false, problems } : {
        ok: true,
        value: {
            markdown: walkMarkdown(source),
            screenshots: marked.flatMap((shot, index) => shot.ok ? [{ fileName: fileName(source.screens[index]!), bytes: shot.value }] : []),
        },
    }
}

/** The screens a description walks through, in its order. A caption without a screenshot under it isn't a screen. */
export function readWalk(markdown: string): WalkScreen[] {
    let lines = markdown.split(/\r?\n/)
    let captions = lines.flatMap((line, index) => caption.test(line) ? [index] : [])
    return captions.flatMap((start, index) => readScreen(lines.slice(start, captions[index + 1])))
}

/** The areas a walk's screenshot holds, by the letters marked on it; none if it isn't one this version reads. */
export function screenshotAreas(bytes: Uint8Array): Record<string, Area> | undefined {
    let text = pngText(bytes, walkKeyword)
    try {
        return text == undefined ? undefined : areas.safeParse(JSON.parse(text)).data?.areas
    } catch {
        return undefined
    }
}

/** Each screen's number, by its id: its step down the flow, then its place across that step when it isn't the first. */
export function walkNumbers(screens: Pick<Screen, "id" | "col" | "row">[]) {
    let steps = [...new Set(screens.map(screen => screen.col))].sort((a, b) => a - b)
    return new Map(steps.flatMap((col, step) =>
        screens
            .filter(screen => screen.col == col)
            .sort((a, b) => a.row - b.row)
            .map((screen, across) => [screen.id, across ? `${step + 1}.${across}` : `${step + 1}`] as const)
    ))
}

function sourceProblems({ screens }: WalkSource) {
    let ids = screens.map(screen => screen.id)
    let places = screens.map(screen => `${screen.col},${screen.row}`)
    return screens.flatMap((screen, index) => {
        let hotspots = screen.hotspots ?? []
        return [
            ...(ids.indexOf(screen.id) == index ? [] : ["another screen has its id"]),
            ...(places.indexOf(places[index]!) == index ? [] : [`another screen is at col ${screen.col}, row ${screen.row}`]),
            ...(hotspots.length > letters.length ? [`a walk letters at most ${letters.length} hotspots on a screen`] : []),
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
            let held = { version: walkVersion, areas: Object.fromEntries(marks.map(({ letter, ...area }) => [letter, area])) }
            return { ok: true, value: encodePng(shot, { [walkKeyword]: JSON.stringify(held) }) }
        }
    } catch (error) {
        return { ok: false, problems: [`${where}: its image couldn't be marked: ${error instanceof Error ? error.message : String(error)}`] }
    }
}

function walkMarkdown(source: WalkSource) {
    let numbers = walkNumbers(source.screens)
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

function readScreen([heading, ...lines]: string[]): WalkScreen[] {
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
