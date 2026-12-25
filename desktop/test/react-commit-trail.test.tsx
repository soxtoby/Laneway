import type { BranchHistoryCommit, LocalActionResult, LocalRequest, WorktreeRequest } from "@laneway/shared"
import { afterAll, afterEach, beforeAll, describe, expect, jest, test } from "bun:test"
import type { Window as HappyWindow } from "happy-dom"
import { button, installReactDom, press, renderReact, startReactApp, stopReactApps, type } from "./react-dom"
import { inspectionScenario } from "./renderer-fixtures"

let browserWindow: HappyWindow

beforeAll(() => {
    browserWindow = installReactDom()
})

afterEach(stopReactApps)

afterAll(() => browserWindow.close())

describe("React Commit Trail", () => {
    test("marks commits and branches their remote already has as remote", async () => {
        let scenario = inspectionScenario()
        let branch = scenario.graph.branches[1]!
        let local = "4".repeat(40)
        branch.upstreamRef = "refs/remotes/origin/feature/laneway"
        branch.remoteRefs = [branch.upstreamRef]
        branch.upstreamTip = branch.tip
        branch.tip = local
        branch.ahead = 1
        branch.checkedOut[0]!.head = local
        // A remote branch reaches main's tip, so its card is remote even though it is a local branch.
        scenario.graph.branches[0]!.published = true
        scenario.graph.remoteTips = [branch.upstreamTip, "5".repeat(40)]
        let requests: Parameters<Window["laneway"]["readBranchHistory"]>[1][] = []
        let app = await startReactApp({
            ...scenario.api,
            readBranchHistory: async (_repositoryId, request) => {
                requests.push(request)
                let commits = [commit(local, "Unpublished", [branch.upstreamTip!]), { ...commit(branch.upstreamTip!, "Published"), remote: true }]
                return { ok: true, page: { branchRef: request.branchRef, tip: request.tip, baseTips: request.baseTips, commits } }
            },
        })
        await app.act(() => press(button(trail(), "main")))

        expect(requests[0]).toMatchObject({ tip: local, remoteTips: scenario.graph.remoteTips })
        expect(commitRows().slice(0, 2).map(row => [row.querySelector(".commit-subject")?.textContent, row.hasAttribute("data-remote")])).toEqual([[
            "Unpublished",
            false,
        ], ["Published", true]])
        expect([...trail().querySelectorAll(".stack-branch")].map(card => card.classList.contains("remote"))).toEqual([false, true])
    })

    test("a column's menu hides and shows every commit's age, and saves the choice", async () => {
        let scenario = inspectionScenario()
        let saved: boolean[] = []
        let app = await startReactApp({
            ...scenario.api,
            setShowCommitAges: async shown => {
                saved.push(shown)
                return shown
            },
        })
        await app.act(() => press(button(trail().closest("[data-column-id]")!.querySelector<HTMLElement>("header")!, "Worktree actions")))
        expect(trail().querySelector("time") == null).toBe(false)

        // A checkbox item leaves the menu open.
        await app.act(() => press(menuItem("Show commit ages")))
        expect(trail().querySelector("time") == null).toBe(true)

        await app.act(() => press(menuItem("Show commit ages")))
        expect(trail().querySelector("time") == null).toBe(false)
        expect(saved).toEqual([false, true])
    })

    test("a commit's age moves on with the clock while it shows", async () => {
        jest.useFakeTimers({ now: new Date(2026, 9, 25, 12, 0, 30) })
        try {
            let [{ createElement }, { CommitAge }] = await Promise.all([import("react"), import("../src/renderer/ui/commit-age")])
            let view = await renderReact(createElement(CommitAge, { authoredAt: new Date(2026, 9, 25, 12, 0).getTime() / 1000 }))
            let age = () => view.container.querySelector("time")?.textContent
            let ages = [age()]
            await view.act(() => jest.advanceTimersByTime(2 * 60_000))
            ages.push(age())
            await view.unmount()

            expect(ages).toEqual(["now", "2m"])
        } finally {
            jest.useRealTimers()
        }
    })

    test("marks commits by other authors with their initials, name, and email, but not the developer's own", async () => {
        let scenario = inspectionScenario()
        scenario.graph.authorIdentities = { primary: "developer@example.test", secondary: ["dev@home.test"] }
        await startReactApp({
            ...scenario.api,
            readBranchHistory: async (_repositoryId, request) => {
                let commits = [{ ...commit("4".repeat(40), "Mine"), authorName: "Developer", authorEmail: "Dev@Home.test" }, {
                    ...commit("5".repeat(40), "Theirs"),
                    authorName: "Alex Rivera",
                    authorEmail: "alex@example.test",
                }]
                return { ok: true, page: { branchRef: request.branchRef, tip: request.tip, baseTips: request.baseTips, commits } }
            },
        })

        expect(
            commitRows().map(row => {
                let author = row.querySelector("[role=img][aria-label^='Authored by']")
                return [row.querySelector(".commit-subject")?.textContent, author?.textContent, author?.getAttribute("aria-description")]
            }),
        ).toEqual([["Mine", undefined, undefined], ["Theirs", "AR", "Alex Rivera <alex@example.test>"]])
    })

    test("marks tagged commits with a tag naming their tags on hover, whether at a branch's tip or further down", async () => {
        let scenario = inspectionScenario()
        let branch = scenario.graph.branches[1]!
        let older = "4".repeat(40)
        branch.tags = ["v2.0", "v2.0-rc"]
        scenario.graph.tags = [{ kind: "tag", id: "tag:refs/tags/v1.0", name: "v1.0", objectId: older, parentBranchId: branch.id, tooltip: "Tag v1.0" }]
        await startReactApp({
            ...scenario.api,
            readBranchHistory: async (_repositoryId, request) => {
                let commits = [commit(branch.tip, "Tip"), commit(older, "Older"), commit("5".repeat(40), "Untagged")]
                return { ok: true, page: { branchRef: request.branchRef, tip: request.tip, baseTips: request.baseTips, commits } }
            },
        })

        expect(
            commitRows().map(row => {
                let tag = row.querySelector("[role=img][aria-label^='Tagged']")
                return [tag?.getAttribute("aria-label"), tag?.getAttribute("aria-description")]
            }),
        ).toEqual([["Tagged v2.0, v2.0-rc", "v2.0\nv2.0-rc"], ["Tagged v1.0", "v1.0"], [undefined, undefined]])
    })

    test("a commit unfolds to its message and files, and a merge compares the parent chosen", async () => {
        let scenario = inspectionScenario()
        let second = "6".repeat(40)
        let sources: unknown[] = []
        let app = await startReactApp({
            ...scenario.api,
            readBranchHistory: async (_repositoryId, request) => ({
                ok: true,
                page: {
                    branchRef: request.branchRef,
                    tip: request.tip,
                    baseTips: request.baseTips,
                    commits: [{
                        ...commit(scenario.graph.branches[1]!.tip, "Merge work", [scenario.graph.branches[0]!.tip, second]),
                        parentSubjects: { [second]: "Finish the feature" },
                        body: "Why it merged.",
                    }],
                },
            }),
            readChanges: (...args) => {
                sources.push(args[2].source)
                return scenario.api.readChanges(...args)
            },
        })
        let toggle = button(trail(), "Merge work")
        expect(trail().querySelector("[aria-label='Has message body']")).not.toBeNull()

        await app.act(() => press(toggle))
        expect(toggle.getAttribute("aria-expanded")).toBe("true")
        expect(trail().querySelector(".commit-message-body")?.textContent).toBe("Why it merged.")
        expect([...trail().querySelectorAll("[role=treegrid][aria-label='Files in commit Merge work'] .file-row")].map(row => row.getAttribute("aria-label")))
            .toContain("src/file.txt")
        await app.act(() => press(trail().querySelector<HTMLElement>(".trail-choice button")!))
        await app.act(() => press(option("Parent 2 · Finish the feature")))
        expect(sources.at(-1)).toEqual({ kind: "commit", objectId: scenario.graph.branches[1]!.tip, parentId: second })

        await app.act(() => press(toggle))
        expect(trail().querySelector(".commit-files") == null).toBe(true)
    })

    test("an ambiguous branch's history continues into the base chosen after its last page", async () => {
        let scenario = inspectionScenario()
        let branch = scenario.graph.branches[1]!
        let candidates = [scenario.graph.branches[0]!, scenario.graph.branches[2]!]
        branch.base = {
            status: "ambiguous",
            candidates: candidates.map(candidate => ({ branchId: candidate.id, name: candidate.name, ref: candidate.preferredRef, tip: candidate.tip })),
        }
        let requests: Parameters<Window["laneway"]["readBranchHistory"]>[1][] = []
        let app = await startReactApp({
            ...scenario.api,
            readBranchHistory: async (_repositoryId, request) => {
                requests.push(request)
                let first = !request.offset && request.branchRef == branch.preferredRef
                return {
                    ok: true,
                    page: {
                        branchRef: request.branchRef,
                        tip: request.tip,
                        baseTips: request.baseTips,
                        commits: first ? [commit(branch.tip, "Inspect changes")] : [],
                        ...first ? { nextOffset: 1 } : {},
                    },
                }
            },
        })
        expect(requests[0]).toMatchObject({ limit: 50, baseTips: candidates.map(candidate => candidate.tip) })
        expect(trail().querySelector(".trail-choice") == null).toBe(true)

        await app.act(() => press(button(trail(), "Load more")))
        expect(requests[1]).toMatchObject({ offset: 1 })
        await app.act(() => press(trail().querySelector<HTMLElement>(".trail-choice button")!))
        expect([...document.querySelectorAll("[role=listbox] [role=option]")].map(item => item.textContent)).toEqual(["None", "main", "other/team"])
        await app.act(() => press(option("other/team")))
        expect(stackNames()).toEqual(["feature/laneway", "other/team", "main"])

        await app.act(() => press(trail().querySelector<HTMLElement>(".trail-choice button")!))
        await app.act(() => press(option("None")))
        expect(stackNames()).toEqual(["feature/laneway"])
    })

    test("Create branch here names the branch in a dialog, checks it out at the commit in the Main Worktree, and opens its column", async () => {
        let scenario = inspectionScenario()
        let requests: WorktreeRequest[] = []
        let app = await startReactApp({
            ...scenario.api,
            executeWorktree: async (_id, request) => {
                requests.push(request)
                scenario.graph.branches.push({
                    ...structuredClone(scenario.graph.branches[2]!),
                    id: "branch:refs/heads/alias",
                    name: "alias",
                    preferredRef: "refs/heads/alias",
                    localRefs: ["refs/heads/alias"],
                })
                return { ok: true }
            },
        })
        await app.act(() => press(button(commitRows()[0]!, "Actions for commit Inspect changes")))
        await app.act(() => press(menuItem("Create branch here…")))
        let dialog = document.querySelector<HTMLElement>("[role=dialog]")!
        expect(dialog.querySelector("h2")?.textContent).toBe("Create branch")
        expect(button(dialog, "Create branch").hasAttribute("disabled")).toBe(true)

        await app.act(() => type(dialog.querySelector<HTMLInputElement>("input")!, "alias"))
        await app.act(() => press(button(dialog, "Create branch")))

        let root = scenario.graph.branches[1]!.checkedOut[0]!.path
        expect(requests).toEqual([{ action: "switch", path: root, commit: scenario.graph.branches[1]!.tip, newBranch: "alias", move: false }])
        expect(document.querySelector("[role=dialog]") == null).toBe(true)
        expect(document.querySelector("[data-column-id='branch:refs/heads/alias']")).not.toBeNull()
    })

    test("Create tag here names the tag in a dialog and creates it at the commit, on the graph's remote too", async () => {
        let scenario = inspectionScenario()
        scenario.graph.selectedRemote = "origin"
        let requests: LocalRequest[] = []
        let release!: () => void
        let app = await startReactApp({
            ...scenario.api,
            readBranchGraph: async () => {
                let graph = structuredClone(scenario.graph)
                if (requests.length)
                    graph.branches[1]!.tags = ["v1"]
                return { ok: true, graph }
            },
            transitionOperation: async () => {
                await new Promise<void>(resolve => release = resolve)
                return { ok: false, error: { message: "Tag moved" } }
            },
            localOperation: async (id, request) => {
                if (request.action == "commit-info")
                    return scenario.api.localOperation(id, request)
                requests.push(request)

                return {
                    ok: true,
                    result: { type: "result", command: "local", status: "performed", operationId: "tag-1", message: "Created tag v1 here and on origin." },
                }
            },
        })
        await app.act(() => press(button(commitRows()[0]!, "Actions for commit Inspect changes")))
        await app.act(() => press(menuItem("Create tag here…")))
        let dialog = document.querySelector<HTMLElement>("[role=dialog]")!
        expect(dialog.querySelector("h2")?.textContent).toBe("Create tag")
        expect(dialog.textContent).toContain("Also created on origin.")

        await app.act(() => type(dialog.querySelector<HTMLInputElement>("input")!, "v1"))
        await app.act(() => type(dialog.querySelector<HTMLTextAreaElement>("textarea")!, "First release"))
        await app.act(() => press(button(dialog, "Create tag")))

        let tip = scenario.graph.branches[1]!.tip
        expect(requests).toEqual([{ action: "tag-create", name: "v1", commit: tip, message: "First release", remote: "origin" }])
        expect(document.querySelector("[role=dialog]") == null).toBe(true)
        expect(toast()?.textContent).toContain("Created tag v1 here and on origin.")
        let tagged = () => commitRows()[0]!.querySelector('[aria-label="Tagged v1"]') != null
        expect(tagged()).toBe(true)
        await app.act(() => press(button(document.body, "Undo last operation")))
        expect(tagged()).toBe(false)
        await app.act(release)
        expect(tagged()).toBe(true)
    })

    test("a commit's menu copies its full hash and its whole message", async () => {
        let scenario = inspectionScenario()
        let tip = scenario.graph.branches[1]!.tip
        let older = "6".repeat(40)
        let app = await startReactApp({
            ...scenario.api,
            readBranchHistory: async (_repositoryId, request) => ({
                ok: true,
                page: {
                    branchRef: request.branchRef,
                    tip: request.tip,
                    baseTips: request.baseTips,
                    commits: [{ ...commit(tip, "Inspect changes", [older]), body: "Inspect every change.\n\nThoroughly." }, commit(older, "Start")],
                },
            }),
        })
        let copyFrom = async (subject: string, label: string) => {
            await app.act(() => press(button(trail(), `Actions for commit ${subject}`)))
            await app.act(() => press(menuItem(label)))
            return navigator.clipboard.readText()
        }

        expect(await copyFrom("Inspect changes", "Copy commit hash")).toBe(tip)
        expect(await copyFrom("Inspect changes", "Copy commit message")).toBe("Inspect changes\n\nInspect every change.\n\nThoroughly.")
        expect(await copyFrom("Start", "Copy commit message")).toBe("Start")
    })

    test("commit menus revert or merge on the owning branch and wait for review before dropping published history", async () => {
        let scenario = inspectionScenario()
        let branch = scenario.graph.branches[1]!
        let previous = "4".repeat(40)
        let calls: { request: LocalRequest; token?: string }[] = []
        let app = await startReactApp({
            ...scenario.api,
            readBranchHistory: async (_id, request) => ({
                ok: true,
                page: {
                    branchRef: request.branchRef,
                    tip: request.tip,
                    baseTips: request.baseTips,
                    commits: [commit(branch.tip, "Latest", [previous]), commit(previous, "Earlier", [scenario.graph.branches[0]!.tip])],
                },
            }),
            localOperation: async (id, request, token) => {
                if (request.action != "revert" && request.action != "drop" && request.action != "squash")
                    return scenario.api.localOperation(id, request, token)
                calls.push({ request, token })
                if (request.action != "drop" || token)
                    return { ok: true, result: { type: "result", command: "local", status: "performed", operationId: "op", message: "Done." } }
                let preview = await scenario.api.localOperation(id, request) as Extract<LocalActionResult, { ok: true }>
                let composition = { branches: [branch.name], removed: [], conflicts: [], published: [branch.name], skipped: [], noop: false }
                return { ok: true, result: { ...preview.result, preview: { ...preview.result.preview!, token: "reviewed", composition } } }
            },
        })

        await app.act(() => press(button(commitRows()[1]!, "Actions for commit Earlier")))
        expect(document.querySelector("[role=menu]")?.textContent).not.toContain("Merge with previous commit")
        await app.act(() => press(menuItem("Revert commit")))
        expect(toast()?.textContent).toContain("Undo")
        await app.act(() => press(button(commitRows()[0]!, "Actions for commit Latest")))
        await app.act(() => press(menuItem("Merge with previous commit")))
        await app.act(() => press(button(commitRows()[0]!, "Actions for commit Latest")))
        await app.act(() => press(menuItem("Drop commit")))

        let review = commitRows()[0]!.querySelector<HTMLElement>("[aria-label='Drop commit']")!
        expect(review.textContent).toContain("Rewrites history already published")
        await app.act(() => press(button(commitRows()[1]!, "Actions for commit Earlier")))
        await app.act(() => key(menuItem("Revert commit"), "Escape"))
        expect(document.querySelector("[role=menu]") == null).toBe(true)
        expect(review.isConnected).toBe(true)
        expect(calls).toHaveLength(3)
        await app.act(() => press(button(review, "Drop commit")))
        let common = { branch: branch.preferredRef, tip: branch.tip, selectedRemote: "origin", allowConflicts: false }
        expect(calls).toEqual([
            { request: { ...common, action: "revert", objectId: previous }, token: undefined },
            { request: { ...common, action: "squash", objectId: branch.tip }, token: undefined },
            { request: { ...common, action: "drop", objectId: branch.tip }, token: undefined },
            { request: { ...common, action: "drop", objectId: branch.tip }, token: "reviewed" },
        ])
    })

    test("a commit's file menus revert a file, or drop every chosen file after reviewing the commit they would empty", async () => {
        let scenario = inspectionScenario()
        let branch = scenario.graph.branches[1]!
        let calls: { request: LocalRequest; token?: string }[] = []
        let app = await startReactApp({
            ...scenario.api,
            localOperation: async (id, request, token) => {
                if (request.action != "revert" && request.action != "drop")
                    return scenario.api.localOperation(id, request, token)
                calls.push({ request, token })
                if (request.action == "revert" || token)
                    return { ok: true, result: { type: "result", command: "local", status: "performed", operationId: "op", message: "Done." } }
                let preview = await scenario.api.localOperation(id, request) as Extract<LocalActionResult, { ok: true }>
                let composition = { branches: [branch.name], removed: [branch.tip], conflicts: [], published: [], skipped: [], noop: false }
                return { ok: true, result: { ...preview.result, preview: { ...preview.result.preview!, token: "reviewed", composition } } }
            },
        })
        await app.act(() => press(button(trail(), "Inspect changes")))
        let fileRow = (path: string) => commitRows()[0]!.querySelector<HTMLElement>(`.commit-files [data-row-key][aria-label='${path}']`)!

        await app.act(() => press(button(fileRow("src/file.txt"), "Actions for src/file.txt")))
        await app.act(() => press(menuItem("Revert changes")))
        expect(toast()?.textContent).toContain("Undo")

        await app.act(() => press(fileRow("src/file.txt"), { ctrlKey: true }))
        await app.act(() => press(fileRow("other.txt"), { ctrlKey: true }))
        // A chosen file the filter hides is left alone, as its grip leaves it.
        await app.act(() => app.controller.inspection.setFilter(branch.id, { text: "other", status: "all" }))
        await app.act(() => press(button(fileRow("other.txt"), "Actions for other.txt")))
        expect(document.querySelector("[role=menu]")?.textContent).toContain("Drop from commit")
        await app.act(() => key(menuItem("Drop from commit"), "Escape"))
        await app.act(() => app.controller.inspection.closeFilter(branch.id))
        await app.act(() => press(button(fileRow("other.txt"), "Actions for other.txt")))
        expect(document.querySelector("[role=menu]")?.textContent).toContain("Revert 2 selected files")
        await app.act(() => press(menuItem("Drop 2 selected files from commit")))

        let review = commitRows()[0]!.querySelector<HTMLElement>("[aria-label='Drop from commit']")!
        expect(review.querySelector("strong")?.textContent).toBe("Drop 2 files from “Inspect changes”")
        await app.act(() => press(button(review, "Drop from commit")))
        let common = { objectId: branch.tip, branch: branch.preferredRef, tip: branch.tip, selectedRemote: "origin", allowConflicts: false }
        let both = [{ path: "src/file.txt" }, { path: "other.txt" }]
        expect(calls).toEqual([{ request: { ...common, action: "revert", files: [{ path: "src/file.txt" }] }, token: undefined }, {
            request: { ...common, action: "drop", files: both },
            token: undefined,
        }, { request: { ...common, action: "drop", files: both }, token: "reviewed" }])
    })

    test("rewords a commit from its menu, and confirms published rewrites first", async () => {
        let scenario = inspectionScenario()
        let branch = scenario.graph.branches[1]!
        let rewords: { request: LocalRequest; token?: string }[] = []
        let graphReads = 0
        let published: string[] = []
        let app = await startReactApp({
            ...scenario.api,
            readBranchGraph: async (...args) => {
                graphReads++
                return scenario.api.readBranchGraph(...args)
            },
            localOperation: async (id, request, token) => {
                if (request.action != "reword")
                    return scenario.api.localOperation(id, request, token)
                rewords.push({ request, token })
                if (token || !published.length)
                    return { ok: true, result: { type: "result", command: "local", status: "performed", message: "Commit reworded." } }
                let preview = (await scenario.api.localOperation(id, request)) as Extract<LocalActionResult, { ok: true }>
                let composition = { branches: ["feature/laneway"], removed: [], conflicts: [], published, skipped: [], noop: false }
                return { ok: true, result: { ...preview.result, preview: { ...preview.result.preview!, token: "reword", composition } } }
            },
        })
        let openForm = async () => {
            await app.act(() => press(button(commitRows()[0]!, "Actions for commit Inspect changes")))
            await app.act(() => press(menuItem("Reword commit…")))
            return trail().querySelector<HTMLElement>("[aria-label='Reword commit Inspect changes']")!
        }

        let form = await openForm()
        let title = form.querySelector<HTMLInputElement>("[aria-label='Commit title']")!
        expect(title.value).toBe("Inspect changes")
        expect(form.querySelector<HTMLTextAreaElement>("[aria-label='Commit message']")!.value).toBe("Inspect every change.")
        expect(button(form, "Apply").hasAttribute("disabled")).toBe(true)
        await app.act(() => type(title, "Inspect all changes"))
        let reads = graphReads
        await app.act(() => press(button(form, "Apply")))

        expect(rewords).toEqual([{
            request: {
                action: "reword",
                objectId: branch.tip,
                branch: "refs/heads/feature/laneway",
                title: "Inspect all changes",
                message: "Inspect every change.",
                selectedRemote: "origin",
            },
            token: undefined,
        }])
        expect(trail().querySelector("[aria-label='Reword commit Inspect changes']") == null).toBe(true)
        expect(graphReads).toBeGreaterThan(reads)
        expect(toast()?.textContent).toContain("Commit reworded.")

        // Published history waits for an explicit decision instead of rewriting at once. A message alone is a reword too.
        published = ["feature/laneway"]
        rewords.length = 0
        form = await openForm()
        await app.act(() => type(form.querySelector<HTMLTextAreaElement>("[aria-label='Commit message']")!, "Inspect every published change."))
        expect(button(form, "Apply").hasAttribute("disabled")).toBe(false)
        await app.act(() => press(button(form, "Apply")))
        expect(form.querySelector("[role=alert]")?.textContent).toContain("Rewrites history already published on feature/laneway")
        expect(rewords.map(call => call.token)).toEqual([undefined])
        await app.act(() => press(button(form, "Rewrite history")))
        expect(rewords.map(call => call.token)).toEqual([undefined, "reword"])
        expect(trail().querySelector("[aria-label='Reword commit Inspect changes']") == null).toBe(true)
    })

    test("the column's branch renames in place from its heading, and a refused name keeps the editor open", async () => {
        let scenario = inspectionScenario()
        let branch = scenario.graph.branches[1]!
        let requests: LocalRequest[] = []
        let app = await startReactApp({
            ...scenario.api,
            localOperation: async (id, request) => {
                if (request.action == "commit-info")
                    return scenario.api.localOperation(id, request)
                requests.push(request)
                if (request.action != "branch-rename")
                    throw new Error(`Unexpected ${request.action}`)
                if (request.newName == "main")
                    return { ok: false, error: { message: "Choose an unused local branch name." } }
                let ref = `refs/heads/${request.newName}`
                Object.assign(branch, {
                    id: `branch:${ref}`,
                    name: request.newName,
                    preferredRef: ref,
                    refs: [ref],
                    aliases: [request.newName],
                    localRefs: [ref],
                })
                return performed()
            },
        })
        let heading = () => trail().querySelector<HTMLElement>(".stack-heading")!
        let field = () => heading().querySelector<HTMLInputElement>("input")!

        // F2 on the name edits in place instead of opening the rename dialog.
        await app.act(() => key(button(heading(), "Rename branch feature/laneway"), "F2"))
        expect(document.querySelector("[role=dialog]") == null).toBe(true)
        expect(field().getAttribute("aria-label")).toBe("New name for branch feature/laneway")
        await app.act(() => type(field(), "feature/abandoned"))
        await app.act(() => key(field(), "Escape"))
        expect(heading().querySelector("input") == null).toBe(true)

        await app.act(() => press(button(heading(), "Rename branch feature/laneway")))
        await app.act(() => type(field(), "main"))
        await app.act(() => key(field(), "Enter"))
        expect(heading().querySelector("[role=alert]")?.textContent).toBe("Choose an unused local branch name.")
        await app.act(() => type(field(), "feature/renamed"))
        expect(field().value).toBe("feature/renamed")
        await app.act(() => key(field(), "Enter"))

        expect(requests).toEqual([{ action: "branch-rename", name: "feature/laneway", newName: "main" }, {
            action: "branch-rename",
            name: "feature/laneway",
            newName: "feature/renamed",
        }])
        expect(button(heading(), "Rename branch feature/renamed").textContent).toBe("feature/renamed")
        expect(document.querySelector("[data-column-id='branch:refs/heads/feature/renamed']")).not.toBeNull()
        expect(scenario.saved().repositories[0]!.columns.map(column => column.id)).toContain("branch:refs/heads/feature/renamed")
    })

    test("Delete on a branch column deletes the branch and the commits only it holds at once, with Undo in the notice", async () => {
        let scenario = inspectionScenario()
        let calls: { request: LocalRequest; token?: string }[] = []
        let transitions: string[] = []
        let app = await startReactApp({
            ...scenario.api,
            localOperation: async (id, request, token) => {
                calls.push({ request, token })
                if (request.action != "branch-delete")
                    return scenario.api.localOperation(id, request)
                return {
                    ok: true,
                    result: { type: "result", command: "local", status: "performed", message: "Deleted branch feature/laneway and the commits only it held." },
                }
            },
            transitionOperation: async (_id, action) => {
                transitions.push(action)
                return { ok: true }
            },
        })
        let column = document.querySelector<HTMLElement>("[data-column-id='branch:refs/heads/feature/laneway']")!

        await app.act(() => key(column, "Delete"))

        let deletion: LocalRequest = { action: "branch-delete", name: "feature/laneway", confirmed: true }
        expect(calls.filter(call => call.request.action == "branch-delete")).toEqual([{ request: deletion, token: undefined }])
        expect(document.querySelector("[role=dialog]") == null).toBe(true)
        expect(toast()?.textContent).toContain("Deleted branch feature/laneway and the commits only it held.")
        await app.act(() => press(button(toast()!, "Undo")))
        expect(transitions).toEqual(["undo"])
    })

    test("a branch's menu moves its commits into its base at once, with Undo in the notice", async () => {
        let scenario = inspectionScenario()
        let [main, branch] = scenario.graph.branches
        let calls: { request: LocalRequest; token?: string }[] = []
        let transitions: string[] = []
        let app = await startReactApp({
            ...scenario.api,
            localOperation: async (id, request, token) => {
                calls.push({ request, token })
                return request.action == "move-into-base"
                    ? { ok: true, result: { type: "result", command: "local", status: "performed", message: "Moved 1 commit into main." } }
                    : scenario.api.localOperation(id, request)
            },
            transitionOperation: async (_id, action) => {
                transitions.push(action)
                return { ok: true }
            },
        })

        await app.act(() => press(button(trail(), "Actions for branch feature/laneway")))
        await app.act(() => press(menuItem("Move 1 commit into main")))

        let move: LocalRequest = { action: "move-into-base", branch: branch!.preferredRef, tip: branch!.tip, base: main!.preferredRef, baseTip: main!.tip }
        expect(calls.filter(call => call.request.action == "move-into-base")).toEqual([{ request: move, token: undefined }])
        expect(toast()?.textContent).toContain("Moved 1 commit into main.")
        await app.act(() => press(button(toast()!, "Undo")))
        expect(transitions).toEqual(["undo"])
    })

    test("a commit's menu soft resets the worktree's branch to it at once, with Undo in the notice, except at the branch's tip", async () => {
        let scenario = inspectionScenario()
        let branch = scenario.graph.branches[1]!
        let worktree = branch.checkedOut[0]!
        worktree.branchRef = branch.preferredRef
        let previous = "4".repeat(40)
        let calls: { request: LocalRequest; token?: string }[] = []
        let transitions: string[] = []
        let app = await startReactApp({
            ...scenario.api,
            readBranchHistory: async (_id, request) => ({
                ok: true,
                page: {
                    branchRef: request.branchRef,
                    tip: request.tip,
                    baseTips: request.baseTips,
                    commits: [commit(branch.tip, "Latest", [previous]), commit(previous, "Earlier", [scenario.graph.branches[0]!.tip])],
                },
            }),
            localOperation: async (id, request, token) => {
                calls.push({ request, token })
                return request.action == "soft-reset"
                    ? {
                        ok: true,
                        result: { type: "result", command: "local", status: "performed", message: "Reset feature/laneway back a commit, keeping its changes." },
                    }
                    : scenario.api.localOperation(id, request)
            },
            transitionOperation: async (_id, action) => {
                transitions.push(action)
                return { ok: true }
            },
        })

        await app.act(() => press(button(commitRows()[0]!, "Actions for commit Latest")))
        expect(document.querySelector("[role=menu]")?.textContent).not.toContain("Soft reset")
        await app.act(() => key(menuItem("Compare with…"), "Escape"))
        await app.act(() => press(button(commitRows()[1]!, "Actions for commit Earlier")))
        await app.act(() => press(menuItem("Soft reset feature/laneway to here")))

        let reset: LocalRequest = { action: "soft-reset", path: worktree.path, branch: branch.preferredRef, head: branch.tip, commit: previous }
        expect(calls.filter(call => call.request.action == "soft-reset")).toEqual([{ request: reset, token: undefined }])
        expect(toast()?.textContent).toContain("Reset feature/laneway back a commit, keeping its changes.")
        await app.act(() => press(button(toast()!, "Undo")))
        expect(transitions).toEqual(["undo"])
    })

    test("a branch whose base moved on after it forked offers no move into that base", async () => {
        let scenario = inspectionScenario()
        scenario.graph.branches[1]!.behindBase = true
        let app = await startReactApp(scenario.api)

        await app.act(() => press(button(trail(), "Actions for branch feature/laneway")))

        expect([...document.querySelectorAll("[role=menu] [role=menuitem]")].map(item => item.textContent)).toEqual([
            "Compare with…",
            "Delete branch",
            "Copy branch name",
        ])
    })

    test("a deletion's Undo notice goes as soon as another operation starts, since Undo undoes the latest one", async () => {
        let scenario = inspectionScenario()
        let app = await startReactApp({
            ...scenario.api,
            localOperation: async (id, request) => request.action == "branch-delete" ? performed() : scenario.api.localOperation(id, request),
        })
        let column = document.querySelector<HTMLElement>("[data-column-id='branch:refs/heads/feature/laneway']")!
        await app.act(() => key(column, "Delete"))
        expect(toast()?.textContent).toContain("Deleted branch feature/laneway.")

        await app.act(() => press(button(document.body, "Undo last operation")))

        expect(toast() == null).toBe(true)
    })
})

function commit(objectId: string, subject: string, parentIds = ["1".repeat(40)]): BranchHistoryCommit {
    return { objectId, parentIds, subject, authorName: "Developer", authorEmail: "developer@example.test", authoredAt: 1788566400 }
}

function performed(): LocalActionResult {
    return { ok: true, result: { type: "result", command: "local", status: "performed" } }
}

function trail() {
    return document.querySelector<HTMLElement>(".commit-trail")!
}

function commitRows() {
    return [...trail().querySelectorAll<HTMLElement>(".trail-commit")]
}

function stackNames() {
    return [...trail().querySelectorAll(".stack-name, .editable-name-button")].map(name => name.textContent)
}

function toast() {
    return document.querySelector<HTMLElement>("[role=alertdialog]")
}

function menuItem(label: string) {
    let item = [...document.querySelectorAll<HTMLElement>("[role=menu] :is([role=menuitem], [role=menuitemcheckbox])")].find(item => item.textContent == label)
    if (!item)
        throw new Error(`No ${label} menu item`)
    return item
}

function option(label: string) {
    let item = [...document.querySelectorAll<HTMLElement>("[role=listbox] [role=option]")].find(item => item.textContent == label)
    if (!item)
        throw new Error(`No ${label} option in: ${document.querySelector("[role=listbox]")?.textContent}`)
    return item
}

function key(target: Element, key: string) {
    target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
}
