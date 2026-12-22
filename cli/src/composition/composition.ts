import { blob, conflictHunks, conflictStateRef, gitText, historicalEditPrefix, normalize, pathExists, readConflictState, readRegisteredWorktrees, readStoredHistoricalEdits, replaceTreeFiles, replayTree, type RepositoryGit, retainedDocument, storeConflictState, storeHistoricalEdit, temporaryBranchPrefix, treeEntries } from "@laneway/git"
import type { CommitActionRequest, CompositionPreview, ConflictSubject, LocalPreview, LocalResult, ReplayStep, ResolutionCandidate, RewordRequest, RewriteRequest, UnresolvedStack } from "@laneway/shared"
import { HistoricalEditSessionSchema, LocalRequestSchema } from "@laneway/shared"
import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { type ChangeRecorder, worktreeTrees } from "../operations/change-recorder"
import { readRecordedRefs } from "../operations/repository-snapshot"
import { publishDestination, readLocalBranches } from "../publish"
import { commitAuthor, compositionCommit, hasPreCommit, prepareCommitContext, rawCommit } from "./composition-commits"
import { type CommitPlan, type Plan, readPlan, type RefsBefore, type WorkingPlan, writePlan } from "./composition-plan"
import { selectionTrees, workingTree } from "./composition-source"
import { extractFiles, isFileExtraction, prepareFileExtraction } from "./file-extraction"

type TreeChange = Awaited<ReturnType<typeof replayTree>>
let plans = new WeakMap<LocalPreview, Plan>()
let stableIdentity = { GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z", GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z" }

export async function prepareComposition(
    repo: RepositoryGit,
    request: RewriteRequest,
    expectedToken?: string,
): Promise<{ before: RefsBefore; preview: LocalPreview }> {
    if (repo.descriptor.shallow || repo.descriptor.partial || repo.descriptor.sparse)
        throw new Error("Composition requires a complete, non-sparse repository.")

    let compose = request.action == "compose" ? request : undefined
    let reworded = request.action == "reword" ? request.objectId : undefined
    let workingSource = compose && compose.source.kind == "working" ? compose.source.worktreePath : undefined
    let workingTarget = compose && compose.target.kind == "working" ? compose.target.worktreePath : undefined
    let extraction = compose && await prepareFileExtraction(repo, compose)
    if (extraction)
        return extraction

    let worktrees = await readRegisteredWorktrees(repo)
    if (workingSource != undefined && !worktrees.some(w => !w.missing && normalize(w.path) == normalize(workingSource)))
        throw new Error("Choose an available Registered Worktree as the source.")

    let affected = worktrees.filter(w => !w.missing).map(w => w.path)
    let before: RefsBefore = { refs: await readRecordedRefs(repo) }
    for (let w of worktrees.filter(w => !w.missing)) {
        for (let marker of ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"]) {
            if (await pathExists(join(w.gitDirectory, marker)))
                throw new Error("Finish the existing Git operation before composition.")
        }
        if ((await repo.command(w.path, ["ls-files", "--unmerged", "-z"])).length)
            throw new Error("Resolve the Git index conflicts before composition.")
    }

    let [remoteRefs, configuration, attributes] = await Promise.all([
        gitText(repo, ["for-each-ref", "--format=%(refname) %(objectname)", "refs/remotes", "refs/laneway/conflict-candidates"]),
        gitText(repo, ["config", "--null", "--list", "--includes"]),
        readFile(join(repo.descriptor.commonDirectory, "info", "attributes"), "utf8").catch(error => {
            if ((error as NodeJS.ErrnoException).code != "ENOENT")
                throw error
            return ""
        }),
    ])
    let token = id(
        JSON.stringify([before.refs, worktrees.map(w => [w.id, w.path, w.head, w.branchRef ?? null, w.missing])]),
        remoteRefs,
        configuration,
        attributes,
        JSON.stringify(LocalRequestSchema.parse({ ...request, allowConflicts: false })),
    )

    let cached = expectedToken == token ? await readPlan(repo, token) : undefined
    if (cached) {
        // A plan from another invocation rewrites worktrees from the trees it read then; its ref transaction guards the refs.
        for (let working of cached.plan.working) {
            let current = await worktreeTrees(repo, working.path)
            if (current.files != working.beforeTree || current.index != working.beforeIndex)
                throw new Error("Working Changes changed while preparing the transfer. Select and review it again.")
        }
        cached.plan.before = before
        plans.set(cached.preview, cached.plan)
        return { before, preview: cached.preview }
    }

    let [state, graph, selection, historicalEdits] = await Promise.all([
        readConflictState(repo, before.refs[conflictStateRef] ?? null),
        repo.startReadBranchGraph({ authorIdentities: { secondary: [] }, remotePatterns: [], selectedRemote: request.selectedRemote }).result,
        compose && compose.source.kind != "branch" ? selectionTrees(repo, compose) : undefined,
        // The checkpoint already lists session refs, so a repository without one skips the read.
        Object.keys(before.refs).some(ref => ref.startsWith(historicalEditPrefix)) ? readStoredHistoricalEdits(repo) : [],
    ])
    let originalState = structuredClone(state)
    let tips = new Map(Object.entries(before.refs).filter(([ref]) => ref.startsWith("refs/heads/") && !ref.startsWith(temporaryBranchPrefix)))
    for (let stack of state.stacks) {
        if (await repo.resolveRef(stack.temporaryRef) != (stack.steps.at(-1)?.current ?? stack.base))
            throw new Error("The unresolved stack moved externally. Refresh its recovery mapping first.")
        for (let b of stack.branches)
            tips.set(b.ref, b.current)
    }

    let history = (tips.size ? await gitText(repo, ["rev-list", "--format=%H %T %P", "--no-commit-header", ...new Set(tips.values())]) : "")
        .split("\n").filter(Boolean).map(line => line.split(" "))
    let parentMap = new Map(history.map(([oid, , ...parents]) => [oid, parents.filter(Boolean)]))
    let parents = async (_repo: RepositoryGit, value: string) => parentMap.get(value) ?? readParents(repo, value)
    let trees = new Map<string, Promise<string>>(history.map(([oid, tree]) => [oid, Promise.resolve(tree)]))
    let tree = (_repo: RepositoryGit, value: string) => {
        if (!trees.has(value))
            trees.set(value, readTree(repo, value))
        return trees.get(value)!
    }
    let draft = async (parent: string | undefined, value: string, source?: string, message?: string) => {
        let oid = await draftCommit(repo, parent, value, source, message)
        trees.set(oid, Promise.resolve(value))
        return oid
    }
    // Replaying onto a parent with the same tree as the old parent cannot change anything, so the merge is skipped.
    let sameTree = async (a: string, b: string) => a == b || await tree(repo, a) == await tree(repo, b)

    let primaryLocal = graph.primaryBranch.ref && graph.primaryBranch.remote
        ? `refs/heads/${graph.primaryBranch.ref.slice(`refs/remotes/${graph.primaryBranch.remote}/`.length)}`
        : undefined
    // Published Primary history may be rewritten, but the preview reports it so the user confirms before remote history changes.
    let publishedTip = primaryLocal && graph.primaryBranch.ref ? await repo.resolveRef(graph.primaryBranch.ref) : null
    let primaryReachable = publishedTip ? new Set((await gitText(repo, ["rev-list", publishedTip])).split("\n")) : new Set<string>()

    let preview: CompositionPreview = { branches: [], removed: [], conflicts: [], published: [], skipped: [], noop: false }
    let workingTrees = new Map<string, Promise<string>>()
    let currentTree = (path: string) => {
        let key = normalize(path)
        if (!workingTrees.has(key))
            workingTrees.set(key, workingTree(repo, path))
        return workingTrees.get(key)!
    }

    let commits: CommitPlan[] = [], candidates: Plan["candidates"] = []
    let oldSubjects = new Map(originalState.stacks.flatMap(s => s.steps.filter(s => s.conflict).map(s => [s.current, s.conflict!] as const)))
    let mutations = new Map<string, TreeChange>(), inserted = new Map<string, string>(), overrides = new Map<string, string>()
    let messages = new Map<string, string>()
    let replacements = new Map<string, string>()
    let newTips = new Map(tips)
    let stepByCommit = new Map<string, ReplayStep>(originalState.stacks.flatMap(s => s.steps.map(step => [step.current, step] as const)))
    let deleted = new Set<string>(), onlyBranches = new Set<string>()
    let sourceWorking: TreeChange | undefined, destinationWorking: TreeChange | undefined
    let merge = async (base: string, left: string, right: string, label: string, source?: string): Promise<TreeChange> => {
        let result = await replayTree(repo, base, left, right, id(base, left, right, source ?? label), { left: `Before ${label}`, right: `Incoming ${label}` })
        if (result.conflict) {
            let subject = source ? (await repo.commitDetails([source]))[source]?.subject ?? "Untitled commit" : label
            preview.conflicts.push({ subject, files: result.conflict.files.map(f => f.path) })
        }
        return result
    }

    if (request.action == "reword") {
        let at = request.objectId
        if (!await ancestor(repo, at, tip(request.branch)))
            throw new Error("The commit is not in the selected branch.")
        await editable(at)
        let message = await rewordMessage(repo, request)
        if (message.trimEnd() == (await commitMessage(repo, at)).trimEnd())
            preview.noop = true
        else {
            // The tree stays as it is; recording it as a mutation is what makes the commit and its descendants rewrite.
            mutations.set(at, { tree: await tree(repo, at) })
            messages.set(at, message)
        }
    } else if (request.action != "compose")
        await planCommitAction(request)
    else if (request.source.kind == "branch") {
        let { branch } = request.source
        if (request.target.kind != "branch" || request.mode != "move")
            throw new Error("Rebase a branch by moving it onto another branch.")
        // A remote-only destination is never rewritten, so its tip is as good a new base as a local branch.
        let target = request.target.branch
        let destination = target.startsWith("refs/remotes/")
            ? remoteRefs.split("\n").find(line => line.startsWith(`${target} `))?.slice(target.length + 1)
            : tip(target)
        let source = tip(branch)
        if (source != request.source.tip || destination != request.target.tip)
            throw new Error("A branch moved. Review the drop target again.")
        if (source == destination)
            throw new Error("A branch cannot be rebased onto itself.")
        if (await ancestor(repo, source, destination))
            throw new Error(`${displayName(target)} already contains ${displayName(branch)}.`)

        let bases = baseTips(branch)
        if (!bases.length)
            throw new Error(`Laneway can't tell where ${displayName(branch)}'s own commits begin, because it has no Base Branch.`)

        // Only the branch's own commits move: the range stops at its Base, whichever branch it is dropped onto.
        // Candidates of an ambiguous Base share their closest fork in linear history, so each bounds the same commits.
        let ranges = new Set(
            await Promise.all(
                bases.map(base => gitText(repo, ["rev-list", "--reverse", "--first-parent", "--no-commit-header", "--format=%H %s", source, "--not", base])),
            ),
        )
        if (ranges.size > 1)
            throw new Error(`${displayName(branch)}'s Base Branch candidates disagree about which commits are its own.`)
        preview.commits = [...ranges][0].split("\n").filter(Boolean).map(line => {
            let [objectId, ...subject] = line.split(" ")
            return { objectId, subject: subject.join(" ") }
        })
        let range = preview.commits.map(commit => commit.objectId)
        if (!range.length)
            throw new Error("The branch has no unique commits to rebase.")
        for (let commit of range)
            await editable(commit)
        if ((await parents(repo, range[0]))[0] == destination)
            preview.noop = true
        overrides.set(range[0], destination)
        if (!request.descendants)
            onlyBranches.add(refName(branch))
    } else {
        let sourceSubject = request.source.kind == "commit"
            ? oldSubjects.get(request.source.objectId)
            : state.working.find(w => normalize(w.path) == normalize(request.source.kind == "working" ? request.source.worktreePath : ""))?.conflict
        if (sourceSubject && selection) {
            let remainder = await replayTree(repo, selection.selected, selection.after, selection.base, id("protect-source", selection.selected))
            await protect(sourceSubject, await tree(repo, selection.after), remainder.tree)
        }
        if (request.target.kind == "branch" && (request.source.kind != "commit" || request.files))
            throw new Error("Branch rows accept whole commits, not file selections.")
        let target = request.target
        if (target.kind != "working") {
            let destination = tip(target.branch)
            if (target.kind == "branch" && destination != target.tip)
                throw new Error("The destination branch moved.")
            let at = target.kind == "commit" ? target.objectId : target.kind == "seam" ? target.parentId : destination
            if (!await ancestor(repo, at, destination))
                throw new Error("The target is not in the selected branch.")
            if (target.kind == "commit")
                await editable(at)
            let wholeCommit = request.source.kind == "commit" && !request.files ? request.source.objectId : undefined
            if (request.source.kind == "commit" && request.source.objectId == at && target.kind == "commit")
                throw new Error("Choose a different destination commit.")
            // A whole commit travels with its own message; only composed file selections need a new one.
            if (target.kind == "seam" && !wholeCommit && !request.message.trim())
                throw new Error("Enter a commit message before transferring changes.")
            if (
                target.kind == "seam" && wholeCommit && request.mode == "move" && request.source.kind == "commit" && request.source.branch
                && refName(request.source.branch) == refName(target.branch) && (at == wholeCommit || (await parents(repo, wholeCommit))[0] == at)
            ) {
                throw new Error("The commit is already in that position.")
            }
            // Another branch may only build atop Primary history; the Primary Branch itself accepts seams anywhere in its own history.
            if (primaryReachable.has(at) && at != destination && target.kind != "commit" && refName(target.branch) != primaryLocal) {
                let node = graph.branches.find(b => b.localRefs.includes(refName(target.branch)))
                if (!(node?.base.status == "known" && node.base.tip == at))
                    throw new Error("Choose an insertion seam inside the editable branch, or atop Primary Branch.")
            }
            let result = await merge(selection!.base, at, selection!.selected, "transferred changes")
            await skippedAt(at, result)
            if (result.tree == await tree(repo, at) && request.mode == "copy") {
                preview.noop = true
                preview.skipped.push(...selection!.paths)
            } else if (target.kind == "commit") {
                await protect(oldSubjects.get(at), await tree(repo, at), result.tree)
                mutations.set(at, result)
                // Moving a whole commit into another squashes them, so the destination keeps both messages.
                if (wholeCommit && request.mode == "move")
                    messages.set(at, await combinedMessage(repo, at, wholeCommit))
            } else {
                let message = wholeCommit ? undefined : request.message
                let oid = await draft(at, result.tree, wholeCommit, message)
                commits.push({ oid, parent: at, tree: result.tree, source: wholeCommit, message, conflict: result.conflict })
                inserted.set(at, oid)
            }
        } else {
            let holder = worktrees.find(w => !w.missing && normalize(w.path) == normalize(target.worktreePath))
            if (!holder)
                throw new Error("Choose an available Registered Worktree.")
            if (request.source.kind == "working" && normalize(request.source.worktreePath) == normalize(holder.path))
                throw new Error("Choose another destination.")
            let current = await currentTree(holder.path)
            destinationWorking = await merge(selection!.base, current, selection!.selected, "Working Changes transfer")
            await skippedAt(current, destinationWorking)
            await protect(state.working.find(w => normalize(w.path) == normalize(holder.path))?.conflict, current, destinationWorking.tree)
            if (current == destinationWorking.tree && request.mode == "copy") {
                preview.noop = true
                preview.skipped.push(...selection!.paths)
            }
        }

        if (!preview.noop && request.mode == "move") {
            if (request.source.kind == "commit") {
                let source = request.source.objectId
                await editable(source)
                let result = await merge(selection!.selected, source, selection!.base, "source remainder")
                await protect(oldSubjects.get(source), await tree(repo, source), result.tree)
                mutations.set(source, result)
                if (!request.files)
                    deleted.add(source)
            } else {
                sourceWorking = await merge(selection!.selected, selection!.after, selection!.base, "Working Changes remainder")
                await protect(
                    state.working.find(w => normalize(w.path) == normalize(request.source.kind == "working" ? request.source.worktreePath : ""))?.conflict,
                    await tree(repo, selection!.after),
                    sourceWorking.tree,
                )
            }
        }
    }

    let mapped = new Map<string, string>()
    // A rewritten step's source, its mutation on the old parent, is only drafted once an unresolved stack records the step.
    let lazySources = new Map<string, () => Promise<string>>()
    let descendants = new Map<string, string[]>()
    for (let [oid, ps] of parentMap) {
        for (let parent of ps)
            descendants.set(parent, [...(descendants.get(parent) ?? []), oid])
    }

    let affectedCommits = new Set([...mutations.keys(), ...overrides.keys(), ...inserted.keys(), ...replacements.keys()])
    for (let oid of affectedCommits) {
        for (let child of descendants.get(oid) ?? [])
            affectedCommits.add(child)
    }

    let visiting = new Set<string>()
    let insertedResults = new Map<string, string>()
    if (!preview.noop && affectedCommits.size) {
        for (let [ref, old] of tips) {
            if (onlyBranches.size && !onlyBranches.has(ref))
                continue
            let current = await rewrite(old, inheritsTarget(ref))
            if (inserted.has(old)) {
                let owns = compose != undefined && compose.target.kind != "working" && ref == refName(compose.target.branch)
                if (owns)
                    current = await insert(commits.find(c => c.oid == inserted.get(old))!, current)
            }
            newTips.set(ref, current)
        }
    }

    let changedBranches = [...newTips.keys()].filter(ref => tips.get(ref) != newTips.get(ref))
    // A shared unresolved stack is rebuilt as branch-sized boundaries. Retain
    // unchanged boundaries too, plus their dependent metadata, not just moved tips.
    let rebuilding = new Set<string>()
    for (let changed = true; changed;) {
        changed = false
        for (let stack of state.stacks) {
            if (
                !rebuilding.has(stack.id)
                && (stack.branches.some(b => changedBranches.includes(b.ref)) || stack.dependency && rebuilding.has(stack.dependency.stackId))
            ) {
                rebuilding.add(stack.id)
                changed = true
                for (let branch of stack.branches) {
                    if (!changedBranches.includes(branch.ref))
                        changedBranches.push(branch.ref)
                }
            }
        }
    }

    preview.removed = [...new Set(preview.removed)]
    if (preview.removed.length) {
        let details = await repo.commitDetails(preview.removed)
        preview.removedSubjects = Object.fromEntries(preview.removed.map(id => [id, details[id]?.subject ?? "Untitled commit"]))
    }
    preview.skipped = [...new Set(preview.skipped)]
    preview.branches = changedBranches.map(ref => ref.slice(11))

    let locals = request.action == "drop" || request.action == "squash" ? await readLocalBranches(repo, graph.availableRemotes) : undefined
    for (let ref of changedBranches) {
        let remoteTip = await publishedBranchTip(ref)
        if (remoteTip && !(await ancestor(repo, remoteTip, newTips.get(ref)!)))
            preview.published.push(ref.slice(11))
    }

    let refs: Plan["refs"] = [], affectedStacks = state.stacks.filter(s => s.branches.some(b => changedBranches.includes(b.ref)))
    state.stacks = state.stacks.filter(s => !affectedStacks.includes(s))
    let retainedStacks = new Map(state.stacks.flatMap(stack => stack.branches.map(branch => [branch.current, stack] as const)))
    let stackByBranch = new Map<string, UnresolvedStack>()
    let resolvedBranches = new Set<string>()
    let commitLookup = new Map(commits.map(c => [c.oid, c]))
    for (let ref of changedBranches)
        await branchStack(ref)
    for (let s of affectedStacks) {
        if (!state.stacks.some(current => current.temporaryRef == s.temporaryRef))
            refs.push({ ref: s.temporaryRef, before: before.refs[s.temporaryRef], after: null })
    }

    let working: WorkingPlan[] = []
    let sessions: Plan["sessions"] = []
    for (let holder of worktrees) {
        // A Historical Edit worktree takes part in rewrites of its original branch while staying detached at the edited commit.
        let edit = historicalEdits.find(stored => stored.edit.worktreeId == holder.id)
        let oldStack = originalState.stacks.find(s => s.temporaryRef == holder.branchRef)
        let ref = edit ? undefined : oldStack?.branches.at(-1)?.ref ?? holder.branchRef
        let followed = edit?.edit.branch ?? ref ?? ""
        let source = workingSource != undefined && normalize(holder.path) == normalize(workingSource)
        let target = workingTarget != undefined && normalize(holder.path) == normalize(workingTarget)
        if (!changedBranches.includes(followed) && !sourceWorking && !destinationWorking || !changedBranches.includes(followed) && !source && !target)
            continue
        if (holder.missing)
            throw new Error("An affected worktree is unavailable. Locate it before composition.")
        if (edit?.edit.state == "stale") {
            let name = displayName(edit.edit.branch)
            throw new Error(
                `The Historical Edit in ${holder.name} is out of date: ${edit.edit.reason} Restart it on the latest ${name}, or return to ${name}, first.`,
            )
        }
        let head = (await repo.command(holder.path, ["rev-parse", "HEAD"])).toString().trim()
        let current = await currentTree(holder.path), index = (await repo.command(holder.path, ["write-tree"])).toString().trim()
        let files: TreeChange = { tree: current }, staged: TreeChange = { tree: index }
        let stagedSource = source && sourceWorking && compose?.view == "staged"
        if (source && sourceWorking) {
            if (compose?.view == "staged")
                staged = sourceWorking
            else {
                files = sourceWorking
                if (compose?.view == "combined") {
                    if (compose.files?.some(f => f.lineIds))
                        staged = await merge(selection!.selected, index, selection!.base, "remaining staged changes")
                    else {
                        let original = await treeEntries(repo, selection!.base)
                        staged = {
                            tree: await replaceTreeFiles(repo, index, Object.fromEntries(selection!.paths.map(path => [path, original.get(path) ?? null]))),
                        }
                    }
                }
            }
        }

        let stashBase = target ? selection!.base : head
        let stashTree = target ? selection!.selected : files.tree
        let stashIndex = target ? selection!.base : staged.tree
        // A session on either half of a squash follows the combined commit. Other branches at its parent stay put.
        let edited = request.action == "squash" && parentMap.get(request.objectId)?.[0] == head ? request.objectId : head
        let newHead = edit && !preview.noop ? await rewrite(edited, inheritsTarget(edit.edit.branch)) : ref ? newTips.get(ref) ?? head : head
        if (edit && commits.find(c => c.oid == newHead)?.conflict)
            throw new Error("This transfer would leave the commit being edited conflicted. Apply it to a later commit instead.")
        if (!await sameTree(head, newHead)) {
            if (!stagedSource)
                files = await merge(head, newHead, files.tree, "worktree restoration")
            staged = await merge(head, newHead, staged.tree, "staged restoration")
        }
        if (stagedSource)
            files = await merge(index, staged.tree, current, "remaining unstaged changes")
        // Transfer onto the restored destination. Applying it before restacking can
        // erase the selected change when it was already in the destination's HEAD.
        if (target && destinationWorking)
            files = newHead == head ? destinationWorking : await merge(selection!.base, files.tree, selection!.selected, "Working Changes transfer")

        let existing = state.working.find(w => normalize(w.path) == normalize(holder.path) && !w.suspended)
        await protect(existing?.conflict, current, files.tree)
        if (existing) {
            files = await preserveConflict(existing.conflict, current, files)
            if (existing.beforeTree && files.tree != current) {
                let retained = await replayTree(repo, current, existing.beforeTree, files.tree, id(existing.id, "retained-working"))
                if (retained.conflict)
                    throw new Error("This transfer overlaps the saved pre-conflict Working Changes.")
                existing.beforeTree = retained.tree
            }
            existing.head = newHead
            existing.conflict = files.conflict!
            existing.afterIndex = staged.tree
        }

        let conflict = existing ? undefined : files.conflict ?? staged.conflict
        let nextRef = ref ? stackByBranch.get(ref)?.temporaryRef ?? ref : null
        working.push({
            path: holder.path,
            beforeHead: head,
            head: newHead,
            ref: nextRef,
            tree: files.tree,
            index: staged.conflict ? await tree(repo, newHead) : staged.tree,
            beforeTree: current,
            beforeIndex: index,
            beforeRef: holder.branchRef ?? null,
            conflict,
            stashBase,
            stashTree,
            stashIndex,
            conflictBaseline: target ? current : await tree(repo, newHead),
            conflictIndex: target ? index : await tree(repo, newHead),
        })
        if (edit)
            sessions.push({ ref: edit.ref, before: edit.value, session: HistoricalEditSessionSchema.parse({ ...edit.edit, commit: newHead }) })
    }

    if (remoteRefs != await gitText(repo, ["for-each-ref", "--format=%(refname) %(objectname)", "refs/remotes", "refs/laneway/conflict-candidates"]))
        throw new Error("Remote refs changed while preparing the transfer. Review it again.")

    let local: LocalPreview = {
        token,
        affected,
        composition: preview,
        uniqueCommits: false,
        unborn: false,
        suggestedBranch: "",
        staged: false,
        files: [],
        stashes: [],
        worktrees: [],
    }

    let plan = { before, commits, refs, working, state, candidates, sessions, preview }
    plans.set(local, plan)
    await writePlan(repo, local, plan)
    return { before, preview: local }

    async function publishedBranchTip(ref: string) {
        if (locals) {
            let local = locals.get(ref)
            if (!local)
                throw new Error("The branch moved. Refresh its commits and try again.")
            let destination = publishDestination(ref, local, graph.selectedRemote)
            return destination ? repo.resolveRef(destination.tracking) : null
        }

        // Git resolves @{upstream} for branch names only, not for full ref names.
        let branchName = ref.slice(11)
        let result = await repo.run(repo.descriptor.mainWorktree, ["rev-parse", "--symbolic-full-name", `${branchName}@{upstream}`])
        let upstream = result.stdout.toString().trim()
        return upstream ? await repo.resolveRef(upstream) ?? tips.get(ref)! : ref == primaryLocal ? publishedTip : null
    }

    function baseTips(branch: string) {
        let node = graph.branches.find(b => b.localRefs.includes(refName(branch)))
        return !node ? [] : node.base.status == "known" ? [node.base.tip] : node.base.candidates.map(candidate => candidate.tip)
    }

    async function planCommitAction({ action, objectId, branch, tip: expectedTip, files }: CommitActionRequest) {
        let head = tip(branch)
        if (expectedTip && head != expectedTip)
            throw new Error("The branch moved. Refresh its commits and try again.")
        if (!parentMap.has(objectId) || !await ancestor(repo, objectId, head))
            throw new Error("The commit is not in the selected branch.")
        if (oldSubjects.has(objectId))
            throw new Error("Resolve this commit's conflicts first.")
        if (files && action == "squash")
            throw new Error("Only whole commits merge with their previous commit.")

        if (action == "revert")
            await revertCommit(branch, head, objectId, files)
        else {
            await editable(objectId)
            if (files) {
                // Dropping files is moving them out of the commit to nowhere: it keeps its other changes, and what
                // was built on it replays without them. A commit left with nothing is reported as removed.
                let chosen = await chosenFiles(objectId, files)
                mutations.set(objectId, await merge(chosen.selected, objectId, chosen.base, "source remainder"))
            } else {
                let [previous] = await parents(repo, objectId)
                replacements.set(objectId, action == "drop" ? previous : await squashCommit(branch, previous, objectId))
            }
        }
    }

    /** A commit's parent, and the parent with only the chosen files' changes from the commit. */
    function chosenFiles(objectId: string, files: NonNullable<CommitActionRequest["files"]>) {
        return selectionTrees(repo, { source: { kind: "commit", objectId }, files, view: "combined" })
    }

    async function revertCommit(branch: string, head: string, objectId: string, files?: CommitActionRequest["files"]) {
        let commitParents = await parents(repo, objectId)
        if (commitParents.length > 1)
            throw new Error("Reverting merge commits is unavailable.")

        let parent = commitParents[0] ?? await gitText(repo, ["mktree"], "")
        // Reverting chosen files takes back only their changes: from the parent with just those changes, to the parent.
        let chosen = files && await chosenFiles(objectId, files)
        let result = await merge(chosen?.selected ?? objectId, head, chosen?.base ?? parent, "revert", objectId)
        if (result.tree == await tree(repo, head) && !result.conflict)
            preview.noop = true
        else {
            let subject = (await repo.commitDetails([objectId]))[objectId]?.subject ?? "Untitled commit"
            let message = files
                ? revertFilesMessage(subject, objectId, files.map(file => file.path))
                : `Revert "${subject}"\n\nThis reverts commit ${objectId}.\n`
            let oid = await draft(head, result.tree, undefined, message)
            commits.push({ oid, parent: head, message, ...result })
            stepByCommit.set(oid, { id: result.conflict?.id ?? id(oid), source: oid, current: oid, conflict: result.conflict })
            newTips.set(refName(branch), oid)
        }
    }

    async function squashCommit(branch: string, previous: string, objectId: string) {
        let ancestors = await parents(repo, previous)
        if (ancestors.length > 1 || oldSubjects.has(previous))
            throw new Error("Choose a previous commit without merges or unresolved conflicts.")
        for (let base of baseTips(branch)) {
            if (await ancestor(repo, previous, base))
                throw new Error("The previous commit belongs to a Base Branch. Choose two commits on the same branch.")
        }

        let parent = ancestors[0]
        let value = await tree(repo, objectId)
        let message = await combinedMessage(repo, previous, objectId)
        let oid = await draft(parent, value, previous, message)
        commits.push({ oid, parent, tree: value, source: previous, message })
        return oid
    }

    async function skippedAt(destination: string, result: TreeChange) {
        if (compose?.mode != "copy" || !selection)
            return
        let counts = async (a: string, b: string) =>
            new Map(
                (await gitText(repo, ["diff", "--numstat", "--no-renames", "--no-ext-diff", "--no-textconv", "-z", a, b])).split("\0").filter(Boolean).map(
                    record => {
                        let [added, removed, ...path] = record.split("\t")
                        return [path.join("\t"), [Number(added), Number(removed)]] as const
                    },
                ),
            )
        let requested = await counts(selection.base, selection.selected), applied = await counts(destination, result.tree)
        for (let path of selection.paths) {
            if (!requested.has(path) || result.conflict?.files.some(f => f.path == path))
                continue
            let change = applied.get(path), original = requested.get(path)!
            if (!change)
                preview.skipped.push(path)
            else if (change.some((count, i) => count < original[i]))
                preview.skipped.push(`${path} (partly already present)`)
        }
    }

    async function rewrite(old: string, includeInsert: boolean): Promise<string> {
        if (!affectedCommits.has(old))
            return old
        if (replacements.has(old))
            return replacements.get(old)!
        let key = `${old}:${includeInsert}`
        if (mapped.has(key))
            return mapped.get(key)!
        if (visiting.has(key))
            throw new Error("The transfer would create a history cycle.")
        visiting.add(key)

        let ps = await parents(repo, old)
        let parent = overrides.get(old) ?? (ps[0] ? await rewrite(ps[0], includeInsert) : undefined)
        if (ps.slice(1).some(p => affectedCommits.has(p) && (includeInsert || !inserted.size)))
            throw new Error("Composition cannot restack merge commits. Copy to a linear destination instead.")
        if (includeInsert && parent && inserted.has(ps[0]) && compose && compose.target.kind != "working") {
            let added = commits.find(c => c.oid == inserted.get(ps[0]))!
            parent = await insert(added, parent)
        }

        let current = old
        let changed = mutations.get(old)
        if (changed || overrides.has(old) || parent != ps[0]) {
            await editable(old)
            if (!parent)
                throw new Error("A rewritten commit requires a parent.")
            if (deleted.has(old)) {
                // A whole commit leaving its position was moved on purpose; only commits emptied by replay are reported.
                current = parent
            } else {
                let sourceTree = changed?.tree ?? await tree(repo, old)
                let result = await sameTree(parent, ps[0])
                    ? { tree: sourceTree, conflict: changed?.conflict }
                    : await merge(ps[0], parent, sourceTree, "commit", old)
                if (parent != ps[0] && compose?.target.kind == "commit" && compose.target.objectId == old) {
                    let replayed = await merge(ps[0], parent, old, "commit", old)
                    result = await merge(selection!.base, replayed.tree, selection!.selected, "transferred changes")
                }
                let existing = oldSubjects.get(old)
                await protect(existing, await tree(repo, old), result.tree)
                if (result.tree == await tree(repo, parent) && !existing && !result.conflict && old != reworded) {
                    current = parent
                    preview.removed.push(old)
                } else {
                    let retained = await preserveConflict(existing, await tree(repo, old), {
                        tree: result.tree,
                        conflict: result.conflict ?? changed?.conflict,
                    })
                    let conflict = retained.conflict
                    result.tree = retained.tree
                    let message = messages.get(old)
                    current = await draft(parent, result.tree, old, message)
                    commits.push({ oid: current, parent, tree: result.tree, source: old, message, conflict })
                    if (changed || existing)
                        lazySources.set(current, () => draft(ps[0], sourceTree, old, message))
                    stepByCommit.set(current, { id: conflict?.id ?? id(old), source: old, current, conflict })
                }
            }
        } else {
            let existing = oldSubjects.get(old)
            if (existing)
                stepByCommit.set(old, originalState.stacks.flatMap(s => s.steps).find(s => s.current == old)!)
        }

        mapped.set(key, current)
        visiting.delete(key)
        return current
    }

    async function editable(commit: string) {
        if ((await parents(repo, commit)).length != 1)
            throw new Error("Direct editing of root or merge commits is unavailable.")
        if (!parentMap.has(commit))
            throw new Error("Only commits in a local branch can be rewritten.")
    }

    async function preserveConflict(existing: ConflictSubject | undefined, oldTree: string, result: TreeChange) {
        if (!existing)
            return result
        await protect(existing, oldTree, result.tree)
        let incoming = result.conflict
        let files = new Map(existing.files.map(f => [f.path, { ...f }]))
        let replacements: Parameters<typeof replaceTreeFiles>[2] = {}
        if (incoming) {
            let entries = await treeEntries(repo, result.tree)
            for (let file of incoming.files) {
                files.set(file.path, { ...file })
                let entry = entries.get(file.path)
                if (file.text && entry) {
                    let content = (await blob(repo, entry))!.toString()
                    content = content.replaceAll(
                        `${"<".repeat(incoming.markerSize)} ${incoming.leftLabel}`,
                        `${"<".repeat(existing.markerSize)} ${existing.leftLabel}`,
                    )
                        .replaceAll(`${">".repeat(incoming.markerSize)} ${incoming.rightLabel}`, `${">".repeat(existing.markerSize)} ${existing.rightLabel}`)
                        .replaceAll("=".repeat(incoming.markerSize) + "\n", "=".repeat(existing.markerSize) + "\n")
                    replacements[file.path] = { ...entry, object: await gitText(repo, ["hash-object", "-w", "--stdin"], content) }
                }
            }
            result.tree = await replaceTreeFiles(repo, result.tree, replacements)
        }

        let entries = await treeEntries(repo, result.tree)
        for (let file of files.values())
            file.provisional = entries.get(file.path) ?? null

        let conflict = { ...existing, tree: result.tree, files: [...files.values()], input: incoming ? id(existing.input, incoming.input) : existing.input }
        await carryCandidate(existing, oldTree, result.tree, conflict)
        return { tree: result.tree, conflict }
    }

    async function protect(subject: ConflictSubject | undefined, oldTree: string, newTree: string) {
        if (!subject || oldTree == newTree)
            return
        let old = await treeEntries(repo, oldTree), next = await treeEntries(repo, newTree)
        for (let file of subject.files) {
            if (!file.text) {
                let paths = [...new Set([...old.keys(), ...next.keys()])].filter(p =>
                    p == file.path || p.startsWith(file.path + "/") || file.path.startsWith(p + "/")
                )
                if (paths.some(p => JSON.stringify(old.get(p)) != JSON.stringify(next.get(p))))
                    throw new Error(`Resolve the structural or binary conflict in ${file.path} before transferring it.`)
                continue
            }
            let a = (await blob(repo, old.get(file.path) ?? null))?.toString() ?? ""
            let b = (await blob(repo, next.get(file.path) ?? null))?.toString() ?? ""
            let regions = (text: string) => conflictHunks(text, subject).map(h => text.slice(h.start, h.end))
            if (JSON.stringify(regions(a)) != JSON.stringify(regions(b)) || old.get(file.path)?.mode != next.get(file.path)?.mode)
                throw new Error(`The transfer overlaps existing conflicted lines in ${file.path}. Resolve those lines first.`)
        }
    }

    async function insert(added: CommitPlan, parent: string) {
        let cached = insertedResults.get(added.oid)
        if (cached)
            return cached
        let result = parent == added.parent
            ? { tree: added.tree, conflict: added.conflict }
            : await merge(selection!.base, parent, selection!.selected, "inserted commit")
        if (result.tree == await tree(repo, parent) && !result.conflict) {
            insertedResults.set(added.oid, parent)
            return parent
        }
        let current = await draft(parent, result.tree, added.source, added.message)
        commits.push({ ...added, oid: current, parent, tree: result.tree, conflict: result.conflict })
        stepByCommit.set(current, { id: result.conflict?.id ?? id(added.oid), source: current, current, conflict: result.conflict })
        insertedResults.set(added.oid, current)
        return current
    }

    async function carryCandidate(subject: ConflictSubject, old: string, next: string, updated = subject) {
        let ref = `refs/laneway/conflict-candidates/${subject.id}/${subject.input}`, before = await repo.resolveRef(ref)
        if (!before || old == next)
            return

        let candidate: ResolutionCandidate = JSON.parse((await repo.command(repo.descriptor.mainWorktree, ["show", `${before}:state.json`])).toString())
        let oldCandidate = await replaceTreeFiles(repo, old, candidate.files)
        let carried = await replayTree(repo, old, next, oldCandidate, id(subject.id, next))
        if (carried.conflict)
            throw new Error("This transfer overlaps saved conflict resolution progress.")
        let files = await treeEntries(repo, carried.tree)
        for (let path of Object.keys(candidate.files))
            candidate.files[path] = files.get(path) ?? null
        let nextRef = `refs/laneway/conflict-candidates/${updated.id}/${updated.input}`
        candidate.input = updated.input
        candidates.push({ ref: nextRef, before: nextRef == ref ? before : await repo.resolveRef(nextRef) ?? "", candidate })
    }

    function inheritsTarget(ref: string) {
        if (!compose || compose.target.kind == "working")
            return false
        let target = refName(compose.target.branch)
        if (ref == target)
            return true

        let node = graph.branches.find(b => b.localRefs.includes(ref))
        let seen = new Set<string>()
        while (node?.base.status == "known" && !seen.has(node.id)) {
            seen.add(node.id)
            let parentId = node.base.branchId
            node = graph.branches.find(b => b.id == parentId)
            if (node && (node.primary ? target == primaryLocal : node.preferredRef == target))
                return true
        }
        return false
    }

    async function branchStack(ref: string): Promise<UnresolvedStack | undefined> {
        if (stackByBranch.has(ref))
            return stackByBranch.get(ref)
        if (resolvedBranches.has(ref))
            return undefined
        let tip = newTips.get(ref)!
        let path: string[] = []
        let cursor = tip, upstream: string | undefined
        for (;;) {
            upstream = cursor == tip ? undefined : changedBranches.find(other => other != ref && newTips.get(other) == cursor)
            // Unchanged replay steps can sit between the new tip and a conflict that still needs resolving.
            if (upstream || retainedStacks.has(cursor) || !commitLookup.get(cursor)?.parent && !stepByCommit.has(cursor))
                break
            path.unshift(cursor)
            cursor = commitLookup.get(cursor)?.parent ?? (await parents(repo, cursor))[0]
        }

        let parentStack = upstream ? await branchStack(upstream) : retainedStacks.get(cursor)
        let steps = path.map(current => stepByCommit.get(current) ?? { id: id(current), source: current, current })
        let unresolved = steps.some(s => s.conflict) || parentStack
        if (!unresolved) {
            refs.push({ ref, before: before.refs[ref], after: tip })
            resolvedBranches.add(ref)
            return undefined
        }
        for (let step of steps) {
            let pending = lazySources.get(step.current)
            if (pending) {
                step.source = await pending()
                lazySources.delete(step.current)
            }
        }
        let stackId = id(ref, tip),
            stack: UnresolvedStack = {
                id: stackId,
                temporaryRef: `${temporaryBranchPrefix}${ref.slice(11)}/${stackId.slice(0, 12)}`,
                base: cursor,
                branches: [{ ref, before: before.refs[ref], current: tip, step: steps.at(-1)?.id ?? "base" }],
                steps,
                ...(parentStack ? { dependency: { stackId: parentStack.id, branch: upstream ?? parentStack.branches.at(-1)!.ref } } : {}),
            }
        stackByBranch.set(ref, stack)
        state.stacks.push(stack)
        refs.push({ ref: stack.temporaryRef, before: before.refs[stack.temporaryRef] ?? null, after: tip })
        return stack
    }

    function tip(name: string) {
        let ref = refName(name), value = tips.get(ref)
        if (!value)
            throw new Error("The selected local branch no longer exists.")
        return value
    }
}

export async function mutateComposition(
    repo: RepositoryGit,
    request: RewriteRequest,
    preview: LocalPreview,
    changes: ChangeRecorder,
    cancelled = () => false,
): Promise<LocalResult> {
    if (isFileExtraction(preview))
        return extractFiles(repo, preview, changes, cancelled)

    let plan = plans.get(preview)
    if (!plan)
        throw new Error("Prepare the transfer before executing it.")
    if (plan.preview.conflicts.length && !("allowConflicts" in request && request.allowConflicts))
        throw new Error("The transfer would conflict. Choose resolve now or resolve later before continuing.")
    let files = request.action == "drop" || request.action == "revert" ? request.files : undefined
    if (plan.preview.noop) {
        return {
            type: "result",
            command: "local",
            status: "performed",
            message: request.action == "reword"
                ? "The commit message is unchanged."
                : request.action == "revert"
                ? files ? "Those changes are already absent." : "The commit's changes are already absent."
                : request.action == "compose" && request.source.kind == "branch" && request.target.kind == "branch"
                ? `${displayName(request.source.branch)} is already on top of ${displayName(request.target.branch)}.`
                : "Already present",
        }
    }
    if (cancelled())
        throw new Error("Transfer cancelled before changing files or refs.")

    let drafts = new Map(plan.commits.map(c => [c.oid, c])), final = new Map<string, string>()
    let context = plan.commits.length ? await prepareCommitContext(repo) : undefined
    for (let update of plan.refs) {
        if (update.after)
            update.after = await finalize(update.after)
    }

    for (let stack of plan.state.stacks) {
        stack.base = final.get(stack.base) ?? stack.base
        for (let step of stack.steps) {
            if (step.source == step.current)
                step.source = final.get(step.source) ?? step.source
            step.current = final.get(step.current) ?? step.current
        }
        for (let branch of stack.branches)
            branch.current = final.get(branch.current) ?? branch.current
    }

    for (let working of plan.working)
        working.head = final.get(working.head) ?? working.head
    for (let working of plan.state.working)
        working.head = final.get(working.head) ?? working.head
    if (cancelled())
        throw new Error("Transfer cancelled during commit preparation. No transfer was applied.")
    // All trees and conflict inputs are prepared before this single ref transaction.
    let updates = [...plan.refs]
    for (let candidate of plan.candidates) {
        let objects = new Map(Object.values(candidate.candidate.files).filter(e => e && e.mode != "160000").map(e => [e!.object, "blob"]))
        updates.push({ ref: candidate.ref, before: candidate.before, after: await retainedDocument(repo, candidate.candidate, objects) })
    }

    for (let working of plan.working) {
        if (working.conflict) {
            let base = await draftCommit(repo, working.head, await readTree(repo, working.stashBase), undefined, "Composition stash base")
            let index = await draftCommit(repo, base, await readTree(repo, working.stashIndex), undefined, "Composition index")
            let stash = await gitText(repo, ["commit-tree", working.stashTree, "-p", base, "-p", index], "Transferred Working Changes\n")
            await repo.command(working.path, ["stash", "store", "-m", "Composition conflict", stash])
            changes.set("refs/stash", stash)
            plan.state.working.push({
                id: working.conflict.id,
                path: working.path,
                branch: working.ref,
                head: working.head,
                stash,
                conflict: working.conflict,
                beforeTree: working.conflictBaseline,
                beforeIndex: working.conflictIndex,
                afterIndex: working.index,
            })
        }
    }
    // A session follows its edited commit and pins the branch tip this operation leaves, or the Unresolved Stack pausing it.
    for (let { ref, before, session } of plan.sessions) {
        let tip = plan.refs.find(update => update.ref == session.branch)?.after ?? plan.before.refs[session.branch]!
        let unresolved = plan.state.stacks.find(stack => stack.branches.some(branch => branch.ref == session.branch))?.temporaryRef
        let next = { ...session, commit: final.get(session.commit) ?? session.commit, tip, unresolved }
        updates.push({ ref, before, after: await storeHistoricalEdit(repo, next) })
    }
    let stateBefore = plan.before.refs[conflictStateRef] ?? null
    if (JSON.stringify(plan.state) != JSON.stringify(await readConflictState(repo)))
        updates.push({ ref: conflictStateRef, before: stateBefore, after: await storeConflictState(repo, plan.state, stateBefore, false) })
    let unique = new Map(updates.map(u => [u.ref, u]))

    await repo.updateRefs([...unique.values()])
    for (let update of unique.values())
        changes.set(update.ref, update.after)

    for (let working of plan.working) {
        // A rewrite that leaves a worktree's files and index as they are, like a reword, needs no checkout.
        if (working.tree != working.beforeTree || working.index != working.beforeIndex) {
            // Track the captured non-ignored untracked files in the temporary index
            // before checkout, so a moved addition is actually removed at its source.
            await repo.command(working.path, ["read-tree", working.beforeTree])
            await repo.command(working.path, ["read-tree", "--reset", "-u", working.tree])
            await repo.command(working.path, ["read-tree", working.index])
            changes.tree(working.path, { index: working.beforeIndex, files: working.beforeTree }, { index: working.index, files: working.tree })
        }
        if (working.ref && working.ref != working.beforeRef)
            await repo.command(working.path, ["symbolic-ref", "HEAD", working.ref])
        else if (!working.ref) {
            let head = (await repo.command(working.path, ["rev-parse", "HEAD"])).toString().trim()
            if (head != working.head)
                await repo.command(working.path, ["update-ref", "--no-deref", "HEAD", working.head, head])
        }
    }
    let result: LocalResult = {
        type: "result",
        command: "local",
        status: "performed",
        message: {
            compose: plan.preview.conflicts.length ? "Transfer completed with unresolved conflicts." : "Changes transferred.",
            reword: "Commit reworded.",
            drop: files ? `Dropped ${filesLabel(files)} from the commit.` : "Commit dropped.",
            revert: files ? `Reverted the changes to ${filesLabel(files)}.` : "Commit reverted.",
            squash: "Merged with previous commit.",
        }[request.action],
    }
    if (plan.preview.conflicts.length && request.action != "compose")
        result.message += " Unresolved conflicts remain."
    // Composed commits run no commit hooks, so pre-commit checks the result in each worktree whose checked-out
    // content changed, where the tools it uses are installed. The commits already exist, so it can only report a
    // failure; the files it edits belong to this operation, and Undo reverses them with it.
    let failed: Array<{ path: string; output: string }> = []
    if (!plan.preview.conflicts.length) {
        for (let working of plan.working) {
            if (await readTree(repo, working.beforeHead) == await readTree(repo, working.head) || !await hasPreCommit(repo, working.path))
                continue
            let hook = await changes.worktree(working.path, () => repo.run(working.path, ["hook", "run", "--ignore-missing", "pre-commit"]))
            if (hook.exitCode)
                failed.push({ path: working.path, output: `${hook.stdout}${hook.stderr}`.trim() })
        }
    }
    if (failed.length) {
        let message = `The pre-commit hook failed afterwards in ${failed.map(f => f.path).join(", ")}. Undo reverses this operation.`
        result.message += ` ${message}`
        result.hookFailure = { message, output: failed.map(f => f.output).join("\n\n") }
    }
    return result

    async function finalize(value: string): Promise<string> {
        if (final.has(value))
            return final.get(value)!
        let commit = drafts.get(value)
        if (!commit)
            return value
        let parent = commit.parent && await finalize(commit.parent)
        let created = await compositionCommit(context!, { ...commit, parent }, cancelled)
        final.set(value, created)
        return created
    }
}

// A source commit supplies the author and, unless a message is given, the message.
async function draftCommit(repo: RepositoryGit, parent: string | undefined, value: string, source?: string, message?: string) {
    let env: Record<string, string> = { ...stableIdentity }
    if (source) {
        let author = await commitAuthor(repo, source)
        Object.assign(env, author.env)
        message ||= author.message
    }
    return gitText(repo, ["commit-tree", value, ...parent ? ["-p", parent] : []], message || "Composed changes", env)
}

function id(...values: string[]) {
    return createHash("sha256").update(values.join("\0")).digest("hex")
}

function refName(name: string) {
    return name.startsWith("refs/heads/") ? name : `refs/heads/${name}`
}

function displayName(ref: string) {
    return ref.replace(/^refs\/(heads|remotes)\//, "")
}

function readTree(repo: RepositoryGit, value: string) {
    return gitText(repo, ["rev-parse", `${value}^{tree}`])
}

async function readParents(repo: RepositoryGit, value: string) {
    return (await gitText(repo, ["show", "-s", "--format=%P", value])).split(" ").filter(Boolean)
}

async function ancestor(repo: RepositoryGit, a: string, b: string) {
    return !(await repo.run(repo.descriptor.mainWorktree, ["merge-base", "--is-ancestor", a, b])).exitCode
}

/** The commit form's title and message, cleaned the way Git cleans a new commit's message. */
async function rewordMessage(repo: RepositoryGit, request: RewordRequest) {
    let raw = `${request.title}\n\n${request.message}\n`
    let cleanup = (await repo.run(repo.descriptor.mainWorktree, ["config", "--get", "commit.cleanup"])).stdout.toString().trim() || "whitespace"
    if (cleanup == "verbatim")
        return raw
    return (await repo.command(repo.descriptor.mainWorktree, ["stripspace", ...(cleanup == "strip" ? ["--strip-comments"] : [])], raw)).toString()
}

/** A file's path, or how many files there are. */
function filesLabel(files: Array<{ path: string }>) {
    return files.length == 1 ? files[0]!.path : `${files.length} files`
}

/** Git's revert message, naming the files whose changes alone are reverted. */
function revertFilesMessage(subject: string, objectId: string, paths: string[]) {
    let [only] = paths
    return paths.length == 1
        ? `Revert "${subject}" in ${only}\n\nThis reverts the changes to ${only} in commit ${objectId}.\n`
        : `Revert "${subject}" in ${paths.length} files\n\nThis reverts the changes to these files in commit ${objectId}:\n\n${paths.join("\n")}\n`
}

/** Two commits squashed into one read as Git's own squash message: the retained commit's message, then the incoming one. */
async function combinedMessage(repo: RepositoryGit, retained: string, incoming: string) {
    return `${(await commitMessage(repo, retained)).trimEnd()}\n\n${(await commitMessage(repo, incoming)).trimEnd()}\n`
}

async function commitMessage(repo: RepositoryGit, commit: string) {
    let raw = await rawCommit(repo, commit)
    return raw.slice(raw.indexOf("\n\n") + 2)
}
