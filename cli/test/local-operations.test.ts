import { RepositoryGit } from "@laneway/git"
import type { LocalRequest, LocalResult } from "@laneway/shared"
import { afterEach, expect, spyOn, test } from "bun:test"
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve, sep } from "node:path"
import { executeOperationCommand } from "../src/operations/operation-runtime"

let temporary: string[] = []
afterEach(async () => {
    for (let path of temporary.splice(0)) {
        if (!resolve(path).startsWith(resolve(tmpdir()) + sep))
            throw new Error("Invalid fixture path")
        await rm(path, { recursive: true, force: true })
    }
})
test("reading the commit header, creating a branch and staging a file skip unrelated clean filters", async () => {
    let path = await fixture()
    await writeFile(join(path, ".git", "info", "attributes"), "other.txt filter=broken\n")
    git(path, "config", "filter.broken.clean", "false")
    git(path, "config", "filter.broken.required", "true")
    await writeFile(join(path, "other.txt"), "untracked\n")
    await writeFile(join(path, "a.txt"), "selected\n")

    expect(await preview(path, { action: "commit-info", path, review: false })).toMatchObject({ branch: "main", lastCommit: { title: "initial" } })
    let branch: LocalRequest = { action: "branch-create", name: "topic", commit: git(path, "rev-parse", "HEAD") }
    await executeOperationCommand({ command: "local", request: branch, noWait: false }, path)
    expect(git(path, "rev-parse", "topic")).toBe(branch.commit!)
    let stage: LocalRequest = { action: "stage", path, files: ["a.txt"], unstage: false }
    let result = await executeOperationCommand({ command: "local", request: stage, noWait: false }, path) as LocalResult
    expect(result.indexPaths).toEqual(["a.txt"])
    expect(result.stagedToken).toBe((await preview(path, { action: "commit-info", path, review: true })).token)
    expect(git(path, "show", ":a.txt")).toBe("selected")
    await transition(path, "undo")
    expect(git(path, "show", ":a.txt")).toBe("base")
}, 60_000)

test("Undo ignores an unchanged selected file that another client stages later", async () => {
    let path = await fixture()
    await commitFile(path, "b.txt", "unchanged")
    await writeFile(join(path, "a.txt"), "updated\n")
    let request: LocalRequest = { action: "stage", path, files: ["a.txt", "b.txt"], unstage: false }
    let result = await executeOperationCommand({ command: "local", request, noWait: false }, path) as LocalResult
    expect(result.indexPaths).toEqual(["a.txt"])
    await writeFile(join(path, "b.txt"), "later\n")
    git(path, "add", "b.txt")
    await transition(path, "undo")
    expect(git(path, "diff", "--cached", "--name-only")).toBe("b.txt")
    await transition(path, "redo")
    expect(git(path, "show", ":b.txt")).toBe("later")
    expect(git(path, "show", ":a.txt")).toBe("updated")
}, 60_000)

test("undo and redo stage only the chosen path, keeping later edits and unrelated staging", async () => {
    let path = await fixture()
    await writeFile(join(path, "a.txt"), "staged\n")
    await perform(path, { action: "stage", path, files: ["a.txt"], unstage: false })
    await writeFile(join(path, "a.txt"), "later\n")
    await writeFile(join(path, "b.txt"), "also staged\n")
    git(path, "add", "b.txt")

    expect(await transition(path, "undo")).toMatchObject({ indexWorktree: path, indexPaths: ["a.txt"] })
    expect(git(path, "show", ":a.txt")).toBe("base")
    expect(git(path, "show", ":b.txt")).toBe("also staged")
    expect(await readFile(join(path, "a.txt"), "utf8")).toBe("later\n")

    expect(await transition(path, "redo")).toMatchObject({ indexWorktree: path, indexPaths: ["a.txt"] })
    expect(git(path, "show", ":a.txt")).toBe("staged")
    expect(git(path, "show", ":b.txt")).toBe("also staged")
    expect(await readFile(join(path, "a.txt"), "utf8")).toBe("later\n")
    expect(git(path, "stash", "list")).toBe("")
}, 60_000)

test("a commit without hooks keeps Git's distinct author and committer identities", async () => {
    let path = await fixture()
    git(path, "config", "author.name", "Original Author")
    git(path, "config", "committer.name", "Local Committer")
    await writeFile(join(path, "a.txt"), "updated\n")
    await perform(path, { action: "commit", path, title: "Update", message: "" })
    expect(git(path, "log", "-1", "--format=%an / %cn")).toBe("Original Author / Local Committer")
}, 60_000)

test("a change to the index during commit signing stops the commit and keeps the outside staging", async () => {
    let path = await fixture()
    let before = git(path, "rev-parse", "HEAD")
    await writeFile(join(path, "a.txt"), "reviewed\n")
    git(path, "add", "a.txt")
    let command = RepositoryGit.prototype.command
    let intercept = spyOn(RepositoryGit.prototype, "command").mockImplementation(async function(this: RepositoryGit, ...args) {
        let result = await command.apply(this, args)
        if (args[1][0] == "commit-tree" && args[0] == path) {
            await writeFile(join(path, "a.txt"), "outside\n")
            git(path, "add", "a.txt")
        }
        return result
    })
    try {
        await expect(perform(path, { action: "commit", path, title: "reviewed", message: "" })).rejects.toThrow("HEAD or the index changed")
        expect(git(path, "rev-parse", "HEAD")).toBe(before)
        expect(git(path, "show", ":a.txt")).toBe("outside")
    } finally {
        intercept.mockRestore()
    }
}, 60_000)

test("a staged review tolerates later working edits and unrelated filters but rejects a changed index", async () => {
    let path = await fixture()
    await writeFile(join(path, ".git", "info", "attributes"), "other.txt filter=broken\n")
    git(path, "config", "filter.broken.clean", "false")
    git(path, "config", "filter.broken.required", "true")
    await writeFile(join(path, "other.txt"), "untracked\n")
    await writeFile(join(path, "a.txt"), "first\n")
    git(path, "add", "a.txt")
    let review = () => preview(path, { action: "commit-info", path, review: true })
    let commit = (token: string) =>
        executeOperationCommand({
            command: "local",
            request: { action: "commit", path, title: "staged", message: "" },
            token,
            noWait: false,
        }, path)
    let first = await review()
    await writeFile(join(path, "a.txt"), "second\n")
    git(path, "add", "a.txt")
    await expect(commit(first.token)).rejects.toThrow("Repository content changed")

    let second = await review()
    await writeFile(join(path, "a.txt"), "later\n")
    let previous = git(path, "rev-parse", "HEAD")
    let result = await commit(second.token)
    expect(result).toMatchObject({
        status: "performed",
        committed: { branch: "main", objectId: git(path, "rev-parse", "HEAD"), previous, subject: "staged", authoredAt: expect.any(Number) },
    })
    expect(git(path, "show", "HEAD:a.txt")).toBe("second")
    expect(await readFile(join(path, "a.txt"), "utf8")).toBe("later\n")
}, 60_000)

test("staged snapshots preserve later edits; commits undo and redo exact trees", async () => {
    let path = await fixture()
    await writeFile(join(path, "a.txt"), "staged\n")

    expect((await perform(path, { action: "stage", path, files: ["a.txt"], unstage: false })).status).toBe("performed")

    await writeFile(join(path, "a.txt"), "later\n")

    expect((await perform(path, { action: "commit", path, title: "staged", message: "body" })).status).toBe("performed")

    let commit = git(path, "rev-parse", "HEAD")

    expect(git(path, "show", "HEAD:a.txt")).toBe("staged")
    expect(await readFile(join(path, "a.txt"), "utf8")).toBe("later\n")

    await transition(path, "undo")

    expect(git(path, "show", ":a.txt")).toBe("staged")
    expect(git(path, "show", "HEAD:a.txt")).toBe("base")

    await transition(path, "redo")

    expect(git(path, "rev-parse", "HEAD")).toBe(commit)
}, 60_000)

test("amend replaces the last commit on its parents with its author kept, and undo restores it", async () => {
    let path = await fixture()
    let base = git(path, "rev-parse", "HEAD")
    await writeFile(join(path, "a.txt"), "first\n")
    git(path, "commit", "-qam", "Subject that\nwraps\n\nOriginal body", "--author", "Other Author <other@example.invalid>", "--date", "2001-02-03T04:05:06Z")
    let original = git(path, "rev-parse", "HEAD")
    await writeFile(join(path, "b.txt"), "added\n")
    let request: LocalRequest = { action: "commit", path, title: "Amended", message: "New body", amend: true }

    expect((await preview(path, request)).lastCommit).toEqual({ objectId: original, title: "Subject that wraps", message: "Original body" })
    expect((await perform(path, request)).status).toBe("performed")
    expect(git(path, "rev-parse", "HEAD^")).toBe(base)
    expect(git(path, "log", "-1", "--format=%an <%ae> %aI")).toBe("Other Author <other@example.invalid> 2001-02-03T04:05:06Z")
    expect(git(path, "log", "-1", "--format=%B")).toBe("Amended\n\nNew body")
    expect(git(path, "show", "HEAD:a.txt")).toBe("first")
    expect(git(path, "show", "HEAD:b.txt")).toBe("added")

    await transition(path, "undo")

    expect(git(path, "rev-parse", "HEAD")).toBe(original)
}, 60_000)

test("SHA-256 commits honor clean filters, staged modes and signing failures", async () => {
    let path = await fixture(true, "sha256")
    git(path, "config", "filter.upper.clean", "tr a-z A-Z")
    git(path, "config", "filter.upper.smudge", "cat")
    await writeFile(join(path, ".gitattributes"), "a.txt filter=upper\n")
    await writeFile(join(path, "a.txt"), "filtered\n")
    await perform(path, { action: "stage", path, unstage: false })
    git(path, "update-index", "--chmod=+x", "a.txt")
    let request: LocalRequest = { action: "commit", path, title: "filtered", message: "body" }
    let original = git(path, "rev-parse", "HEAD")
    git(path, "config", "commit.gpgsign", "true")
    git(path, "config", "gpg.program", "laneway-missing-signing-program")

    expect((await perform(path, request)).status).toBe("failed")
    expect(git(path, "rev-parse", "HEAD")).toBe(original)

    git(path, "config", "commit.gpgsign", "false")

    expect((await perform(path, request)).status).toBe("performed")
    expect(git(path, "rev-parse", "HEAD")).toHaveLength(64)
    expect(git(path, "show", "HEAD:a.txt")).toBe("FILTERED")
    expect(git(path, "ls-tree", "HEAD", "a.txt")).toStartWith("100755")
    expect(git(path, "log", "-1", "--format=%an <%ae>")).toBe("Laneway Test <test@example.invalid>")
}, 60_000)

test("virtual branch creation remains independently undoable after a failed commit", async () => {
    let path = await fixture()
    git(path, "checkout", "--detach", "-q")
    await writeFile(join(path, "a.txt"), "virtual\n")

    expect((await perform(path, { action: "branch-create", name: "worktree/new", path })).status).toBe("performed")

    let hook = join(path, ".git", "hooks", "pre-commit")
    await writeFile(hook, "#!/bin/sh\nexit 1\n")
    await chmod(hook, 0o755)

    expect((await perform(path, { action: "commit", path, title: "fails", message: "" })).status).toBe("failed")
    expect(git(path, "branch", "--show-current")).toBe("worktree/new")

    await transition(path, "undo")

    expect(git(path, "diff", "--cached", "--name-only")).toBe("")

    await transition(path, "undo")

    expect(git(path, "branch", "--show-current")).toBe("")
    expect(git(path, "branch", "--list", "worktree/new")).toBe("")
    expect(await readFile(join(path, "a.txt"), "utf8")).toBe("virtual\n")
}, 60_000)
test("first commit includes untracked files and stale preview refuses external edits", async () => {
    let path = await fixture(false)
    let request: LocalRequest = { action: "commit", path, title: "initial", message: "" }
    let old = await preview(path, { action: "commit-info", path, review: true })
    await writeFile(join(path, "a.txt"), "new\n")

    await expect(executeOperationCommand({ command: "local", request, token: old.token, noWait: false }, path)).rejects.toThrow("changed")
    let reviewed = await preview(path, { action: "commit-info", path, review: true })
    expect(await executeOperationCommand({ command: "local", request, token: reviewed.token, noWait: false }, path)).toMatchObject({ status: "performed" })
    expect(git(path, "show", "HEAD:a.txt")).toBe("new")

    await transition(path, "undo")

    expect(git(path, "status", "--porcelain")).toContain("?? a.txt")
}, 60_000)
test("rename preserves upstream; delete detaches dirty worktree and undo reattaches", async () => {
    let path = await fixture()
    git(path, "config", "branch.main.remote", "origin")
    git(path, "config", "branch.main.merge", "refs/heads/main")

    expect((await perform(path, { action: "branch-rename", name: "main", newName: "renamed" })).status).toBe("performed")
    expect(git(path, "config", "branch.renamed.merge")).toBe("refs/heads/main")

    await writeFile(join(path, "a.txt"), "dirty\n")

    expect((await perform(path, { action: "branch-delete", name: "renamed", confirmed: false })).status).toBe("failed")
    expect((await perform(path, { action: "branch-delete", name: "renamed", confirmed: true })).status).toBe("performed")
    expect(git(path, "branch", "--show-current")).toBe("")
    expect(await readFile(join(path, "a.txt"), "utf8")).toBe("dirty\n")

    await transition(path, "undo")

    expect(git(path, "branch", "--show-current")).toBe("renamed")
}, 60_000)
test("a staged rename with a status-like name still includes untracked edits in a stash", async () => {
    let path = await fixture()
    await commitFile(path, "DD old.txt", "original")
    git(path, "mv", "DD old.txt", "renamed.txt")
    await writeFile(join(path, "extra.txt"), "extra\n")
    let request: LocalRequest = { action: "stash-create", path, label: "rename" }
    expect((await preview(path, request)).staged).toBe(true)
    expect((await perform(path, request)).status).toBe("performed")
    await transition(path, "undo")
    expect(git(path, "show", ":renamed.txt")).toBe("original")
    expect(await readFile(join(path, "extra.txt"), "utf8")).toBe("extra\n")
}, 60_000)

test("a stash rejects edits after review and Undo restores the exact index, edits and untracked files", async () => {
    let path = await fixture()
    let request: LocalRequest = { action: "stash-create", path, label: "mixed" }
    await writeFile(join(path, "a.txt"), "staged\n")
    git(path, "add", "a.txt")
    await writeFile(join(path, "a.txt"), "edited\n")
    await writeFile(join(path, "new.txt"), "first\n")
    let { token } = await preview(path, request)
    await writeFile(join(path, "new.txt"), "later\n")
    await expect(executeOperationCommand({ command: "local", request, token, noWait: false }, path)).rejects.toMatchObject({
        code: "operation.precondition-failed",
    })
    expect(git(path, "stash", "list")).toBe("")
    expect((await perform(path, request)).status).toBe("performed")
    expect(git(path, "status", "--porcelain")).toBe("")
    await transition(path, "undo")
    expect(git(path, "show", ":a.txt")).toBe("staged")
    expect(await readFile(join(path, "a.txt"), "utf8")).toBe("edited\n")
    expect(await readFile(join(path, "new.txt"), "utf8")).toBe("later\n")
}, 60_000)

test("stash apply consumes stash, undo restores it, conflicts keep stash and marked Working Changes", async () => {
    let path = await fixture()
    await writeFile(join(path, "a.txt"), "stashed\n")

    expect((await perform(path, { action: "stash-create", path, label: "saved" })).status).toBe("performed")

    let objectId = git(path, "rev-parse", "refs/stash")
    let request: LocalRequest = { action: "stash-apply", path, objectId }

    expect((await perform(path, request)).status).toBe("performed")
    expect(git(path, "stash", "list")).toBe("")

    await transition(path, "undo")

    expect(git(path, "rev-parse", "refs/stash")).toBe(objectId)

    await writeFile(join(path, "a.txt"), "conflicting\n")
    git(path, "add", ".")
    git(path, "commit", "-qm", "conflict")

    expect((await perform(path, request)).status).toBe("performed")
    expect(git(path, "ls-files", "--unmerged")).toBe("")

    let marked = await readFile(join(path, "a.txt"), "utf8")

    expect(marked).toContain("<<<<<<< Current files before restoring stash (")
    expect(marked).toContain(">>>>>>> Stashed changes (")
    expect(git(path, "rev-parse", "refs/stash")).toBe(objectId)
}, 60_000)
test("moving a stash gives it to another branch or none, and undo gives it back; a rename takes it along, and a delete leaves it on none", async () => {
    let path = await fixture()
    git(path, "branch", "other")
    await writeFile(join(path, "a.txt"), "stashed\n")
    await perform(path, { action: "stash-create", path, label: "saved" })
    let objectId = git(path, "rev-parse", "refs/stash")
    let owner = async () => (await preview(path, { action: "stage", path, unstage: false })).stashes.find(stash => stash.objectId == objectId)?.branch

    expect(await owner()).toBe("main")
    expect((await perform(path, { action: "stash-move", objectId, branch: "other" })).status).toBe("performed")
    expect(await owner()).toBe("other")
    expect(git(path, "rev-parse", "refs/stash")).toBe(objectId)
    expect(git(path, "status", "--porcelain")).toBe("")

    await transition(path, "undo")
    expect(await owner()).toBe("main")
    await transition(path, "redo")
    expect(await owner()).toBe("other")

    await perform(path, { action: "branch-rename", name: "other", newName: "renamed" })
    expect(await owner()).toBe("renamed")
    await perform(path, { action: "stash-move", objectId, branch: null })
    expect(await owner()).toBeNull()
    await perform(path, { action: "stash-move", objectId, branch: "renamed" })
    await perform(path, { action: "branch-delete", name: "renamed", confirmed: true })
    expect(await owner()).toBeNull()

    expect(await perform(path, { action: "stash-move", objectId, branch: "missing" })).toMatchObject({
        status: "failed",
        message: "Choose a local branch for the stash.",
    })
    expect(await owner()).toBeNull()
}, 60_000)

test("hook changes request review; failed hooks preserve draft content without creating a commit", async () => {
    let path = await fixture()
    let hook = join(path, ".git", "hooks", "pre-commit")
    await writeFile(hook, '#!/bin/sh\nprintf "formatted\\n" > a.txt\ngit add a.txt\n')
    await chmod(hook, 0o755)
    await writeFile(join(path, "a.txt"), "input\n")
    let request: LocalRequest = { action: "commit", path, title: "hook", message: "" }
    let result = await perform(path, request)

    expect(result.status).toBe("hook-review")
    expect(result.changedFiles).toContain("a.txt")
    expect((await perform(path, { ...request, acceptHooks: result.hookToken })).status).toBe("performed")
    expect(git(path, "show", "HEAD:a.txt")).toBe("formatted")

    let original = git(path, "rev-parse", "HEAD")
    await writeFile(hook, "#!/bin/sh\nexit 1\n")
    await writeFile(join(path, "a.txt"), "another\n")

    expect((await perform(path, request)).status).toBe("failed")
    expect(git(path, "rev-parse", "HEAD")).toBe(original)
}, 60_000)
test("move into base advances the base to the branch's own commits, unchanged, and undo moves it back", async () => {
    let path = await fixture()
    let baseTip = git(path, "rev-parse", "main")
    git(path, "checkout", "-qb", "feature")
    await commitFile(path, "a.txt", "one")
    await commitFile(path, "a.txt", "two")
    let tip = git(path, "rev-parse", "feature")

    let result = await perform(path, moveIntoBase("refs/heads/feature", tip, baseTip))

    expect(result.message).toBe("Moved 2 commits into main.")
    expect([git(path, "rev-parse", "main"), git(path, "rev-parse", "feature")]).toEqual([tip, tip])

    await transition(path, "undo")

    expect(git(path, "rev-parse", "main")).toBe(baseTip)
}, 60_000)
test("move into base brings the worktree holding the base along with its Working Changes kept", async () => {
    let path = await fixture()
    await commitFile(path, "b.txt", "base")
    let baseTip = git(path, "rev-parse", "main")
    let linked = join(await mkdtemp(join(tmpdir(), "laneway-local-linked-")), "feature")
    temporary.push(resolve(linked, ".."))
    git(path, "worktree", "add", "-q", "-b", "feature", linked)
    await commitFile(linked, "a.txt", "moved")
    let tip = git(linked, "rev-parse", "HEAD")
    await writeFile(join(path, "b.txt"), "dirty\n")
    await writeFile(join(path, ".git", "info", "attributes"), "other.txt filter=broken\n")
    git(path, "config", "filter.broken.clean", "false")
    git(path, "config", "filter.broken.required", "true")
    await writeFile(join(path, "other.txt"), "untracked\n")

    let request = moveIntoBase("refs/heads/feature", tip, baseTip)
    await executeOperationCommand({ command: "local", request, noWait: false }, path)

    expect(git(path, "rev-parse", "HEAD")).toBe(tip)
    expect(await readFile(join(path, "a.txt"), "utf8")).toBe("moved\n")
    expect(git(path, "status", "--porcelain")).toBe("M b.txt\n?? other.txt")

    await transition(path, "undo")

    expect(git(path, "rev-parse", "HEAD")).toBe(baseTip)
    expect(await readFile(join(path, "a.txt"), "utf8")).toBe("base\n")
    expect(await readFile(join(path, "b.txt"), "utf8")).toBe("dirty\n")
}, 60_000)
test("move into base leaves the base where it was when the holding worktree's changes would be overwritten", async () => {
    let path = await fixture()
    let baseTip = git(path, "rev-parse", "main")
    let linked = join(await mkdtemp(join(tmpdir(), "laneway-local-linked-")), "feature")
    temporary.push(resolve(linked, ".."))
    git(path, "worktree", "add", "-q", "-b", "feature", linked)
    await commitFile(linked, "a.txt", "moved")
    await writeFile(join(path, "a.txt"), "dirty\n")

    let result = await perform(path, moveIntoBase("refs/heads/feature", git(linked, "rev-parse", "HEAD"), baseTip))

    expect(result.status).toBe("failed")
    expect(git(path, "rev-parse", "main")).toBe(baseTip)
    expect(await readFile(join(path, "a.txt"), "utf8")).toBe("dirty\n")
}, 60_000)
test("move into base refuses a base that moved on after the branch forked", async () => {
    let path = await fixture()
    git(path, "checkout", "-qb", "feature")
    await commitFile(path, "a.txt", "feature")
    let tip = git(path, "rev-parse", "feature")
    git(path, "checkout", "-q", "main")
    await commitFile(path, "b.txt", "main")

    await expect(preview(path, moveIntoBase("refs/heads/feature", tip, git(path, "rev-parse", "main"))))
        .rejects.toThrow("main has commits feature doesn't. Rebase feature onto main first.")
}, 60_000)
test("a soft reset moves the branch back, staging the changes of the commits it leaves, and undo moves only the branch", async () => {
    let path = await fixture()
    let commit = git(path, "rev-parse", "HEAD")
    await commitFile(path, "b.txt", "one")
    await commitFile(path, "c.txt", "two")
    let head = git(path, "rev-parse", "HEAD")
    git(path, "branch", "built-on-it")
    await writeFile(join(path, "a.txt"), "edited\n")
    await writeFile(join(path, "d.txt"), "untracked\n")
    let reset = softReset(path, head, commit)

    let result = await executeOperationCommand({ command: "local", request: reset, noWait: false }, path) as LocalResult

    expect(result.message).toBe("Reset main back 2 commits, keeping their changes.")
    expect([git(path, "rev-parse", "main"), git(path, "rev-parse", "built-on-it")]).toEqual([commit, head])
    expect(git(path, "status", "--porcelain")).toBe("M a.txt\nA  b.txt\nA  c.txt\n?? d.txt")

    await transition(path, "undo")

    expect(git(path, "rev-parse", "main")).toBe(head)
    expect(git(path, "status", "--porcelain")).toBe("M a.txt\n?? d.txt")

    await transition(path, "redo")

    expect(git(path, "rev-parse", "main")).toBe(commit)
    expect(git(path, "status", "--porcelain")).toBe("M a.txt\nA  b.txt\nA  c.txt\n?? d.txt")
}, 60_000)
test("a soft reset refuses a commit outside the branch's history, and a branch that has moved since it was chosen", async () => {
    let path = await fixture()
    let base = git(path, "rev-parse", "HEAD")
    git(path, "checkout", "-qb", "other")
    await commitFile(path, "b.txt", "other")
    let other = git(path, "rev-parse", "HEAD")
    git(path, "checkout", "-q", "main")
    await commitFile(path, "c.txt", "main")
    let head = git(path, "rev-parse", "HEAD")
    let perform = (request: LocalRequest) => executeOperationCommand({ command: "local", request, noWait: false }, path)

    await expect(perform(softReset(path, head, other))).rejects.toThrow("That commit isn't in main's history.")
    await expect(perform(softReset(path, base, base))).rejects.toThrow("The branch moved. Try again.")
    expect(git(path, "rev-parse", "main")).toBe(head)
}, 60_000)
test("a tag goes on the commit here and on the remote, annotated when it has a message", async () => {
    let path = await fixture()
    let remote = await bareRemote(path)
    let commit = git(path, "rev-parse", "HEAD")

    let light = await perform(path, { action: "tag-create", name: "v1", commit, message: "", remote: "origin" })
    await perform(path, { action: "tag-create", name: "v2", commit, message: "Second release", remote: "origin" })

    expect(light.message).toBe("Created tag v1 here and on origin.")
    expect([git(path, "cat-file", "-t", "v1"), git(path, "cat-file", "-t", "v2")]).toEqual(["commit", "tag"])
    expect(git(path, "tag", "-l", "--format=%(contents:subject)", "v2")).toBe("Second release")
    expect(git(remote, "for-each-ref", "--format=%(refname) %(objectname)", "refs/tags"))
        .toBe(`refs/tags/v1 ${commit}
refs/tags/v2 ${git(path, "rev-parse", "v2")}`)
}, 60_000)
test("a tag the remote refuses isn't created here either", async () => {
    let path = await fixture()
    await bareRemote(path)
    let first = git(path, "rev-parse", "HEAD")
    await commitFile(path, "a.txt", "later")
    git(path, "push", "-q", "origin", "HEAD:refs/tags/v1")

    let result = await perform(path, { action: "tag-create", name: "v1", commit: first, message: "", remote: "origin" })

    expect(result).toMatchObject({ status: "failed", message: "origin already has a tag named v1." })
    expect(git(path, "tag", "-l")).toBe("")
    expect(git(path, "for-each-ref", "refs/remotes")).toBe("")
}, 60_000)
test("a tag needs an unused name and, with remotes, the remote to go to", async () => {
    let path = await fixture()
    let commit = git(path, "rev-parse", "HEAD")
    git(path, "tag", "v1")

    await expect(preview(path, { action: "tag-create", name: "v1", commit, message: "" })).rejects.toThrow("There's already a tag named v1.")
    await expect(preview(path, { action: "tag-create", name: "bad..name", commit, message: "" })).rejects.toThrow("bad..name isn't a valid tag name.")
    await bareRemote(path)
    await expect(preview(path, { action: "tag-create", name: "v2", commit, message: "" }))
        .rejects.toThrow("Choose a remote in the Branch Graph's settings to create the tag on.")
}, 60_000)
test("a tag in a repository without remotes stays here, and undo removes it", async () => {
    let path = await fixture()

    let result = await perform(path, { action: "tag-create", name: "v1", commit: git(path, "rev-parse", "HEAD"), message: "" })

    expect(result.message).toBe("Created tag v1.")
    await transition(path, "undo")
    expect(git(path, "tag", "-l")).toBe("")
}, 60_000)
async function bareRemote(path: string) {
    let remote = await mkdtemp(join(tmpdir(), "laneway-local-remote-"))
    temporary.push(remote)
    git(remote, "init", "-q", "--bare")
    git(path, "remote", "add", "origin", remote)
    return remote
}
async function commitFile(path: string, file: string, content: string) {
    await writeFile(join(path, file), `${content}\n`)
    git(path, "add", file)
    git(path, "commit", "-qm", content)
}
function moveIntoBase(branch: string, tip: string, baseTip: string): LocalRequest {
    return { action: "move-into-base", branch, tip, base: "refs/heads/main", baseTip }
}
function softReset(path: string, head: string, commit: string): LocalRequest {
    return { action: "soft-reset", path, branch: "refs/heads/main", head, commit }
}
async function fixture(initial = true, format = "sha1") {
    let path = await mkdtemp(join(tmpdir(), "laneway-local-test-"))
    temporary.push(path)
    git(path, "init", "-q", "-b", "main", `--object-format=${format}`)
    git(path, "config", "user.name", "Laneway Test")
    git(path, "config", "user.email", "test@example.invalid")
    git(path, "config", "commit.gpgsign", "false")
    await writeFile(join(path, "a.txt"), "base\n")
    if (initial) {
        git(path, "add", ".")
        git(path, "commit", "-qm", "initial")
    }
    return path
}
function git(cwd: string, ...args: string[]) {
    let result = Bun.spawnSync(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" })
    if (result.exitCode)
        throw new Error(result.stderr.toString())
    return result.stdout.toString().trim()
}
async function perform(path: string, request: LocalRequest) {
    return await executeOperationCommand({ command: "local", request, token: (await preview(path, request)).token, noWait: false }, path) as LocalResult
}
async function preview(path: string, request: LocalRequest) {
    return (await executeOperationCommand({ command: "local-preview", request, noWait: false }, path) as LocalResult).preview!
}

function transition(path: string, command: "undo" | "redo") {
    return executeOperationCommand({ command, noWait: false }, path)
}
