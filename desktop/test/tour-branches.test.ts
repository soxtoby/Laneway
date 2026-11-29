import type { BranchGraphBranchNode } from "@laneway/shared"
import { describe, expect, test } from "bun:test"
import { sampleTour } from "../../tour/test/sample-tour"
import { tourBranches } from "../src/renderer/react/tour-branches"
import { branchGraph, historyOf } from "./renderer-fixtures"

// The sample tour's stack: #21 `totals` at b on main at a, then #22 `rounding` at c on it.
let sha = (digit: string) => digit.repeat(40)
let [a, b, c, d, e, f] = ["a", "b", "c", "d", "e", "f"].map(sha) as [string, string, string, string, string, string]

function branch(ref: string, tip: string, upstreamTip?: string): BranchGraphBranchNode {
    let main = branchGraph("repository").branches[0]!
    let local = ref.startsWith("refs/heads/")
    let name = ref.replace(/^refs\/(heads|remotes)\//, "")
    return {
        ...main,
        id: `branch:${ref}`,
        name,
        preferredRef: ref,
        refs: [ref],
        aliases: [name],
        localRefs: local ? [ref] : [],
        remoteRefs: local ? [] : [ref],
        tip,
        ...upstreamTip ? { upstreamTip } : {},
        primary: false,
    }
}

function api(parents: Record<string, string[]>, branches: BranchGraphBranchNode[]) {
    let refs = Object.fromEntries(branches.map(candidate => [candidate.preferredRef, candidate.tip]))
    return { readBranchHistory: historyOf(parents, refs) }
}

describe("tourBranches", () => {
    test("finds a branch at a head, by its name, or holding it, and counts what a moved one has since", async () => {
        let parents: Record<string, string[]> = { [a]: [], [b]: [a], [c]: [b], [d]: [c] }
        let unrelated = ["1", "2", "3", "4", "5"].map(digit => {
            parents[sha(digit)] = [a]
            return branch(`refs/heads/unrelated-${digit}`, sha(digit))
        })
        let totals = branch("refs/remotes/origin/totals", sha("9"), b)
        let top = branch("refs/heads/stack-top", d)
        let branches = [...unrelated, totals, ...unrelated.slice(2), top]
        parents[sha("9")] = [b]

        let found = await tourBranches(api(parents, branches), "repository", branches, sampleTour())

        expect(found).toEqual([{ pr: 21, head: b, branch: totals, state: "current" }, { pr: 22, head: c, branch: top, state: "moved", since: 1, more: false }])
    })

    test("names a branch without a pull request by its head, and finds it by that name", async () => {
        let parents = { [a]: [], [b]: [a], [c]: [b], [d]: [c] }
        let totals = branch("refs/heads/totals", d)
        let tour = sampleTour()
        delete (tour.stack[0] as { number?: number }).number

        let found = await tourBranches(api(parents, [totals]), "repository", [totals], tour)

        expect(found[0]).toEqual({ pr: "totals", head: b, branch: totals, state: "moved", since: 2, more: false })
    })

    test("calls a branch of the head's name that no longer holds it rewritten, and a head no branch holds missing", async () => {
        let parents = { [a]: [], [b]: [a], [e]: [a], [f]: [a] }
        let totals = branch("refs/remotes/origin/totals", e)
        let rounding = branch("refs/heads/rounding", f)
        let main = branch("refs/heads/main", a)

        let renamed = await tourBranches(api(parents, [totals, rounding]), "repository", [totals, rounding], sampleTour())
        let unknown = await tourBranches(api(parents, [main]), "repository", [main], sampleTour())

        expect(renamed).toEqual([{ pr: 21, head: b, branch: totals, state: "rewritten" }, {
            pr: 22,
            head: c,
            branch: rounding,
            state: "rewritten",
            gone: true,
        }])
        expect(unknown.map(entry => entry.state)).toEqual(["missing", "missing"])
    })
})
