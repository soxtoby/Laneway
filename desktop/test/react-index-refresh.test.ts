import { expect, test } from "bun:test"
import { createInspection } from "../src/renderer/react/inspection"
import { inspectionScenario } from "./renderer-fixtures"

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
