import { describe, expect, test } from "bun:test"
import type { WalkSource } from "../src/format"
import { decodePng } from "../src/png"
import { readWalk, screenshotAreas, writeWalk } from "../src/walk"
import { paintedPng, png } from "./fixtures"

describe("writeWalk", () => {
    test("numbers screens by their place in the flow and letters their hotspots", () => {
        let result = writeWalk(shoppingWalk(), () => paintedPng(200, 100))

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
        let result = writeWalk(shoppingWalk(), () => paintedPng(200, 100))

        expect(screenshotAreas(markedList(result))).toEqual({ A: { x: 120, y: 10, w: 60, h: 20 }, B: { x: 20, y: 50, w: 100, h: 30 } })
    })

    test("draws each letter beside its hotspot, leaving the hotspot and the space around it as captured", () => {
        let result = writeWalk(shoppingWalk(), () => paintedPng(200, 100))

        let marked = decodePng(markedList(result))
        let drawn = pixelsWhere(marked, color => color.join() != paint.join())
        expect(drawn.length).toBeGreaterThan(0)
        expect(drawn.filter(({ x, y }) => x >= 117 && x < 183 && y >= 7 && y < 33)).toEqual([])
        expect(drawn.filter(({ x, y }) => x >= 17 && x < 123 && y >= 47 && y < 83)).toEqual([])
    })

    test("on a hotspot that runs past its screenshot, reports it", () => {
        let result = writeWalk(shoppingWalk(), () => paintedPng(150, 100))

        expect(result).toEqual({ ok: false, problems: [`screen list: the hotspot "Add an item" runs past the 150×100 screenshot`] })
    })

    test("on a screenshot it can't mark, reports why", () => {
        let result = writeWalk(shoppingWalk(), image => image == "screens/add.png" ? Uint8Array.of(0xff, 0xd8) : paintedPng(200, 100))

        expect(result).toEqual({ ok: false, problems: ["screen add: its image couldn't be marked: it isn't a PNG"] })
    })

    test("on a hotspot leading to a screen it doesn't have, reports it", () => {
        let source = shoppingWalk()
        source.screens[2]!.hotspots![0]!.to = "ghost"

        let result = writeWalk(source, () => paintedPng(200, 100))

        expect(result).toEqual({ ok: false, problems: ["screen add: unknown target ghost"] })
    })
})

describe("readWalk", () => {
    test("reads back the walk writeWalk wrote", () => {
        let written = writeWalk(shoppingWalk(), () => paintedPng(200, 100))

        let result = readWalk(written.ok ? written.value.markdown : "")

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
            "- **A** isn't a note of the walk",
            "",
            "**2 · A screen whose screenshot was taken out**",
        ].join("\r\n")

        let result = readWalk(description)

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
    test("on a picture no walk marked, finds none", () => {
        expect(screenshotAreas(paintedPng(200, 100))).toBeUndefined()
        expect(screenshotAreas(Uint8Array.of(0xff, 0xd8, 0xff))).toBeUndefined()
    })
})

let paint = [246, 247, 249, 255]

function shoppingWalk(): WalkSource {
    return {
        overview: { walkIntro: "Open the menu." },
        screens: [{ id: "sorted", title: "Sorted by aisle", short: "Sorted", image: "screens/list.png", col: 2, row: 3 }, {
            id: "list",
            title: "Shopping list",
            short: "List",
            image: "screens/list.png",
            col: 0,
            row: 0,
            entry: "Opened from the menu.",
            hotspots: [{ x: 120, y: 10, w: 60, h: 20, label: "Add an item", to: "add" }, { x: 20, y: 50, w: 100, h: 30, label: "Tick an item off" }],
        }, {
            id: "add",
            title: "Add an item",
            short: "Add",
            image: "screens/add.png",
            col: 2,
            row: 0,
            hotspots: [{ x: 10, y: 10, w: 40, h: 20, label: "Save", to: "list" }],
        }],
    }
}

function markedList(walk: ReturnType<typeof writeWalk>) {
    return walk.ok ? walk.value.screenshots.find(shot => shot.fileName == "list.png")!.bytes : png(1, 1)
}

function pixelsWhere({ width, height, pixels }: ReturnType<typeof decodePng>, matches: (color: number[]) => boolean) {
    return Array.from({ length: width * height }, (_, index) => ({ x: index % width, y: Math.floor(index / width) }))
        .filter(({ x, y }) => matches([...pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)]))
}
