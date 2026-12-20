import type { BranchGraph, Workspace, WorkspaceColumn } from "@laneway/shared"
import { describe, expect, test } from "bun:test"
import type { Notice } from "../src/renderer/state/notice"
import { createBranchWorkspace } from "../src/renderer/workspace/branch-workspace"
import { branchGraph, fakeLaneway, openedWorkspace, repositoryInfo } from "./renderer-fixtures"

describe("branch workspace", () => {
    test("a confirmed commit advances its own line before verification and a newer graph wins", async () => {
        let release!: () => void
        let wait = new Promise<void>(resolve => release = resolve)
        let verifying = false
        let { columns, repositoryId } = setUp(() => {}, { columns: [branchColumn("feature/laneway")] }, [], {
            readBranchGraph: async id => {
                let graph = branchGraph(id)
                if (verifying) {
                    await wait
                    graph.branches[1]!.tip = "5".repeat(40)
                }
                return { ok: true, graph }
            },
        })
        await activate(columns)
        verifying = true
        let tip = "4".repeat(40)
        await columns.reconcile(repositoryId, {
            action: "commit",
            branch: "feature/laneway",
            previous: "2".repeat(40),
            objectId: tip,
            subject: "New commit",
            authoredAt: 123,
        })
        expect(columns.snapshot().graph!.branches[1]!.tip).toBe(tip)
        expect(columns.snapshot().graph!.history[0]).toMatchObject({ objectId: tip, parentIds: ["2".repeat(40)] })
        expect(columns.snapshot().graph!.branches[0]!.tip).toBe("1".repeat(40))
        release()
        await settle()
        expect(columns.snapshot().graph!.branches[1]!.tip).toBe("5".repeat(40))
    })
    test("a repository opened for the first time starts with the worktree it was opened from, then its other worktrees", async () => {
        let { columns, saved } = setUp(graph => {
            graph.branches[0]!.checkedOut = [{ path: "D:\\Source\\project", name: "project", head: graph.branches[0]!.tip, main: true }]
            graph.branches[1]!.checkedOut = [{ path: "D:\\Source\\linked", name: "linked", head: graph.branches[1]!.tip, main: false }]
        }, { selectedWorktree: "D:\\Source\\linked" })

        await activate(columns)

        expect(columns.snapshot().columns.map(column => column.worktree?.path)).toEqual(["D:\\Source\\linked", "D:\\Source\\project"])
        expect(columns.snapshot().focusedId).toBe("branch:refs/heads/feature/laneway")
        expect(saved().repositories[0]).toMatchObject({ layoutInitialized: true })
    })

    test("a header drag keeps its order through a refresh, and the drop saves it", async () => {
        let { columns, saved } = setUp(graph => {
            graph.branches[0]!.checkedOut = [{ path: "D:\\Source\\project", name: "project", head: graph.branches[0]!.tip, main: true }]
            graph.branches[1]!.checkedOut = [{ path: "D:\\Source\\linked", name: "linked", head: graph.branches[1]!.tip, main: false }]
        })
        await activate(columns)
        let [first, second] = columns.snapshot().columns.map(column => column.id)

        columns.dragOver(first!, second!)
        await columns.refresh()
        expect(columns.snapshot().columns.map(column => column.id)).toEqual([second, first])
        columns.drop(first!)
        await settle()

        expect(savedIds(saved())).toEqual([second, first])
    })

    test("a column whose branch is gone closes, with a notice", async () => {
        let notices: Notice[] = []
        let gone = false
        let { columns, saved } = setUp(
            graph => {
                if (gone)
                    graph.branches.splice(2, 1)
            },
            { columns: [branchColumn("other/team")] },
            notices,
        )
        await activate(columns)
        expect(savedIds(saved())).toEqual(["branch:refs/heads/other/team"])

        gone = true
        await columns.refresh()

        expect(savedIds(saved())).toEqual([])
        expect(notices.map(notice => notice.message)).toEqual(["other/team no longer exists; its column was closed."])
    })

    test("a repository's snapshot stays the same object while another is active, and follows it once active again", async () => {
        let { columns, repositoryId } = setUp(() => {})
        await activate(columns)
        let shown = columns.snapshotFor(repositoryId)

        columns.activate(repositoryInfo("D:\\Source\\other").id)
        await settle()
        columns.toggleGraph()
        expect(columns.snapshotFor(repositoryId)).toBe(shown!)

        columns.activate(repositoryId)
        expect(columns.snapshotFor(repositoryId)).toBe(columns.snapshot())
    })

    test("closing a branch's column removes it, but a worktree's column collapses instead", async () => {
        let { columns, saved } = setUp(graph => {
            graph.branches[1]!.checkedOut = [{ path: "D:\\Source\\linked", name: "linked", head: graph.branches[1]!.tip, main: false }]
        }, { columns: [branchColumn("other/team")] })
        await activate(columns)

        columns.close("branch:refs/heads/feature/laneway")
        columns.close("branch:refs/heads/other/team")
        await settle()

        expect(saved().repositories[0]!.columns).toMatchObject([{ id: "branch:refs/heads/feature/laneway", collapsed: true }])
    })

    test("a stash opens in its own column beside the one it was opened from, which closes quietly when the stash goes and returns with it", async () => {
        let notices: Notice[] = []
        let stash = "a".repeat(40)
        let gone = false
        let { columns, saved } = setUp(
            graph => {
                if (!gone) {
                    graph.branches[1]!.markers = [{
                        id: `stash:${stash}`,
                        kind: "stash",
                        label: "stash@{0}",
                        objectId: stash,
                        tooltip: "On feature/laneway: Half a fix",
                        branchName: "feature/laneway",
                        madeOn: "feature/laneway",
                        baseId: graph.branches[1]!.tip,
                    }]
                }
            },
            { columns: [branchColumn("feature/laneway"), branchColumn("other/team")] },
            notices,
            {
                comparisonCommitDetails: async (_id, objectIds) =>
                    Object.fromEntries(objectIds.map(id => [id, { subject: "Inspect changes", authorName: "Developer", authoredAt: 1788566400 }])),
            },
        )
        await activate(columns)

        columns.openStash("b".repeat(40))
        columns.openStash(stash, "branch:refs/heads/feature/laneway")
        await settle()

        let opened = columns.snapshot().columns[1]!
        expect(opened).toMatchObject({ kind: "stash", name: "Half a fix", description: "Stash on feature/laneway", base: { subject: "Inspect changes" } })
        expect(saved().repositories[0]!.columns[1]).toMatchObject({ kind: "stash", id: opened.id, objectId: stash })

        // Applying or dropping the stash takes it from the graph; undoing that brings it back.
        gone = true
        await columns.refresh()
        expect(savedIds(saved())).toEqual(["branch:refs/heads/feature/laneway", "branch:refs/heads/other/team"])
        expect(notices).toEqual([])

        gone = false
        await columns.refresh()
        expect(savedIds(saved())).toEqual(["branch:refs/heads/feature/laneway", opened.id, "branch:refs/heads/other/team"])
    })

    test("a saved Stash Column returns with its stash, and one whose stash went while Laneway was closed doesn't", async () => {
        let notices: Notice[] = []
        let [kept, lost] = ["a".repeat(40), "b".repeat(40)]
        let stashColumn = (objectId: string): WorkspaceColumn => ({ kind: "stash", id: `stash:${objectId}`, objectId, width: 420 })
        let { columns, saved } = setUp(
            graph => {
                graph.unassignedStashes = [{
                    id: "stash-0",
                    kind: "stash",
                    label: "stash@{0}",
                    objectId: kept,
                    tooltip: "On gone: Loose ends",
                    branchName: null,
                }]
            },
            { columns: [stashColumn(lost), branchColumn("other/team"), stashColumn(kept)] },
            notices,
        )

        await activate(columns)

        expect(columns.snapshot().columns.map(column => [column.kind, column.name, column.description])).toEqual([["branch", "other/team", expect.anything()], [
            "stash",
            "Loose ends",
            "Unassigned stash",
        ]])
        expect(saved().repositories[0]!.columns.at(-1)).toMatchObject({ kind: "stash", objectId: kept, width: 420 })
        expect(notices).toEqual([])
    })
})

function setUp(
    adjust: (graph: BranchGraph) => void,
    repository: { selectedWorktree?: string; columns?: WorkspaceColumn[] } = {},
    notices: Notice[] = [],
    overrides: Partial<Window["laneway"]> = {},
) {
    let info = { ...repositoryInfo("D:\\Source\\project"), ...repository.selectedWorktree ? { selectedWorktree: repository.selectedWorktree } : {} }
    let opened = openedWorkspace(info)
    let workspace: Workspace = {
        ...opened,
        repositories: [{ ...opened.repositories[0]!, columns: repository.columns ?? [], layoutInitialized: repository.columns != undefined }],
    }
    let api = fakeLaneway({
        readBranchGraph: async () => {
            let graph = branchGraph(info.id)
            adjust(graph)
            return { ok: true, graph }
        },
        ...overrides,
    })
    let columns = createBranchWorkspace({
        api,
        notify: notice => notices.push(notice),
        inspection: { retain: () => {}, refreshWorking: () => {} },
        workspace: () => workspace,
        saveColumns: async (id, layout) => {
            workspace = { ...workspace, repositories: workspace.repositories.map(item => item.id == id ? { ...item, ...layout } : item) }
        },
        checkMissing: async () => undefined,
    })
    return { columns, saved: () => workspace, repositoryId: info.id }
}

async function activate(columns: ReturnType<typeof createBranchWorkspace>) {
    columns.activate(columns.snapshot().repositoryId ?? repositoryInfo("D:\\Source\\project").id)
    await settle()
}

function branchColumn(name: string): WorkspaceColumn {
    return { kind: "branch", id: `branch:refs/heads/${name}`, ref: `refs/heads/${name}`, lastSeenObjectId: "3".repeat(40), width: 380 }
}

function savedIds(workspace: Workspace) {
    return workspace.repositories[0]!.columns.map(column => column.id)
}

// Lets the controller's reads run to completion.
async function settle() {
    for (let turn = 0; turn < 20; turn++)
        await new Promise(resolve => setTimeout(resolve, 0))
}
