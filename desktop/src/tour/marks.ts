import { letterStrokes, type Point, type Stroke } from "./letters"
import type { Picture } from "./png"

// A walkthrough's screenshots are read in a pull request's description, which can't draw over a picture, so each hotspot's
// letter is drawn into the picture itself. It goes beside the hotspot and never on it: an element's border and the
// space around it are often what's being reviewed.

export interface Mark {
    letter: string
    x: number
    y: number
    w: number
    h: number
}

type Color = [red: number, green: number, blue: number]

/** Laneway's amber and the dark ink it draws on it, as its theme gives them: --tint and --highlight-foreground. */
let amber: Color = [224, 147, 14]
let ink: Color = [27, 18, 4]
/** What a badge's place costs when it covers another badge, or comes within the gap kept around a hotspot. */
let coversBadge = 2_000_000
let touchesHotspot = 1_000_000

/** Badges each area with its letter, beside it. Every badge is placed before any is drawn, on the screenshot as captured. */
export function drawMarks(picture: Picture, marks: Mark[]) {
    // A description shows a wide screenshot at about half its size, so badges grow with it to stay readable there.
    let radius = Math.max(13, picture.width / 70)
    let centers: Point[] = []
    for (let mark of marks)
        centers.push(badgeCenter(picture, mark, marks, centers, radius, radius * 0.3))

    centers.forEach((center, index) => badge(picture, marks[index]!.letter, center, radius))
}

/**
 * The place around the area that covers the least: clear of every hotspot and badge when one is, and then over the
 * flattest part of the screenshot, earlier places winning a tie.
 */
function badgeCenter(picture: Picture, mark: Mark, marks: Mark[], badges: Point[], radius: number, gapPx: number) {
    let reach = radius + gapPx
    let diagonal = reach / Math.SQRT2
    let [left, top, right, bottom, middle] = [mark.x, mark.y, mark.x + mark.w, mark.y + mark.h, mark.y + mark.h / 2]
    let places = [
        { x: left - diagonal, y: top - diagonal },
        { x: left - reach, y: middle },
        { x: left + radius, y: top - reach },
        { x: left - diagonal, y: bottom + diagonal },
        { x: left + radius, y: bottom + reach },
        { x: right + diagonal, y: top - diagonal },
        { x: right + reach, y: middle },
        { x: right + diagonal, y: bottom + diagonal },
    ].map(place => ({
        x: Math.max(radius, Math.min(place.x, picture.width - radius)),
        y: Math.max(radius, Math.min(place.y, picture.height - radius)),
    }))

    let costs = places.map(place =>
        (badges.some(other => Math.hypot(other.x - place.x, other.y - place.y) < radius * 2) ? coversBadge : 0)
        + (marks.some(other => distance(place, other) < reach - 0.5) ? touchesHotspot : 0)
        + detail(picture, place, radius)
    )
    return places[costs.indexOf(Math.min(...costs))]!
}

function distance(point: Point, { x, y, w, h }: Mark) {
    return Math.hypot(Math.max(x - point.x, 0, point.x - (x + w)), Math.max(y - point.y, 0, point.y - (y + h)))
}

/** How much the screenshot varies under a badge there, in whole steps of brightness, so faint noise doesn't choose. */
function detail(picture: Picture, center: Point, radius: number) {
    let brightnesses: number[] = []
    for (let y = Math.floor(center.y - radius); y < center.y + radius; y++) {
        for (let x = Math.floor(center.x - radius); x < center.x + radius; x++) {
            let at = (y * picture.width + x) * 4
            brightnesses.push(picture.pixels[at]! + picture.pixels[at + 1]! + picture.pixels[at + 2]!)
        }
    }
    let total = 0
    for (let brightness of brightnesses)
        total += brightness
    let spread = 0
    for (let brightness of brightnesses)
        spread += Math.abs(brightness - total / brightnesses.length)
    return Math.round(spread / brightnesses.length)
}

/** An amber disc ringed in ink, which keeps its edge on a light screen as amber alone keeps it on a dark one. */
function badge(picture: Picture, letter: string, center: Point, radius: number) {
    disc(picture, center, radius, ink)
    disc(picture, center, radius * 0.9, amber)
    letterStrokes(letter).forEach(stroke => line(picture, center, stroke, radius, radius * 0.09))
}

function disc(picture: Picture, center: Point, radius: number, color: Color) {
    nearby(center, radius).forEach(pixel => paint(picture, pixel, color, radius - Math.hypot(pixel.x + 0.5 - center.x, pixel.y + 0.5 - center.y) + 0.5))
}

/** A round-ended line of ink along a letter's stroke, a letter being as tall as its badge's radius. */
function line(picture: Picture, center: Point, { from, to }: Stroke, heightPx: number, halfWidthPx: number) {
    let start = { x: center.x + from.x * heightPx, y: center.y + from.y * heightPx }
    let run = { x: (to.x - from.x) * heightPx, y: (to.y - from.y) * heightPx }
    let length = run.x ** 2 + run.y ** 2
    nearby(center, heightPx).forEach(pixel => {
        let offset = { x: pixel.x + 0.5 - start.x, y: pixel.y + 0.5 - start.y }
        let along = length ? Math.max(0, Math.min(1, (offset.x * run.x + offset.y * run.y) / length)) : 0
        paint(picture, pixel, ink, halfWidthPx - Math.hypot(offset.x - run.x * along, offset.y - run.y * along) + 0.5)
    })
}

function nearby(center: Point, reach: number) {
    let [left, top, size] = [Math.floor(center.x - reach), Math.floor(center.y - reach), Math.ceil(reach * 2) + 1]
    return Array.from({ length: size * size }, (_, index) => ({ x: left + index % size, y: top + Math.floor(index / size) }))
}

/** Lays a color over a pixel, as far as `cover` says: none of it at 0 or below, all of it at 1 or above. */
function paint(picture: Picture, { x, y }: Point, color: Color, cover: number) {
    let opacity = Math.min(1, cover)
    if (x < 0 || y < 0 || x >= picture.width || y >= picture.height || opacity <= 0)
        return

    let at = (y * picture.width + x) * 4
    color.forEach((channel, index) => {
        picture.pixels[at + index] = Math.round(picture.pixels[at + index]! * (1 - opacity) + channel * opacity)
    })
    picture.pixels[at + 3] = Math.max(picture.pixels[at + 3]!, Math.round(opacity * 255))
}
