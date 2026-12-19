import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { TourSource } from "../src/format"
import { encodePng } from "../src/png"

// A made-up recipe box with a stack of three pull requests on main:
//   #11 recipes: plans menus, edits pantry.ts, adds shopping.ts (no final newline) and crème.ts.
//   #12 pantry: built on #11's first commit, so it's behind #11, whose next commit edits menu.ts and the first line of
//       pantry.ts; edits pantry.ts's restock and deletes "old helper.ts".
//   #13 windows: built on #12; edits a file with Windows line endings and adds a decision record.

let directories: string[] = []

export function removeDirectories() {
    for (let directory of directories.splice(0))
        rmSync(directory, { recursive: true, force: true })
}

export function temporaryDirectory(name: string, parent = tmpdir()) {
    let directory = mkdtempSync(join(realpathSync(parent), `laneway-tour-${name}-`))
    directories.push(directory)
    return directory
}

export interface StackRepository {
    root: string
    git(...args: string[]): string
    /** #11's first commit, where #12 forks from it. */
    recipesFork: string
}

/** Makes the recipe box in a new temporary directory, or in `root`, such as to keep it for running tour-web locally. */
export function stackRepository(root = temporaryDirectory("repository")): StackRepository {
    mkdirSync(root, { recursive: true })
    let git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
    let write = (path: string, text: string) => {
        mkdirSync(dirname(join(root, path)), { recursive: true })
        writeFileSync(join(root, path), text)
    }
    let commit = (message: string) => {
        git("add", "-A")
        git("-c", "user.name=Test", "-c", "user.email=test@example.test", "commit", "-qm", message)
    }
    git("init", "-q", "-b", "main")
    git("config", "core.autocrlf", "false")

    write("src/menu.ts", lines("export function planMenu(days: number) {", "    return days * 3", "}", "", "export let meals = 3"))
    write("src/pantry.ts", lines("export function stock(item: string) {", "    return item", "}", "", "export function restock() {", "    return []", "}"))
    write("src/old helper.ts", lines("export function oldHelper() {", "    return 1", "}"))
    write("src/windows.ts", "export let first = 1\r\nexport let second = 2\r\n")
    write("src/stable.ts", lines("export function stable() {", "    return true", "}"))
    commit("Start the recipe box")

    git("checkout", "-q", "-b", "recipes")
    write("src/menu.ts", lines("export function planMenu(days: number) {", "    return days * 4", "}", "", "export let meals = 3"))
    write(
        "src/pantry.ts",
        lines("export function stock(item: string) {", "    return item.trim()", "}", "", "export function restock() {", "    return []", "}"),
    )
    write("src/shopping.ts", "export function shoppingList() {\n    return []\n}")
    write("src/crème.ts", lines("export let creamy = true"))
    commit("Plan menus")
    let recipesFork = git("rev-parse", "HEAD").trim()

    git("checkout", "-q", "-b", "pantry")
    write(
        "src/pantry.ts",
        lines("export function stock(item: string) {", "    return item.trim()", "}", "", "export function restock() {", "    return ['flour']", "}"),
    )
    rmSync(join(root, "src/old helper.ts"))
    commit("Track the pantry")

    git("checkout", "-q", "recipes")
    write("src/menu.ts", lines("export function planMenu(days: number) {", "    return days * 4", "}", "", "export let meals = 4"))
    write(
        "src/pantry.ts",
        lines("export function stock(item: string, count = 1) {", "    return item.trim()", "}", "", "export function restock() {", "    return []", "}"),
    )
    commit("Plan more meals")

    git("checkout", "-q", "-b", "windows", "pantry")
    write("src/windows.ts", "export let first = 1\r\nexport let second = 22\r\n")
    write("docs/decision.md", lines("# Keep the pantry in memory", "", "It is small."))
    commit("Keep Windows line endings")
    git("remote", "add", "origin", "https://someone:secret@github.com/example/recipe-box.git")
    return { root, git, recipesFork }
}

/** Settings a user might have that would change Git's output, which a tour must not take. */
export function hostileConfig(repository: StackRepository) {
    for (
        let [key, value] of [
            ["diff.noprefix", "true"],
            ["diff.mnemonicPrefix", "true"],
            ["color.ui", "always"],
            ["diff.external", "false"],
            ["diff.suppressBlankEmpty", "true"],
            ["diff.algorithm", "histogram"],
            ["diff.context", "9"],
            ["core.quotePath", "true"],
            ["log.showSignature", "true"],
        ]
    ) {
        repository.git("config", key!, value!)
    }
}

export function lines(...text: string[]) {
    return text.map(line => `${line}\n`).join("")
}

/** A PNG's signature and header, which is all a tour reads of a screenshot. */
export function png(width: number, height: number) {
    let bytes = new Uint8Array(33)
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
    let view = new DataView(bytes.buffer)
    view.setUint32(16, width)
    view.setUint32(20, height)
    return bytes
}

/** A whole PNG of one flat color, for what reads a picture's pixels and not only its size. */
export function paintedPng(width: number, height: number) {
    let pixels = new Uint8Array(width * height * 4)
    for (let at = 0; at < pixels.length; at += 4)
        pixels.set([246, 247, 249, 255], at)
    return encodePng({ width, height, pixels, kept: [] })
}

/** A source whose stack entries with these numbers are branches without pull requests, named by their heads. */
export function asBranches(source: TourSource, numbers = source.stack.flatMap(entry => entry.number == undefined ? [] : [entry.number])): TourSource {
    let heads = new Map(source.stack.flatMap(entry => entry.number != undefined && numbers.includes(entry.number) ? [[entry.number, entry.head]] : []))
    let named = <T extends { pr?: number | string | null }>(item: T): T =>
        typeof item.pr == "number" && heads.has(item.pr) ? { ...item, pr: heads.get(item.pr)! } : item
    return {
        ...source,
        stack: source.stack.map(({ number, ...entry }) => number != undefined && heads.has(number) ? entry : { ...entry, number }),
        nodes: source.nodes.map(named),
        stops: source.stops.map(named),
        otherFiles: source.otherFiles?.map(named),
        documents: source.documents?.map(named),
    }
}

export function recipeDirectory() {
    let directory = temporaryDirectory("source")
    mkdirSync(join(directory, "screens"))
    writeFileSync(join(directory, "screens", "list.png"), png(800, 465))
    return directory
}

export function recipeSource(overrides: Partial<TourSource> = {}): TourSource {
    return {
        format: "laneway-tour",
        version: 2,
        title: "Recipe box: menus and the pantry",
        base: "main",
        stack: [{ number: 11, title: "Plan menus", head: "recipes" }, { number: 12, title: "Track the pantry", head: "pantry", note: "Behind #11" }, {
            number: 13,
            title: "Keep Windows line endings",
            head: "windows",
        }],
        overview: { goal: "Plan a week of meals from what's in the pantry.", risk: "Low: nothing persists.", walkStart: "list", walkIntro: "Open the menu." },
        documents: [{ title: "Keep the pantry in memory", path: "docs/decision.md", pr: 13, label: "Decision 1" }],
        lanes: [{ id: "commands", label: "Commands" }, { id: "data", label: "Data" }],
        seam: { afterLane: "commands", left: "Commands", right: "Data" },
        nodes: [
            { id: "menu", label: "menu.ts", path: "src/menu.ts", pr: 11, lane: "commands", row: 0, summary: "Plans four meals a day.", focus: ["changes"] },
            { id: "shopping", label: "shopping.ts", path: "src/shopping.ts", pr: 11, lane: "commands", row: 1, summary: "Lists what to buy.", focus: ["all"] },
            { id: "stock", label: "pantry.ts", path: "src/pantry.ts", pr: 11, lane: "data", row: 0, summary: "Trims stocked items.", focus: ["changes"] },
            {
                id: "restock",
                label: "pantry.ts",
                path: "src/pantry.ts",
                pr: 12,
                lane: "data",
                row: 1,
                summary: "Restocks flour.",
                focus: [{ a: "export function stock", n: 1 }, { a: "export function restock", n: 3 }],
            },
            { id: "helper", label: "old helper.ts", path: "src/old helper.ts", pr: 12, lane: "data", row: 2, summary: "Removed.", focus: ["changes"] },
            { id: "stable", label: "stable.ts", path: "src/stable.ts", lane: "data", row: 3, summary: "Reads as before.", focus: ["function stable"] },
            { id: "windows", label: "windows.ts", path: "src/windows.ts", pr: 13, lane: "data", row: 4, summary: "Counts to 22.", focus: [{ re: "22$" }] },
        ],
        edges: [{ from: "menu", to: "stock", label: "reads" }],
        stops: [{
            id: "menus",
            title: "Menus",
            tier: "core",
            pr: 11,
            why: "Menus plan four meals.",
            nodes: ["stock", "menu", "shopping"],
            key: ["menu", "shopping"],
            notes: { stock: "Trims items." },
        }, {
            id: "pantry",
            title: "Pantry",
            tier: "look",
            pr: 12,
            why: "The pantry restocks flour.",
            nodes: ["restock", "helper", "stable"],
            key: ["restock"],
            notes: { helper: "Removed.", stable: "Reads the pantry." },
            decisions: [{ choice: "Flour first", why: "It runs out soonest.", tradeoff: "Sugar waits.", inferred: true }],
            focus: { restock: ["changes"] },
            screens: ["list"],
        }],
        otherFiles: [{ path: "src/crème.ts", pr: 11, note: "Adds a flag." }],
        screens: [{
            id: "list",
            title: "Shopping list",
            short: "List",
            image: "screens/list.png",
            col: 0,
            row: 0,
            hotspots: [{ x: 10, y: 10, w: 50, h: 20, label: "Add" }],
        }],
        ...overrides,
    }
}
