import { GitError, normalize, pathExists, readRegisteredWorktrees, type RepositoryGit, withConflictScratch } from "@laneway/git"
import { rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { applyStashConflict, dropStash } from "../conflicts/conflict-operations"
import { moveRegistration, recreateRegistration, registrationObjects, removeRegistration, setRegistrationLock } from "../worktrees/worktree-registration"
import { changedPaths, type ChangeRecorder, indexPaths, type Trees, worktreeTrees } from "./change-recorder"
import { OperationRuntimeError } from "./operation-contracts"
import type { Change } from "./operation-record"
import { metadataPath, readStashList } from "./repository-snapshot"

export interface ApplyContext {
    operationId: string
    action: "apply" | "undo" | "redo"
}

/** The same changes in the other direction. */
export function invertChanges(changes: Change[]): Change[] {
    return changes.map(change => ({ ...change, before: change.after, after: change.before } as Change))
}

/** Objects retention must keep reachable: every side that a later reversal may need. */
export function changeObjects(changes: Change[]) {
    let objects: Array<string | null | undefined> = []
    for (let change of changes) {
        switch (change.type) {
            case "ref":
            case "index":
                objects.push(change.before, change.after)
                break
            case "head":
                objects.push(...[change.before, change.after].filter(head => !head.startsWith("refs/")))
                break
            case "tree":
                objects.push(change.before.index, change.before.files, change.after.index, change.after.files)
                break
            case "stashes":
                objects.push(...change.before.map(s => s.object), ...change.after.map(s => s.object))
                break
            case "worktree":
                objects.push(...(change.before ? registrationObjects(change.before) : []), ...(change.after ? registrationObjects(change.after) : []))
                break
        }
    }
    return [...new Set(objects.filter((object): object is string => Boolean(object)))]
}

/** The same changes with a worktree at another path, for undoing a removal whose original path is occupied. */
export function relocateChanges(changes: Change[], from: string, to: string): Change[] {
    let moved = (path: string) => normalize(path) == normalize(from) ? to : path
    return changes.map(change => {
        switch (change.type) {
            case "head":
            case "tree":
            case "index":
                return { ...change, path: moved(change.path) }
            case "worktree":
                return {
                    ...change,
                    before: change.before && { ...change.before, path: moved(change.before.path) },
                    after: change.after && { ...change.after, path: moved(change.after.path) },
                }
            default:
                return change
        }
    })
}

/** The changes of one type. */
export function ofType<T extends Change["type"]>(changes: Change[], type: T) {
    return changes.filter((change): change is Extract<Change, { type: T }> => change.type == type)
}

/** The refs a change list expects to find in place, with the values it expects. */
export function expectedRefs(changes: Change[]) {
    return ofType(changes, "ref").filter(change => change.ref != "refs/stash").map(change => ({ ref: change.ref, expected: change.before }))
}

/**
 * Applies changes to the repository as it is now. Refs move in one transaction that expects the values the changes
 * start from, and that is the only check made: a worktree that has moved on is left alone, files are merged, and the
 * rest is applied on top of whatever is there ([ADR 0023](../../../docs/adr/0023-undo-reverses-recorded-changes.md)).
 */
export async function applyChanges(repo: RepositoryGit, changes: Change[], recorder: ChangeRecorder, context: ApplyContext) {
    let registrations = ofType(changes, "worktree")
    for (let change of registrations) {
        if (change.after && !change.before)
            await recreateRegistration(repo, change.after)
        else if (change.before && change.after)
            await applyRegistrationMove(repo, change)
    }

    await applyRefs(repo, ofType(changes, "ref").filter(change => change.ref != "refs/stash"), context.action)

    let movedOn = new Set<string>()
    for (let change of ofType(changes, "head")) {
        if (!await applyHead(repo, change))
            movedOn.add(normalize(change.path))
    }
    for (let change of ofType(changes, "index")) {
        if (!movedOn.has(normalize(change.path)))
            await applyIndex(repo, change, recorder)
    }
    for (let change of ofType(changes, "tree")) {
        if (!movedOn.has(normalize(change.path)))
            await applyTree(repo, change, recorder, context.action)
    }
    for (let change of ofType(changes, "stashes"))
        await applyStashes(repo, change)
    for (let change of ofType(changes, "config")) {
        await repo.run(repo.descriptor.mainWorktree, ["config", "--local", "--unset-all", change.key])
        for (let value of change.after)
            await repo.command(repo.descriptor.mainWorktree, ["config", "--local", "--add", change.key, value])
    }
    for (let change of ofType(changes, "metadata")) {
        if (change.after == null)
            await rm(metadataPath(repo), { force: true })
        else
            await writeFile(metadataPath(repo), change.after)
    }

    for (let change of registrations) {
        if (change.before && !change.after) {
            let retained = await removeRegistration(repo, change.before, context.operationId)
            if (retained)
                recorder.removing.set(change.id, retained)
        }
    }
}

async function applyRefs(repo: RepositoryGit, changes: Extract<Change, { type: "ref" }>[], action: string) {
    if (!changes.length)
        return
    try {
        await repo.updateRefs(changes.map(change => ({ ref: change.ref, before: change.before, after: change.after })))
    } catch (error) {
        if (!(error instanceof GitError))
            throw error
        for (let change of changes) {
            let actual = await repo.resolveRef(change.ref)
            if (actual != change.before)
                throw refMoved(change.ref, action, change.before, actual)
        }
        throw new OperationRuntimeError("operation.precondition-failed", `Git refused to move refs for ${action}: ${error.message}`, { reason: "ref-changed" })
    }
}

export function refMoved(ref: string, action: string, expected: string | null, actual: string | null) {
    let name = ref.replace(/^refs\/heads\//, "")
    return new OperationRuntimeError(
        "operation.precondition-failed",
        `${name} moved outside Laneway, so this operation cannot be ${action == "undo" ? "undone" : action == "redo" ? "redone" : "applied"}.`,
        { reason: "ref-changed", ref, expected, actual },
    )
}

async function applyHead(repo: RepositoryGit, change: Extract<Change, { type: "head" }>) {
    let worktree = (await readRegisteredWorktrees(repo)).find(w => !w.missing && normalize(w.path) == normalize(change.path))
    if (!worktree)
        return
    let current = worktree.branchRef ?? worktree.head
    // A worktree that has since checked out something else keeps it; its branch still moves.
    if (current != change.before || current == change.after)
        return
    if (change.after.startsWith("refs/"))
        await repo.command(worktree.path, ["symbolic-ref", "HEAD", change.after])
    else
        await repo.command(worktree.path, ["update-ref", "--no-deref", "HEAD", change.after])
    return true
}

/** Reset just the paths this operation staged or unstaged. Later staging elsewhere and all files on disk stay put. */
async function applyIndex(repo: RepositoryGit, change: Extract<Change, { type: "index" }>, recorder: ChangeRecorder) {
    let worktree = (await readRegisteredWorktrees(repo)).find(w => !w.missing && normalize(w.path) == normalize(change.path))
    if (!worktree)
        return
    let path = worktree.path
    let paths = change.paths ? Buffer.from(change.paths.join("\0") + "\0") : await changedPaths(repo, path, change.before, change.after)
    recorder.indexPaths = change.paths ?? indexPaths(paths)
    if (paths.length) {
        await recorder.index(
            path,
            () => repo.command(path, ["--literal-pathspecs", "reset", "-q", change.after, "--pathspec-from-file=-", "--pathspec-file-nul"], paths),
        )
        // If another client changed the index, the reverse operation may affect a smaller set of paths.
        let done = recorder.trees.at(-1)
        if (done?.type == "index" && done.path == path && done.before == change.before && done.after == change.after && recorder.indexPaths)
            done.paths = recorder.indexPaths
    }
}

/** A file can also collide with a directory replacing it, in either direction. */
function overlaps(left: string[], right: string[]) {
    let names = new Set(left)
    let parents = new Set<string>()
    for (let name of left) {
        for (let i = name.indexOf("/"); i >= 0; i = name.indexOf("/", i + 1))
            parents.add(name.slice(0, i))
    }
    return right.some(name => {
        if (names.has(name) || parents.has(name))
            return true
        for (let i = name.indexOf("/"); i >= 0; i = name.indexOf("/", i + 1)) {
            if (names.has(name.slice(0, i)))
                return true
        }
        return false
    })
}

/** Apply only the paths that changed. A temporary index lets restore remove an untracked file the operation added. */
async function applySeparatePaths(repo: RepositoryGit, path: string, change: Extract<Change, { type: "tree" }>, current: Trees, recorder: ChangeRecorder) {
    let { before, after } = change
    let [files, index, laterFiles, laterIndex] = await Promise.all([
        changedPaths(repo, path, before.files, after.files),
        changedPaths(repo, path, before.index, after.index),
        changedPaths(repo, path, before.files, current.files),
        changedPaths(repo, path, before.index, current.index),
    ])
    let names = (a: Buffer, b: Buffer) => Buffer.concat([a, b]).toString().split("\0").filter(Boolean).map(name => name.toLowerCase())
    if (overlaps(names(files, index), names(laterFiles, laterIndex)))
        return false

    await withConflictScratch(async directory => {
        let env = { GIT_INDEX_FILE: join(directory, "index") }
        await repo.command(path, ["read-tree", before.files], undefined, env)
        await repo.command(
            path,
            ["--literal-pathspecs", "restore", "--worktree", "--source", after.files, "--pathspec-from-file=-", "--pathspec-file-nul"],
            files,
            env,
        )
        recorder.tree(path, before, { index: before.index, files: after.files })
        if (index.length) {
            await repo.command(path, ["--literal-pathspecs", "reset", "-q", after.index, "--pathspec-from-file=-", "--pathspec-file-nul"], index)
            recorder.tree(path, before, after)
        }
    })
    return true
}

/** Use Git's two-tree checkout for ordinary tree moves. Only overlapping edits need stash and conflict handling. */
async function applyTree(repo: RepositoryGit, change: Extract<Change, { type: "tree" }>, recorder: ChangeRecorder, action: string) {
    // Older staging entries recorded the same files on both sides.
    if (change.before.files == change.after.files)
        return applyIndex(repo, { type: "index", path: change.path, before: change.before.index, after: change.after.index }, recorder)
    let worktree = (await readRegisteredWorktrees(repo)).find(w => !w.missing && normalize(w.path) == normalize(change.path))
    if (!worktree || !await pathExists(worktree.path))
        return
    let path = worktree.path
    if (change.before.index == change.before.files && change.after.index == change.after.files) {
        let args = ["-m", "-u", change.before.files, change.after.files]
        if (!(await repo.run(path, ["read-tree", "--dry-run", ...args])).exitCode) {
            await repo.command(path, ["read-tree", ...args])
            recorder.tree(path, change.before, change.after)
            return
        }
    }
    let current = await worktreeTrees(repo, path)
    if (current.index == change.after.index && current.files == change.after.files)
        return
    let exact = current.index == change.before.index && current.files == change.before.files
    if (!exact && await applySeparatePaths(repo, path, change, current, recorder))
        return

    // Tracking the current untracked files first lets the checkout remove or replace them.
    await repo.command(path, ["read-tree", current.files])
    await repo.command(path, ["read-tree", "--reset", "-u", change.after.files])
    await repo.command(path, ["read-tree", change.after.index])
    recorder.tree(path, current, change.after)
    if (exact)
        return

    let head = (await repo.run(path, ["rev-parse", "--verify", "--quiet", "HEAD"])).stdout.toString().trim()
    let base = await commitTree(repo, path, change.before.files, head ? [head] : [], "Files before the Working Changes made since\n")
    let index = await commitTree(repo, path, current.index, [base], "Index with the Working Changes made since\n")
    let stash = await commitTree(repo, path, current.files, [base, index], `Working Changes kept through ${action}\n`)
    await repo.command(path, ["stash", "store", "-m", `Working Changes kept through ${action}`, stash])
    if (!await applyStashConflict(repo, path, stash, recorder, true))
        await dropStash(repo, stash, recorder)
    recorder.tree(path, change.after, await worktreeTrees(repo, path))
}

async function commitTree(repo: RepositoryGit, path: string, tree: string, parents: string[], message: string) {
    let identity = {
        GIT_AUTHOR_NAME: "Laneway",
        GIT_AUTHOR_EMAIL: "undo@laneway.invalid",
        GIT_COMMITTER_NAME: "Laneway",
        GIT_COMMITTER_EMAIL: "undo@laneway.invalid",
    }
    return (await repo.command(path, ["commit-tree", tree, ...parents.flatMap(p => ["-p", p])], message, identity)).toString().trim()
}

/** Removes the entries the change drops and restores the ones it adds at their recorded positions, keeping the rest. */
async function applyStashes(repo: RepositoryGit, change: Extract<Change, { type: "stashes" }>) {
    let current = await readStashList(repo)
    let before = new Set(change.before.map(entry => entry.object))
    let after = new Set(change.after.map(entry => entry.object))
    let dropped = new Set([...before].filter(object => !after.has(object)))
    let path = repo.descriptor.mainWorktree
    // Drop only the recorded stash. Newer stashes may have shifted its position.
    if (dropped.size == 1 && change.after.every(entry => before.has(entry.object))) {
        let index = current.findIndex(entry => dropped.has(entry.object))
        if (index >= 0)
            await repo.command(path, ["stash", "drop", `stash@{${index}}`])
        return
    }
    let next = current.filter(entry => !dropped.has(entry.object))
    change.after.forEach((entry, position) => {
        if (!before.has(entry.object) && !next.some(item => item.object == entry.object))
            next.splice(Math.min(position, next.length), 0, entry)
    })
    // Reapplying a push leaves the other reflog entries intact too.
    if (next.length == current.length && next.every((entry, index) => entry == current[index]))
        return
    if (next.length == current.length + 1 && current.every((entry, index) => entry == next[index + 1])) {
        await repo.command(path, ["stash", "store", "-m", next[0].message, next[0].object])
        return
    }
    await repo.command(path, ["update-ref", "-d", "refs/stash"])
    for (let entry of [...next].reverse())
        await repo.command(path, ["stash", "store", "-m", entry.message, entry.object])
}

async function applyRegistrationMove(repo: RepositoryGit, change: Extract<Change, { type: "worktree" }>) {
    let before = change.before!, after = change.after!
    let worktree = (await readRegisteredWorktrees(repo)).find(w => w.id == change.id)
    if (!worktree)
        return
    if (normalize(before.path) != normalize(after.path) && normalize(worktree.path) == normalize(before.path)) {
        await moveRegistration(repo, worktree, after.path)
        worktree = { ...worktree, path: after.path }
    }
    if (before.locked != after.locked && worktree.locked == before.locked)
        await setRegistrationLock(repo, worktree, after.locked, after.lockReason)
}
