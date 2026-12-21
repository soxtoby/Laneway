import { describe, expect, test } from "bun:test"
import { decodePng, encodePng } from "../../src/tour/png"
import { parseWalkthroughSource, readWalkthrough, screenshotAreas, walkthroughKeyword, type WalkthroughSource, writeWalkthrough } from "../../src/tour/walkthrough"
import { paintedPng, png } from "./fixtures"

describe("parseWalkthroughSource", () => {
    test("reads a walkthrough's fields, trimming its text", () => {
        let result = parseWalkthroughSource({
            overview: { walkIntro: " Open the menu.\n" },
            screens: [{ ...listScreen, title: " Shopping list ", hotspots: [{ x: 0, y: 0, w: 1, h: 1, label: " Add an item ", to: null }] }],
        })

        expect(result).toEqual({
            ok: true,
            value: {
                overview: { walkIntro: "Open the menu." },
                screens: [{ ...listScreen, hotspots: [{ x: 0, y: 0, w: 1, h: 1, label: "Add an item", to: null }] }],
            },
        })
    })

    test("reads a tour's screens, leaving out what only a tour holds of them", () => {
        let result = parseWalkthroughSource({ format: "laneway-tour", stops: [], screens: [{ ...listScreen, short: "List", requests: [], path: "/list" }] })

        expect<unknown>(result).toEqual({ ok: true, value: { format: "laneway-tour", stops: [], screens: [listScreen] } })
    })

    test("names each problem by where it is", () => {
        let hotspot = { x: "1", y: 0, w: 0, h: 1, label: "Add an item", to: 5 }

        let result = parseWalkthroughSource({ screens: [{ id: "list", title: " ", image: "list.png", col: -1, hotspot: [], hotspots: [hotspot] }] })

        expect(result).toEqual({
            ok: false,
            problems: [
                "screens[0].row: is missing",
                `screens[0]: has an unknown field "hotspot"`,
                "screens[0].title: needs at least 1 character",
                String.raw`screens[0].image: doesn't match ^screens/[\w.-]+\.png$`,
                "screens[0].col: must be at least 0",
                "screens[0].hotspots[0].x: expected a number, not text",
                "screens[0].hotspots[0].w: must be above 0",
                "screens[0].hotspots[0].to: expected text, not a number",
            ],
        })
    })

    test("on a file that isn't a walkthrough's fields, says what it expected", () => {
        expect(parseWalkthroughSource([])).toEqual({ ok: false, problems: ["(top): expected an object, not a list"] })
        expect(parseWalkthroughSource({ screens: [] })).toEqual({ ok: false, problems: ["screens: needs at least 1 item"] })
    })
})

describe("writeWalkthrough", () => {
    test("numbers screens by their place in the flow and letters their hotspots", () => {
        let result = writeWalkthrough(shoppingWalkthrough(), () => paintedPng(200, 100))

        expect(result.ok && result.value.markdown).toBe(
            [
                "Open the menu.",
                "**1 · Shopping list**",
                "Opened from the menu.",
                "![Shopping list](./list.png)",
                "- **A** Add an item → **2**\n- **B** Tick an item off",
                "**2 · Add an item**",
                "![Add an item](./add.png)",
                "- **A** Save → **1**",
                "**2.1 · Sorted by aisle**",
                "![Sorted by aisle](./sorted.png)",
            ].join("\n\n") + "\n",
        )
    })

    test("keeps each hotspot's area in its screenshot under its letter", () => {
        let result = writeWalkthrough(shoppingWalkthrough(), () => paintedPng(200, 100))

        expect(screenshotAreas(markedList(result))).toEqual({ A: { x: 120, y: 10, w: 60, h: 20 }, B: { x: 20, y: 50, w: 100, h: 30 } })
    })

    test("draws each letter beside its hotspot, leaving the hotspot and the space around it as captured", () => {
        let result = writeWalkthrough(shoppingWalkthrough(), () => paintedPng(200, 100))

        let marked = decodePng(markedList(result))
        let drawn = pixelsWhere(marked, color => color.join() != paint.join())
        expect(drawn.length).toBeGreaterThan(0)
        expect(drawn.filter(({ x, y }) => x >= 117 && x < 183 && y >= 7 && y < 33)).toEqual([])
        expect(drawn.filter(({ x, y }) => x >= 17 && x < 123 && y >= 47 && y < 83)).toEqual([])
    })

    test("on a hotspot that runs past its screenshot, reports it", () => {
        let result = writeWalkthrough(shoppingWalkthrough(), () => paintedPng(150, 100))

        expect(result).toEqual({ ok: false, problems: [`screen list: the hotspot "Add an item" runs past the 150×100 screenshot`] })
    })

    test("on a screenshot it can't mark, reports why", () => {
        let result = writeWalkthrough(shoppingWalkthrough(), image => image == "screens/add.png" ? Uint8Array.of(0xff, 0xd8) : paintedPng(200, 100))

        expect(result).toEqual({ ok: false, problems: ["screen add: its image couldn't be marked: it isn't a PNG"] })
    })

    test("on a hotspot leading to a screen it doesn't have, reports it", () => {
        let source = shoppingWalkthrough()
        source.screens[2]!.hotspots![0]!.to = "ghost"

        let result = writeWalkthrough(source, () => paintedPng(200, 100))

        expect(result).toEqual({ ok: false, problems: ["screen add: unknown target ghost"] })
    })
})

describe("readWalkthrough", () => {
    test("reads back the walkthrough writeWalkthrough wrote", () => {
        let written = writeWalkthrough(shoppingWalkthrough(), () => paintedPng(200, 100))

        let result = readWalkthrough(written.ok ? written.value.markdown : "")

        expect(result).toEqual([
            {
                number: "1",
                col: 0,
                row: 0,
                title: "Shopping list",
                entry: "Opened from the menu.",
                image: "./list.png",
                hotspots: [{ letter: "A", label: "Add an item", to: "2" }, { letter: "B", label: "Tick an item off", to: undefined }],
            },
            { number: "2", col: 1, row: 0, title: "Add an item", entry: undefined, image: "./add.png", hotspots: [{ letter: "A", label: "Save", to: "1" }] },
            { number: "2.1", col: 1, row: 1, title: "Sorted by aisle", entry: undefined, image: "./sorted.png", hotspots: [] },
        ])
    })

    test("on a description edited since, takes its screens and notes as they stand", () => {
        let description = [
            "Shoppers can add items without leaving the list.",
            "",
            "**1 - The list**",
            '<img width="800" alt="Shopping list" src="https://github.com/user-attachments/assets/1f0e">',
            "",
            "* **B** Tick an item off, or swipe it away -> **3**",
            "",
            "**Merge risk:** Low, nothing persists.",
            "- **A** isn't a note of the walkthrough",
            "",
            "**2 · A screen whose screenshot was taken out**",
        ].join("\r\n")

        let result = readWalkthrough(description)

        expect(result).toEqual([{
            number: "1",
            col: 0,
            row: 0,
            title: "The list",
            entry: undefined,
            image: "https://github.com/user-attachments/assets/1f0e",
            hotspots: [{ letter: "B", label: "Tick an item off, or swipe it away", to: "3" }],
        }])
    })
})

describe("screenshotAreas", () => {
    test("on a picture no walkthrough marked, finds none", () => {
        expect(screenshotAreas(paintedPng(200, 100))).toBeUndefined()
        expect(screenshotAreas(Uint8Array.of(0xff, 0xd8, 0xff))).toBeUndefined()
    })

    test("on areas this version doesn't read, finds none", () => {
        let area = { x: 1, y: 2, w: 3, h: 4 }
        let holding = (held: unknown) => encodePng(decodePng(paintedPng(200, 100)), { [walkthroughKeyword]: JSON.stringify(held) })

        expect(screenshotAreas(holding({ version: 1, areas: { A: { ...area, label: "Add" } } }))).toEqual({ A: area })
        expect(screenshotAreas(holding({ version: 2, areas: { A: area } }))).toBeUndefined()
        expect(screenshotAreas(holding({ version: 1, areas: { A: { ...area, w: "3" } } }))).toBeUndefined()
        expect(screenshotAreas(holding({ version: 1, areas: { add: area } }))).toBeUndefined()
    })
})

let paint = [246, 247, 249, 255]
let listScreen = { id: "list", title: "Shopping list", image: "screens/list.png", col: 0, row: 0 }

function shoppingWalkthrough(): WalkthroughSource {
    return {
        overview: { walkIntro: "Open the menu." },
        screens: [{ id: "sorted", title: "Sorted by aisle", image: "screens/list.png", col: 2, row: 3 }, {
            id: "list",
            title: "Shopping list",
            image: "screens/list.png",
            col: 0,
            row: 0,
            entry: "Opened from the menu.",
            hotspots: [{ x: 120, y: 10, w: 60, h: 20, label: "Add an item", to: "add" }, { x: 20, y: 50, w: 100, h: 30, label: "Tick an item off" }],
        }, {
            id: "add",
            title: "Add an item",
            image: "screens/add.png",
            col: 2,
            row: 0,
            hotspots: [{ x: 10, y: 10, w: 40, h: 20, label: "Save", to: "list" }],
        }],
    }
}

function markedList(walkthrough: ReturnType<typeof writeWalkthrough>) {
    return walkthrough.ok ? walkthrough.value.screenshots.find(shot => shot.fileName == "list.png")!.bytes : png(1, 1)
}

function pixelsWhere({ width, height, pixels }: ReturnType<typeof decodePng>, matches: (color: number[]) => boolean) {
    return Array.from({ length: width * height }, (_, index) => ({ x: index % width, y: Math.floor(index / width) }))
        .filter(({ x, y }) => matches([...pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)]))
}
