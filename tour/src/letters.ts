// The capital letters a walkthrough's badges show, as the strokes of a pen: Laneway draws its own, since the tool carries no
// font and can't count on one where it runs. A letter is one unit tall, and its strokes are centered on its middle.

export interface Point {
    x: number
    y: number
}

export interface Stroke {
    from: Point
    to: Point
}

let curveSteps = 12

/** The straight strokes that draw a letter, its curves as runs of short ones. */
export function letterStrokes(letter: string): Stroke[] {
    let strokes: Stroke[] = []
    let pen: Point = { x: 0, y: 0 }
    for (let [, command, numbers] of paths[letter]!.matchAll(/([MLC])([^MLC]*)/g)) {
        let points = pairs(numbers!.trim().split(/[\s,]+/).map(Number))
        if (command == "L")
            strokes.push({ from: pen, to: points[0]! })
        else if (command == "C")
            strokes.push(...curve(pen, points[0]!, points[1]!, points[2]!))
        pen = points.at(-1)!
    }

    return centered(strokes)
}

function pairs(numbers: number[]) {
    return Array.from({ length: numbers.length / 2 }, (_, index) => ({ x: numbers[index * 2]!, y: numbers[index * 2 + 1]! }))
}

function curve(from: Point, control: Point, nextControl: Point, to: Point) {
    let points = Array.from({ length: curveSteps + 1 }, (_, step) => {
        let along = step / curveSteps
        let weights = [(1 - along) ** 3, 3 * (1 - along) ** 2 * along, 3 * (1 - along) * along ** 2, along ** 3]
        return {
            x: weights[0]! * from.x + weights[1]! * control.x + weights[2]! * nextControl.x + weights[3]! * to.x,
            y: weights[0]! * from.y + weights[1]! * control.y + weights[2]! * nextControl.y + weights[3]! * to.y,
        }
    })
    return points.slice(1).map((point, index) => ({ from: points[index]!, to: point }))
}

function centered(strokes: Stroke[]) {
    let points = strokes.flatMap(stroke => [stroke.from, stroke.to])
    let middle = {
        x: (Math.min(...points.map(point => point.x)) + Math.max(...points.map(point => point.x))) / 2,
        y: 0.5,
    }
    let moved = (point: Point) => ({ x: point.x - middle.x, y: point.y - middle.y })
    return strokes.map(stroke => ({ from: moved(stroke.from), to: moved(stroke.to) }))
}

/** Each letter's pen: M moves it, L draws a line, and C a curve by two control points, from the top left of the letter. */
let paths: Record<string, string> = {
    A: "M0,1 L0.36,0 L0.72,1 M0.13,0.66 L0.59,0.66",
    B: "M0,1 L0,0 L0.3,0 C0.43,0 0.54,0.11 0.54,0.24 C0.54,0.37 0.43,0.48 0.3,0.48 L0,0.48 M0.3,0.48 C0.46,0.48 0.58,0.6 0.58,0.74 C0.58,0.88 0.46,1 0.32,1 L0,1",
    C: "M0.64,0.2 C0.57,0.08 0.47,0 0.36,0 C0.16,0 0,0.22 0,0.5 C0,0.78 0.16,1 0.36,1 C0.47,1 0.57,0.92 0.64,0.8",
    D: "M0,0 L0,1 L0.2,1 C0.44,1 0.64,0.78 0.64,0.5 C0.64,0.22 0.44,0 0.2,0 L0,0",
    E: "M0.52,0 L0,0 L0,1 L0.52,1 M0,0.48 L0.44,0.48",
    F: "M0.5,0 L0,0 L0,1 M0,0.5 L0.42,0.5",
    G: "M0.64,0.2 C0.57,0.08 0.47,0 0.36,0 C0.16,0 0,0.22 0,0.5 C0,0.78 0.16,1 0.36,1 C0.52,1 0.66,0.88 0.66,0.72 L0.66,0.54 L0.38,0.54",
    H: "M0,0 L0,1 M0.62,0 L0.62,1 M0,0.48 L0.62,0.48",
    I: "M0,0 L0,1",
    J: "M0.42,0 L0.42,0.74 C0.42,0.9 0.33,1 0.2,1 C0.1,1 0.03,0.94 0,0.84",
    K: "M0,0 L0,1 M0.58,0 L0,0.62 M0.21,0.4 L0.6,1",
    L: "M0,0 L0,1 L0.48,1",
    M: "M0,1 L0,0 L0.39,0.62 L0.78,0 L0.78,1",
    N: "M0,1 L0,0 L0.64,1 L0.64,0",
    O: "M0.37,0 C0.574,0 0.74,0.224 0.74,0.5 C0.74,0.776 0.574,1 0.37,1 C0.166,1 0,0.776 0,0.5 C0,0.224 0.166,0 0.37,0",
    P: "M0,1 L0,0 L0.28,0 C0.426,0 0.56,0.119 0.56,0.265 C0.56,0.411 0.426,0.53 0.28,0.53 L0,0.53",
    Q: "M0.37,0 C0.574,0 0.74,0.224 0.74,0.5 C0.74,0.776 0.574,1 0.37,1 C0.166,1 0,0.776 0,0.5 C0,0.224 0.166,0 0.37,0 M0.46,0.74 L0.72,1.02",
    R: "M0,1 L0,0 L0.28,0 C0.426,0 0.54,0.115 0.54,0.26 C0.54,0.405 0.426,0.52 0.28,0.52 L0,0.52 M0.3,0.52 L0.58,1",
    S: "M0.52,0.18 C0.47,0.07 0.39,0 0.28,0 C0.14,0 0.03,0.11 0.03,0.25 C0.03,0.4 0.16,0.45 0.28,0.49 C0.42,0.53 0.55,0.58 0.55,0.74 C0.55,0.89 0.43,1 0.28,1 C0.16,1 0.06,0.93 0,0.82",
    T: "M0,0 L0.6,0 M0.3,0 L0.3,1",
    U: "M0,0 L0,0.68 C0,0.86 0.13,1 0.31,1 C0.49,1 0.62,0.86 0.62,0.68 L0.62,0",
    V: "M0,0 L0.35,1 L0.7,0",
    W: "M0,0 L0.24,1 L0.48,0.2 L0.72,1 L0.96,0",
    X: "M0,0 L0.62,1 M0.62,0 L0,1",
    Y: "M0,0 L0.33,0.52 L0.66,0 M0.33,0.52 L0.33,1",
    Z: "M0,0 L0.58,0 L0,1 L0.58,1",
}
