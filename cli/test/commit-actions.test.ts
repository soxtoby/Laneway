import type { CommitActionRequest, LocalResult } from "@laneway/shared"
import { afterEach, expect, test } from "bun:test"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"
import { executeOperationCommand } from "../src/operations/operation-runtime"
import { conflict, createCompositionFixtures, git, perform, preview } from "./composition-fixture"
import { apply, edit, session } from "./historical-edit-fixture"

let { fixture, cleanup } = createCompositionFixtures()
afterEach(cleanup)

test("drop replays later commits and keeps staged and unstaged edits through undo and redo", async () => {
    let { path } = await fixture()
    let first = await addCommit(path, "first")
    let tip = await addCommit(path, "last")
    await writeFile(join(path, "a.txt"), "staged\n")
    git(path, "add", "a.txt")
    await writeFile(join(path, "a.txt"), "unstaged\n")

    let result = await executeOperationCommand({ command: "local-transfer", request: action("drop", first), noWait: false }, path) as LocalResult

    expect(result.operationId).toBeTruthy()
    expect(git(path, "log", "--format=%s", "main..HEAD")).toBe("last")
    expect(git(path, "ls-files")).toBe("a.txt\nlast")
    expect(git(path, "status", "--porcelain")).toBe("MM a.txt")
    await executeOperationCommand({ command: "undo", noWait: false }, path)
    expect(git(path, "rev-parse", "HEAD")).toBe(tip)
    expect(git(path, "show", ":a.txt")).toBe("staged")
    await executeOperationCommand({ command: "redo", noWait: false }, path)
    expect(git(path, "ls-files")).toBe("a.txt\nlast")
    expect(await Bun.file(join(path, "a.txt")).text()).toBe("unstaged\n")
}, 60_000)

test("revert appends the inverse to just the chosen branch and leaves later changes in place", async () => {
    let { path } = await fixture()
    let first = await addCommit(path, "first")
    let tip = await addCommit(path, "last")
    git(path, "branch", "other")

    await perform(path, action("revert", first))

    expect(git(path, "rev-parse", "HEAD^", "other")).toBe(`${tip}\n${tip}`)
    expect(git(path, "log", "-1", "--format=%B")).toBe(`Revert "first"\n\nThis reverts commit ${first}.`)
    expect(git(path, "ls-files")).toBe("a.txt\nlast")
    expect(git(path, "status", "--porcelain")).toBe("")
    expect((await preview(path, action("revert", first))).composition?.noop).toBe(true)
}, 60_000)

test("squash keeps both messages, the previous author and the final tree across descendant branches", async () => {
    let { path, base } = await fixture()
    git(path, "config", "user.name", "Earlier author")
    await addCommit(path, "first")
    git(path, "config", "user.name", "Later author")
    let second = await addCommit(path, "second")
    git(path, "switch", "-c", "child")
    await addCommit(path, "last")
    let tree = git(path, "rev-parse", "HEAD^{tree}")

    await perform(path, action("squash", second))

    expect(git(path, "log", "-1", "--format=%an%n%B", "feature")).toBe("Earlier author\nfirst\n\nsecond")
    expect(git(path, "rev-parse", "feature^")).toBe(base)
    expect(git(path, "rev-parse", "HEAD^")).toBe(git(path, "rev-parse", "feature"))
    expect(git(path, "rev-parse", "HEAD^{tree}")).toBe(tree)
}, 60_000)

test("squash refuses to combine a child branch's first commit with its base even after the base advances", async () => {
    let { path } = await fixture()
    let parent = await addCommit(path, "parent")
    // The upstream at the fork identifies feature as the base even after both branches move on.
    git(path, "update-ref", "refs/remotes/origin/feature", parent)
    git(path, "branch", "--set-upstream-to=origin/feature")
    git(path, "switch", "-c", "child")
    let first = await addCommit(path, "first")
    let request = { ...action("squash", first), branch: "child" }

    await expect(preview(path, request)).rejects.toThrow("Base Branch")
    git(path, "switch", "feature")
    await addCommit(path, "advanced")
    await expect(preview(path, request)).rejects.toThrow("Base Branch")
    expect(git(path, "rev-parse", "child")).toBe(first)
}, 60_000)

test("drop and squash review the Publish destination with no upstream or a differently named upstream", async () => {
    let { path } = await fixture()
    let first = await addCommit(path, "first")
    let second = await addCommit(path, "second")
    git(path, "update-ref", "refs/remotes/origin/feature", first)

    let drop = await executeOperationCommand({ command: "local-transfer", request: action("drop", first), noWait: false }, path) as LocalResult
    expect(drop.preview?.composition?.published).toEqual(["feature"])
    git(path, "branch", "--set-upstream-to=origin/main")
    expect((await preview(path, action("squash", second))).composition?.published).toEqual(["feature"])
    expect(git(path, "rev-parse", "HEAD")).toBe(second)
}, 60_000)

test("drop refuses a stale menu and waits for approval before rewriting published commits", async () => {
    let { path } = await fixture()
    let first = await addCommit(path, "first")
    let tip = await addCommit(path, "last")
    git(path, "update-ref", "refs/remotes/origin/feature", tip)
    git(path, "branch", "--set-upstream-to=origin/feature")
    let request = action("drop", first)

    await expect(preview(path, { ...request, tip: first })).rejects.toThrow("branch moved")
    let result = await executeOperationCommand({ command: "local-transfer", request: { ...request, tip }, noWait: false }, path) as LocalResult
    expect(result.preview?.composition?.published).toEqual(["feature"])
    expect(git(path, "rev-parse", "HEAD")).toBe(tip)
}, 60_000)

test("squash moves a Historical Edit of the previous commit and its changes to the combined commit", async () => {
    let { path } = await fixture()
    let first = await addCommit(path, "first")
    let second = await addCommit(path, "second")
    await addCommit(path, "last")
    await edit(path, { action: "enter", path, commit: first })
    await writeFile(join(path, "first"), "edited\n")

    await perform(path, action("squash", second))

    let combined = git(path, "rev-parse", "feature^")
    expect(await session(path)).toMatchObject({ state: "active", commit: combined })
    expect(git(path, "rev-parse", "HEAD")).toBe(combined)
    expect(await Bun.file(join(path, "second")).text()).toBe("second\n")
    await apply(path)
    expect(git(path, "show", "feature^:first")).toBe("edited")
}, 60_000)

test("drop above a clean replay step keeps earlier conflicts provisional until accepted", async () => {
    let { path } = await fixture()
    let first = await addCommit(path, "first")
    await writeFile(join(path, "first"), "dependent\n")
    git(path, "commit", "-am", "dependent")
    await addCommit(path, "keep")
    let tip = await addCommit(path, "last")
    await perform(path, { ...action("drop", first), allowConflicts: true })
    let subject = (await conflict(path, { action: "list" })).conflicts[0].id

    await perform(path, action("drop", git(path, "rev-parse", "HEAD")))

    expect(git(path, "branch", "--show-current")).toStartWith("laneway/unresolved/")
    expect(git(path, "rev-parse", "feature")).toBe(tip)
    await acceptIncoming(path, subject)
    expect(git(path, "branch", "--show-current")).toBe("feature")
    expect(git(path, "ls-files")).toBe("a.txt\nfirst\nkeep")
    expect(git(path, "show", "feature:first")).toBe("dependent")
}, 60_000)

test("drop and revert wait for a conflict decision before changing the branch", async () => {
    let { path } = await fixture()
    let first = await addCommit(path, "first")
    await writeFile(join(path, "first"), "dependent\n")
    git(path, "commit", "-am", "dependent")
    let tip = git(path, "rev-parse", "HEAD")

    for (let command of ["drop", "revert"] as const) {
        let result = await executeOperationCommand({ command: "local-transfer", request: action(command, first), noWait: false }, path) as LocalResult
        expect(result.preview?.composition?.conflicts[0].files).toContain("first")
        expect(git(path, "rev-parse", "HEAD")).toBe(tip)
    }
    await perform(path, { ...action("revert", first), allowConflicts: true })
    expect(git(path, "branch", "--show-current")).toStartWith("laneway/unresolved/")
    expect(git(path, "rev-parse", "feature")).toBe(tip)

    let subject = (await conflict(path, { action: "list" })).conflicts[0].id
    await acceptIncoming(path, subject)

    expect(git(path, "branch", "--show-current")).toBe("feature")
    expect(git(path, "rev-parse", "HEAD^")).toBe(tip)
    expect(git(path, "ls-files")).toBe("a.txt")
}, 60_000)

test("dropping a file takes its changes out of the commit, keeps the rest, and replays later commits", async () => {
    let { path } = await fixture()
    let both = await addFiles(path, "both", { "x.txt": "x\n", "y.txt": "y\n" })
    await addCommit(path, "last")
    await writeFile(join(path, "a.txt"), "unstaged\n")

    let result = await executeOperationCommand(
        { command: "local-transfer", request: { ...action("drop", both), files: [{ path: "x.txt" }] }, noWait: false },
        path,
    ) as LocalResult

    expect(result.operationId).toBeTruthy()
    expect(result.message).toBe("Dropped x.txt from the commit.")
    expect(git(path, "log", "--format=%s", "main..HEAD")).toBe("last\nboth")
    expect(git(path, "show", "--format=", "--name-only", "HEAD^")).toBe("y.txt")
    expect(git(path, "ls-files")).toBe("a.txt\nlast\ny.txt")
    expect(await Bun.file(join(path, "a.txt")).text()).toBe("unstaged\n")
    await executeOperationCommand({ command: "undo", noWait: false }, path)
    expect(git(path, "show", "--format=", "--name-only", "HEAD^")).toBe("x.txt\ny.txt")
    expect(git(path, "ls-files")).toBe("a.txt\nlast\nx.txt\ny.txt")
}, 60_000)

test("dropping a renamed file puts back the file it was renamed from", async () => {
    let { path } = await fixture()
    git(path, "mv", "a.txt", "renamed.txt")
    let renamed = await addFiles(path, "rename", { "other.txt": "other\n" })

    await perform(path, { ...action("drop", renamed), files: [{ path: "renamed.txt" }] })

    expect(git(path, "ls-files")).toBe("a.txt\nother.txt")
    expect(git(path, "status", "--porcelain")).toBe("")
}, 60_000)

test("dropping every file of a commit waits to report the commit it removes", async () => {
    let { path } = await fixture()
    let only = await addCommit(path, "only")
    let tip = await addCommit(path, "last")

    let result = await executeOperationCommand(
        { command: "local-transfer", request: { ...action("drop", only), files: [{ path: "only" }] }, noWait: false },
        path,
    ) as LocalResult

    expect(result.preview?.composition?.removed).toEqual([only])
    expect(git(path, "rev-parse", "HEAD")).toBe(tip)
}, 60_000)

test("dropping a file a later commit edits waits for a conflict decision", async () => {
    let { path } = await fixture()
    let both = await addFiles(path, "both", { "x.txt": "x\n", "y.txt": "y\n" })
    await addFiles(path, "edit x", { "x.txt": "edited\n" })
    let tip = git(path, "rev-parse", "HEAD")

    let result = await executeOperationCommand(
        { command: "local-transfer", request: { ...action("drop", both), files: [{ path: "x.txt" }] }, noWait: false },
        path,
    ) as LocalResult

    expect(result.preview?.composition?.conflicts[0].files).toEqual(["x.txt"])
    expect(git(path, "rev-parse", "HEAD")).toBe(tip)
}, 60_000)

test("reverting files appends a commit reversing only their changes", async () => {
    let { path } = await fixture()
    let both = await addFiles(path, "both", { "a.txt": "changed\n", "x.txt": "x\n", "y.txt": "y\n" })
    let tip = await addCommit(path, "last")

    let result = await perform(path, { ...action("revert", both), files: [{ path: "a.txt" }, { path: "x.txt" }] })

    expect(result.message).toBe("Reverted the changes to 2 files.")
    expect(git(path, "rev-parse", "HEAD^")).toBe(tip)
    expect(git(path, "log", "-1", "--format=%B")).toBe(
        `Revert "both" in 2 files\n\nThis reverts the changes to these files in commit ${both}:\n\na.txt\nx.txt`,
    )
    expect(git(path, "show", "HEAD:a.txt")).toBe("one\ntwo\nthree")
    expect(git(path, "ls-files")).toBe("a.txt\nlast\ny.txt")
    expect(git(path, "status", "--porcelain")).toBe("")
    expect((await preview(path, { ...action("revert", both), files: [{ path: "x.txt" }] })).composition?.noop).toBe(true)

    await perform(path, { ...action("revert", both), files: [{ path: "y.txt" }] })
    expect(git(path, "log", "-1", "--format=%B")).toBe(`Revert "both" in y.txt\n\nThis reverts the changes to y.txt in commit ${both}.`)
}, 60_000)

test("only whole commits merge with their previous commit", async () => {
    let { path } = await fixture()
    await addCommit(path, "first")
    let second = await addCommit(path, "second")

    await expect(preview(path, { ...action("squash", second), files: [{ path: "second" }] })).rejects.toThrow("whole commits")
}, 60_000)

async function acceptIncoming(path: string, subject: string) {
    let view = (await conflict(path, { action: "inspect", subject })).view!
    await conflict(path, { action: "choose", subject, input: view.subject.input, revision: view.candidate.revision, file: "first", side: "right" })
    view = (await conflict(path, { action: "inspect", subject })).view!
    await conflict(path, { action: "accept", subject, input: view.subject.input, revision: view.candidate.revision })
}

function action(command: CommitActionRequest["action"], objectId: string): CommitActionRequest {
    return { action: command, branch: "feature", objectId, allowConflicts: false }
}

async function addFiles(path: string, subject: string, files: Record<string, string>) {
    for (let [name, content] of Object.entries(files)) {
        await writeFile(join(path, name), content)
        git(path, "add", name)
    }
    git(path, "commit", "-qm", subject)
    return git(path, "rev-parse", "HEAD")
}

async function addCommit(path: string, fileName: string) {
    await writeFile(join(path, fileName), fileName + "\n")
    git(path, "add", fileName)
    git(path, "commit", "-qm", fileName)
    return git(path, "rev-parse", "HEAD")
}
