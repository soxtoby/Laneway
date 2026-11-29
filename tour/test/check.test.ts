import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { diffUnset, looksBinary } from "../src/attributes"
import { checkTour, type TourCheck } from "../src/check"
import type { Tour } from "../src/format"
import { localCommits } from "../src/local-commits"
import { applyPatch } from "../src/patch"
import { resolveTour } from "../src/resolve"
import { png, recipeSource, removeDirectories, type StackRepository, stackRepository, temporaryDirectory } from "./fixtures"

let repository: StackRepository
let tour: Tour

beforeAll(() => {
    let sourceDirectory = temporaryDirectory("source")
    writeFileSync(join(sourceDirectory, "list.png"), png(800, 465))
    repository = stackRepository()
    tour = resolveTour(recipeSource(), { repository: repository.root, sourceDirectory }).tour!
})

afterAll(removeDirectories)

let check = (edited: Tour) => checkTour(edited, localCommits(repository.root))
let problems = (result: TourCheck) => result.state == "mismatch" ? result.problems : []

describe("checkTour", () => {
    test("passes a tour against the commits it was built from", async () => {
        expect(await check(tour)).toEqual({ state: "checked" })
    })

    test("names each thing a tour shows that its commits don't give", async () => {
        let edited = structuredClone(tour)
        let menu = edited.files["11:src/menu.ts"]!
        menu.patch = menu.patch!.replace("+    return days * 4", "+    return days * 5")
        edited.nodes.find(node => node.id == "windows")!.view.focus!.lead.hidden += 1
        delete edited.files["11:src/crème.ts"]
        edited.otherFiles = []
        let shopping = edited.files["11:src/shopping.ts"]!
        edited.files["11:src/shopping.ts"] = { ...shopping, binary: true, patch: undefined, stat: undefined, hunkLines: [] }
        edited.files["unchanged:src/stable.ts"]!.contents += "// and more\n"
        edited.documents[0]!.markdown += "\nIt is fast."
        edited.stack[2]!.stat.added++

        expect(problems(await check(edited))).toEqual(
            expect.arrayContaining([
                "#11 src/menu.ts: its patch doesn't turn #11's base into its head",
                "node windows: its focused lines aren't the file's",
                "#11 changes src/crème.ts, which the tour doesn't show",
                "#11 src/shopping.ts: the tour calls it binary, but it's text",
                "src/stable.ts: its text isn't the file's at " + tour.stack[2]!.head.sha.slice(0, 7),
                "document 13:docs/decision.md: it isn't the file's text",
                "#13: its counts aren't its files'",
            ]),
        )
    })

    test("refuses a diff that starts later than where its pull request forks", async () => {
        let edited = structuredClone(tour)
        edited.stack[1]!.base.sha = edited.stack[0]!.head.sha

        expect(problems(await check(edited))).toEqual([expect.stringMatching(/^#12: its diff starts at \w{7}, but it forks at \w{7}$/)])
    })

    test("leaves a tour whose commits the repository doesn't have unchecked", async () => {
        let edited = structuredClone(tour)
        edited.stack[2]!.head.sha = "f".repeat(40)

        expect(await check(edited)).toEqual({ state: "unchecked", missing: ["f".repeat(40)] })
    })
})

describe("applyPatch", () => {
    let patch = (...lines: string[]) => `diff --git a/f b/f\n--- a/f\n+++ b/f\n${lines.join("\n")}\n`

    test("rebuilds the new file, carriage returns and missing final newlines included", () => {
        expect(applyPatch("one\r\ntwo\r\nthree\r\n", patch("@@ -2 +2 @@", "-two\r", "+2\r"))).toBe("one\r\n2\r\nthree\r\n")
        expect(applyPatch("a\nb", patch("@@ -2 +2 @@", "-b", "\\ No newline at end of file", "+b"))).toBe("a\nb\n")
        expect(applyPatch("", patch("@@ -0,0 +1,2 @@", "+x", "+y"))).toBe("x\ny\n")
        expect(applyPatch("x\ny\n", patch("@@ -1,2 +0,0 @@", "-x", "-y"))).toBe("")
        expect(applyPatch("a\nb\n", patch("@@ -1,0 +2 @@", "+between"))).toBe("a\nbetween\nb\n")
    })

    test("refuses a patch that doesn't fit, miscounts, or hides lines between its rows", () => {
        expect(applyPatch("a\nb\n", patch("@@ -1 +1 @@", "-z", "+y"))).toBeUndefined()
        expect(applyPatch("a\nb\n", patch("@@ -1,2 +1 @@", "-a", "+y"))).toBeUndefined()
        expect(applyPatch("a\nb\n", patch("@@ -1 +1,2 @@", "-a", "junk", "+y", "+z"))).toBeUndefined()
        expect(applyPatch("a\nb\n", patch("@@ -2 +2 @@", "-b", "+c", "@@ -1 +1 @@", "-a", "+d"))).toBeUndefined()
    })
})

describe("binary files", () => {
    test("are those with a NUL in their first 8000 bytes", () => {
        expect(looksBinary(new Uint8Array([65, 0, 66]))).toBe(true)
        expect(looksBinary(new Uint8Array([...new Array(8000).fill(65), 0]))).toBe(false)
    })

    test("or whose diff the .gitattributes beside them turn off, deepest and latest first", () => {
        let files = new Map([["", "*.lock -diff\n/vendor/** binary\nkeep.lock diff\n"], ["app", "*.dat binary\nsrc/*.dat !diff\n"]])

        expect(diffUnset("bun.lock", files)).toBe(true)
        expect(diffUnset("deep/yarn.lock", files)).toBe(true)
        expect(diffUnset("keep.lock", files)).toBe(false)
        expect(diffUnset("vendor/a/b.js", files)).toBe(true)
        expect(diffUnset("src/vendor/b.js", files)).toBe(false)
        expect(diffUnset("app/x.dat", files)).toBe(true)
        expect(diffUnset("app/src/x.dat", files)).toBe(false)
        expect(diffUnset("app/x.txt", files)).toBe(false)
    })
})
