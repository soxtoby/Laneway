import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { checkTour } from "../../src/tour/check"
import { parseTour, Tour, type TourSource } from "../../src/tour/format"
import { localCommits } from "../../src/tour/local-commits"
import { type Resolved, resolveTour } from "../../src/tour/resolve"
import { asBranches, hostileConfig, recipeDirectory, recipeSource, removeDirectories, type StackRepository, stackRepository } from "./fixtures"

// Each Git command takes tens of milliseconds to start on Windows, so the tests share one repository and one tour
// resolved from it, and resolve again only for a source or repository of their own.
let repository: StackRepository
let sourceDirectory: string
let result: Resolved

beforeAll(() => {
    sourceDirectory = recipeDirectory()
    repository = stackRepository()
    result = resolveRecipes(recipeSource())
})

afterAll(removeDirectories)

function resolveRecipes(source: TourSource, root = repository.root) {
    return resolveTour(source, { repository: root, sourceDirectory })
}

describe("resolveTour", () => {
    test("produces a snapshot readable by version 1 viewers", () => {
        expect(Tour.safeParse(result.tour).success).toBe(true)
    })

    test("parseTour rejects excerpts attached to another file or stack entry", () => {
        let built = result.document!
        let { nodes, stops, documents, otherFiles } = built.resolved
        let changes = [{ nodes: nodes.with(2, nodes[3]!) }, { stops: stops.with(1, { restock: nodes[2]! }) }, {
            documents: [{ ...documents[0]!, view: nodes[0]! }],
        }, { otherFiles: otherFiles.with(0, nodes[0]!) }]

        for (let change of changes)
            expect(parseTour({ ...built, resolved: { ...built.resolved, ...change } }).ok).toBe(false)
    })

    test("parseTour distinguishes a pull request number from a branch of the same spelling", () => {
        let built = structuredClone(result.document!)
        built.resolved.files["11:src/menu.ts"]!.pr = "11"

        expect(parseTour(built).ok).toBe(false)
    })

    test("on a stack, diffs each pull request from where it forks from the one below", () => {
        expect(result.problems).toEqual([])
        let [recipes, pantry, windows] = result.tour!.stack
        expect(recipes!.base.sha).toBe(repository.git("rev-parse", "main").trim())
        // #11 moved on after #12 forked from it, so #12 starts where it forked, not at #11's head.
        expect(pantry!.base).toEqual({ ref: "recipes", sha: repository.recipesFork })
        expect(windows!.base.sha).toBe(repository.git("rev-parse", "pantry").trim())
        expect(recipes!.stat).toEqual({ files: 4, added: 8, removed: 4 })
    })

    test("on a pull request behind the one below, reads its old version where it forks", () => {
        let restock = result.tour!.nodes.find(node => node.id == "restock")!.view.focus!

        // #11's later commit gave stock a count, which #12, forked before it, doesn't have.
        expect(restock.patch).toContain("\n export function stock(item: string) {\n")
        expect(restock.patch).not.toContain("count")
        expect(result.tour!.files["12:src/pantry.ts"]!.patch).not.toContain("count")
    })

    test("on a file two pull requests change, keeps each one's patch apart", () => {
        let files = result.tour!.files

        expect(files["11:src/pantry.ts"]!.patch).toContain("+    return item.trim()")
        expect(files["11:src/pantry.ts"]!.patch).not.toContain("flour")
        expect(files["12:src/pantry.ts"]!.patch).toContain("+    return ['flour']")
        expect(files["12:src/pantry.ts"]!.patch).not.toContain("+    return item.trim()")
    })

    test("on added, deleted, and unchanged files, records each version as it is", () => {
        let tour = result.tour!

        let shopping = tour.files["11:src/shopping.ts"]!
        expect(shopping.status).toBe("added")
        expect(shopping.patch).toContain("\\ No newline at end of file")
        expect(tour.nodes.find(node => node.id == "shopping")!.view.focus!.lines).toEqual([1, 2, 3])
        let helper = tour.files["12:src/old helper.ts"]!
        expect(helper.status).toBe("deleted")
        expect(helper.sha).toBe(repository.recipesFork)
        expect(tour.nodes.find(node => node.id == "helper")!.view.focus).toMatchObject({ lines: [], deleted: [1, 2, 3] })
        let stable = tour.files["unchanged:src/stable.ts"]!
        expect(stable).toMatchObject({ status: "unchanged", contents: "export function stable() {\n    return true\n}\n", hunkLines: [] })
    })

    test("on a file with Windows line endings, keeps its carriage returns and matches patterns at its lines' ends", () => {
        let windows = result.tour!.nodes.find(node => node.id == "windows")!

        expect(windows.view.focus!.patch).toContain("-export let second = 2\r\n+export let second = 22\r\n")
    })

    test("on a stop's own focus, shows those lines in place of its node's", () => {
        let tour = result.tour!

        let restock = tour.nodes.find(node => node.id == "restock")!.view.focus!
        let stopView = tour.stops.find(stop => stop.id == "pantry")!.views.restock!.focus!
        expect(restock.lines).toEqual([1, 5, 6, 7])
        expect(stopView.patch).toContain("-    return []\n+    return ['flour']")
        expect(stopView.lead).toEqual({ hidden: 5, changed: 0 })
    })

    test("on a stop, orders its files down the code map's lanes, then along each", () => {
        expect(result.tour!.stops.find(stop => stop.id == "menus")!.nodes).toEqual(["menu", "shopping", "stock"])
    })

    test("on an origin with credentials, links GitHub's pages without them", () => {
        let tour = result.tour!

        expect(tour.repository.url).toBe("https://github.com/example/recipe-box")
        expect(tour.stack[1]!.url).toBe("https://github.com/example/recipe-box/pull/12")
        expect(tour.files["12:src/old helper.ts"]!.url).toBe(`https://github.com/example/recipe-box/blob/${repository.recipesFork}/src/old%20helper.ts`)
        expect(JSON.stringify(tour)).not.toContain("secret")
    })

    test("on names defined on lines it shows, links each to where it's defined", () => {
        let symbols = result.tour!.symbols

        // Both pull requests' versions show restock's definition, so a reader chooses between them.
        expect(symbols.restock).toEqual([{ file: "11:src/pantry.ts", line: 5 }, { file: "12:src/pantry.ts", line: 5 }])
        expect(symbols.stable).toEqual([{ file: "unchanged:src/stable.ts", line: 1 }])
        // The other files define nothing a reader follows.
        expect(symbols.creamy).toBeUndefined()
    })

    test("on a screenshot, measures it in place", () => {
        expect(result.tour!.screens[0]).toMatchObject({ image: "screens/list.png", width: 800, height: 465 })
        expect(result.screenshots).toEqual([{ from: join(sourceDirectory, "screens", "list.png"), to: "screens/list.png" }])
    })

    test("writes nothing of where the repository or the source is on disk", () => {
        let json = JSON.stringify(result.tour)

        for (let directory of [repository.root, sourceDirectory])
            expect(json.includes(directory) || json.includes(directory.replaceAll("\\", "/"))).toBe(false)
    })

    test("on a repository whose Git settings change diffs, resolves the same tour", () => {
        let configured = stackRepository()
        let plain = JSON.stringify(resolveRecipes(recipeSource(), configured.root).tour)
        hostileConfig(configured)

        let sut = resolveRecipes(recipeSource(), configured.root)

        expect(sut.problems).toEqual([])
        expect(JSON.stringify(sut.tour)).toBe(plain)
    }, 60000)

    test("on what an author got wrong, reports where each is and resolves nothing", () => {
        let source = recipeSource()
        source.nodes[0]!.focus = ["no such line"]
        source.nodes[5]!.path = "src/menu.ts"
        source.stops[0]!.nodes.push("ghost")
        source.stops[1]!.key = ["restock", "menu"]
        source.edges = [{ from: "menu", to: "nowhere", label: "reads" }]
        source.screens![0]!.hotspots![0]!.w = 900

        let sut = resolveRecipes(source)

        expect(sut.tour).toBeUndefined()
        expect(sut.problems).toEqual([
            "node menu: anchor not found: no such line",
            "node stable: src/menu.ts is shown unchanged, but #11 changes it",
            "node stable: anchor not found: function stable",
            "stop menus: unknown node ghost",
            "stop pantry: key file menu isn't one of its files",
            "edge menu→nowhere: unknown node",
            'screen list: the hotspot "Add" runs past the 800×465 screenshot',
        ])
    }, 30000)

    test("on a tour without screens, asks why, and takes a reason only from a tour without them", () => {
        let bare = recipeSource()
        delete bare.screens
        delete bare.overview.walkStart
        delete bare.stops[1]!.screens
        let explained = structuredClone(bare)
        explained.overview.noScreens = "The change is in a build script."
        let both = recipeSource()
        both.overview.noScreens = "The change is in a build script."

        expect(resolveRecipes(bare).problems).toEqual(["overview: a tour without screens says why in noScreens"])
        expect(resolveRecipes(explained).tour?.overview.noScreens).toBe("The change is in a build script.")
        expect(resolveRecipes(both).problems).toEqual(["overview: noScreens says why there are no screens, but the tour has some"])
    }, 30000)

    test("on a changed file the tour leaves out, asks for it, since All files is every file", () => {
        let sut = resolveRecipes(recipeSource({ otherFiles: [] }))

        expect(sut.problems).toEqual([
            "#11 changes src/crème.ts, which the tour doesn't show as #11's: give it a node, an otherFiles entry, or a document with pr 11",
        ])
    }, 30000)

    test("on a file whose .gitattributes turn its diff off, calls it binary wherever it's read", async () => {
        let marked = stackRepository()
        marked.git("checkout", "-q", "windows")
        writeFileSync(join(marked.root, ".gitattributes"), "*.lock -diff\n")
        writeFileSync(join(marked.root, "deps.lock"), "flour 1\n")
        marked.git("add", "-A")
        marked.git("-c", "user.name=Test", "-c", "user.email=test@example.test", "commit", "-qm", "Lock the pantry")
        let source = recipeSource()
        source.otherFiles!.push({ path: ".gitattributes", pr: 13, note: "Locks aren't diffed." }, { path: "deps.lock", pr: 13, note: "Locks flour." })

        let sut = resolveRecipes(source, marked.root)

        expect(sut.problems).toEqual([])
        expect(sut.tour!.files["13:deps.lock"]).toMatchObject({ binary: true, hunkLines: [] })
        expect(await checkTour(sut.tour!, localCommits(marked.root))).toEqual({ state: "checked" })
    }, 30000)

    test("on a branch without a pull request, names it by its head, links it nowhere, and checks it as any other", async () => {
        let sut = resolveRecipes(asBranches(recipeSource(), [11]))
        let [recipes, pantry] = sut.tour!.stack

        expect(sut.problems).toEqual([])
        expect([recipes!.number, recipes!.url, pantry!.number]).toEqual([undefined, undefined, 12])
        expect(sut.tour!.files["recipes:src/menu.ts"]).toMatchObject({ pr: "recipes", status: "modified" })
        expect(sut.tour!.nodes.find(node => node.id == "menu")).toMatchObject({ pr: "recipes", file: "recipes:src/menu.ts" })
        expect(await checkTour(sut.tour!, localCommits(repository.root))).toEqual({ state: "checked" })
    }, 30000)

    test("on a branch without a pull request whose head isn't a branch's name, says it must be", () => {
        let source = asBranches(recipeSource(), [11])
        source.stack[0] = {
            ...source.stack[0]!,
            head: repository.git("rev-parse", "recipes").trim(),
            url: "https://github.com/example/recipe-box/tree/recipes",
        }

        let sut = resolveRecipes(source)

        expect(sut.problems).toEqual(
            expect.arrayContaining([
                expect.stringMatching(/^stack\[0\]: \w+: a branch without a pull request is named by its head, so its head must be a branch's name$/),
                expect.stringMatching(/^stack\[0\]: \w+: a branch without a pull request has no page to link$/),
            ]),
        )
    }, 30000)

    test("on a head the repository doesn't have, reports it and reads nothing else", () => {
        let source = recipeSource()
        source.stack[1]!.head = "missing-branch"

        let sut = resolveRecipes(source)

        expect(sut.problems).toHaveLength(1)
        expect(sut.problems[0]).toStartWith("stack[1] #12: missing-branch isn't a commit here")
    }, 30000)
})
