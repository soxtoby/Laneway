import { expect, test } from "bun:test"
import { createInspection, diffKey } from "../src/renderer/inspection/inspection"
import { GitActivity } from "../src/renderer/state/git-activity"
import { inspectionScenario } from "./renderer-fixtures"

test("staging rereads only changed diffs and preserves selections through reconciliation", async () => {
    let { api, graph } = inspectionScenario(["a", "b"])
    let path = graph.branches[1].checkedOut[0].path
    let reads: string[] = []
    let version = "first"
    let delayed = Promise.withResolvers<void>()
    let inspection = createInspection({
        api: {
            ...api,
            async readChanges(...args) {
                let result = await api.readChanges(...args)
                if (result.ok) {
                    result.inventory.version = version
                    result.inventory.workingVersions = { a: version, b: "stable" }
                    if (version == "staged")
                        result.inventory.files = result.inventory.files.map(file => file.path == "a" ? { ...file, unstaged: false } : file)
                    result.inventory.partial = !!args[2].refresh
                }
                return result
            },
            async readFileDiff(...args) {
                let request = args[2]
                reads.push(request.path)
                if (request.inventoryVersion == "second")
                    await delayed.promise
                let result = await api.readFileDiff(...args)
                if (result.ok)
                    result.page.version = request.inventoryVersion!
                return result
            },
        },
        notify: () => () => {},
        displayOrder: files => files,
    })
    inspection.retain(graph.repositoryId, [{ id: "work", worktreePath: path }], graph)
    await Bun.sleep(0)
    let group = "working-unstaged"
    let column = () => inspection.snapshot().columns.work
    let key = diffKey(group, "b")
    inspection.openDiffColumn("work", group)
    await Bun.sleep(0)
    expect(reads).toEqual(["a", "b"])
    inspection.select("work", group, column().files[group].inventory!.files)
    inspection.selectLines("work", key, [2])
    version = "second"
    await inspection.refreshIndex(graph.repositoryId, path, undefined, ["a"])
    await Bun.sleep(0)
    expect(reads).toEqual(["a", "b", "a"])
    version = "third"
    await inspection.refreshIndex(graph.repositoryId, path)
    delayed.resolve()
    await Bun.sleep(0)
    expect(reads).toEqual(["a", "b", "a", "a"])
    expect(column().diffs[diffKey(group, "a")].page?.version).toBe("third")
    expect(column().selected).toEqual(["working-unstaged:b"])
    expect(column().diffs[key].selection?.lineIds).toEqual([2])
    version = "staged"
    await inspection.refreshIndex(graph.repositoryId, path)
    expect(column().diffs[diffKey(group, "a")]).toBeUndefined()
    expect(reads).toEqual(["a", "b", "a", "a"])
})

test("successive index operations release the UI before reconciliation and combine their paths", async () => {
    let { api, graph } = inspectionScenario(["a", "b", "c"])
    let path = graph.branches[1].checkedOut[0].path
    let waiting = Promise.withResolvers<void>()
    let reads: string[][] = []
    let inspection = createInspection({
        api: {
            ...api,
            async readChanges(...args) {
                if (args[2].refresh) {
                    reads.push(args[2].refresh.paths)
                    await waiting.promise
                }
                return api.readChanges(...args)
            },
        },
        notify: () => () => {},
        displayOrder: files => files,
    })
    inspection.retain(graph.repositoryId, [{ id: "work", worktreePath: path }], graph)
    await Bun.sleep(0)
    let status = { staged: true, unstaged: false, untracked: false }
    for (let name of ["a", "b"])
        await inspection.refreshIndex(graph.repositoryId, path, undefined, [name], new Map([[name, status]]))
    expect(inspection.snapshot().columns.work.confirmedIndex?.size).toBe(2)
    expect(reads.map(paths => paths.sort())).toEqual([["a"], ["a", "b"]])
    waiting.resolve()
    await Bun.sleep(0)
    expect(inspection.snapshot().columns.work.confirmedIndex).toBeUndefined()
})

test("interactive changes bypass deferred columns and only the latest background read runs", async () => {
    let { api, graph } = inspectionScenario()
    let path = graph.branches[1].checkedOut[0].path
    let ref = { kind: "commit" as const, objectId: graph.branches[0].tip }
    let activity = new GitActivity()
    let reads: string[] = []
    let inspection = createInspection({
        activity,
        api: {
            ...api,
            async readChanges(...args) {
                let source = args[2].source
                reads.push(source.kind == "working" ? source.worktreePath : source.kind)
                return api.readChanges(...args)
            },
        },
        notify: () => () => {},
        displayOrder: files => files,
    })
    activity.mutating(true)
    inspection.retain(graph.repositoryId, [{ id: "work", worktreePath: path }, { id: "other", worktreePath: "hidden", hidden: true }, {
        id: "compare",
        comparison: { from: ref, to: ref, worktreePath: path },
    }], graph)
    await Bun.sleep(0)
    expect(reads).toEqual([path, "refs"])
    reads.length = 0
    inspection.refreshWorking()
    inspection.refreshWorking()
    await inspection.refreshIndex(graph.repositoryId, path, undefined, ["a"])
    expect(reads).toEqual([path])
    activity.mutating(false)
    await Bun.sleep(0)
    expect(reads).toEqual([path, "hidden", "refs"])
})

test("a slow comparison neither blocks staging nor overwrites a newer result", async () => {
    let { api, graph } = inspectionScenario()
    let path = graph.branches[1].checkedOut[0].path
    let version = "initial"
    let slow = Promise.withResolvers<void>()
    let inspection = createInspection({
        api: {
            ...api,
            async readChanges(...args) {
                let current = version
                if (current == "slow" && args[2].source.kind == "refs")
                    await slow.promise
                let result = await api.readChanges(...args)
                if (result.ok)
                    result.inventory.version = current
                return result
            },
        },
        notify: () => () => {},
        displayOrder: files => files,
    })
    let ref = { kind: "commit" as const, objectId: graph.branches[0].tip }
    inspection.retain(
        graph.repositoryId,
        [{ id: "work", worktreePath: path }, { id: "compare", comparison: { from: ref, to: ref, worktreePath: path } }],
        graph,
    )
    await Bun.sleep(0)
    let comparison = () => inspection.snapshot().columns.compare.files.comparison.inventory?.version
    expect(comparison()).toBe("initial")
    version = "slow"
    await inspection.refreshIndex(graph.repositoryId, path)
    expect(inspection.snapshot().columns.work.files.working.inventory?.version).toBe("slow")
    expect(comparison()).toBe("initial")
    version = "latest"
    await inspection.refreshIndex(graph.repositoryId, path)
    slow.resolve()
    await Bun.sleep(0)
    expect(comparison()).toBe("latest")
})
