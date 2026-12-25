import type { BranchGraph, BranchGraphBranchNode, BranchHistoryCommit, ChangedFile, ComparisonRef, FileListView, ProviderUser } from "@laneway/shared"
import clsx from "clsx"
import { useCallback, useEffect, useState, useSyncExternalStore } from "react"
import { Button as AriaButton } from "react-aria-components"
import { movableBase, moveIntoBaseLabel } from "../branch-graph/local-branches"
import { RemovedCommits } from "../changes/removed-commits"
import { commitActionLabels, TransferGrip, TransferReview, TransferSeam, useTransferScope, useTransferTarget } from "../changes/transfer"
import { FileList, FileListViewMenu } from "../inspection/file-list"
import { branchStack, type ColumnInspection, type Inspection } from "../inspection/inspection"
import { useSnapshot } from "../state/use-snapshot"
import { plural } from "../sync/branch-rebase"
import { ConflictResolution } from "../sync/conflict-resolution"
import type { Conflicts } from "../sync/conflicts"
import { offersPublish, type Publish, publishRef } from "../sync/publish"
import { PublishButton } from "../sync/publish-control"
import { PullButton } from "../sync/pull-control"
import { incoming, type PullLatest } from "../sync/pull-latest"
import { Avatar } from "../ui/avatar"
import { CommitAge } from "../ui/commit-age"
import { CommitCopyItems, commitMessage, parentLabel } from "../ui/commit-menu"
import { Hint, IconButton, MoreMenu } from "../ui/controls"
import { useRowMenu } from "../ui/dense-row"
import { EditableName } from "../ui/editable-name"
import { FailureText } from "../ui/failure-text"
import { copyText } from "../ui/file-paths"
import { BranchIcon, DiffIcon, MoreIcon, TagIcon, WarningIcon } from "../ui/icons"
import { Button } from "../ui/kit/Button"
import { ChevronRight } from "../ui/kit/icons"
import { MenuItem, Separator } from "../ui/kit/Menu"
import { Select, SelectItem } from "../ui/kit/Select"
import { TextArea, TextField } from "../ui/kit/TextField"
import type { ColumnView } from "../workspace/branch-workspace"
import { comparisonCommit } from "../workspace/comparison-columns"
import { shortBranchRef } from "../workspace/worktree-columns"
import { authoredBy, authorInitials } from "./commit-authors"
import type { Reword } from "./reword"

/** Who the repository's provider says commits' authors are there. */
export interface CommitAuthorUsers {
    subscribe(listener: () => void): () => void
    /** The provider's user for an author's email, once it is known. */
    user(email: string): ProviderUser | undefined
    /** Finds out who wrote a commit, where the provider can say. */
    ask(repositoryId: string, remote: string | undefined, commit: BranchHistoryCommit): void
}

export interface CommitTrailProps {
    column: Extract<ColumnView, { kind: "branch" }>
    graph: BranchGraph
    /** Whose picture a commit's author badge shows. */
    users: CommitAuthorUsers
    inspected?: ColumnInspection
    inspection: Inspection
    /** The column's worktree, which copied paths start from. */
    root?: string
    view: FileListView
    onViewChange(view: FileListView): void
    /** Renames the column's branch in place; a failure keeps the editor open with its message. */
    renameBranch(name: string): Promise<void>
    createBranchAt(commit: BranchHistoryCommit): void
    /** Opens the dialog creating a tag at a commit, here and on the remote. */
    createTagAt(commit: BranchHistoryCommit): void
    /** Moves a branch's Base Branch up to its tip, so the base holds its commits. */
    moveIntoBase(branch: BranchGraphBranchNode): void
    /** Restacks a branch, and the branches built on it, onto its Base's tip. */
    restack(branch: BranchGraphBranchNode): void
    deleteBranch(branch: BranchGraphBranchNode): void
    reword(branch: BranchGraphBranchNode, commit: BranchHistoryCommit, close: () => void): Reword
    /** Starts a Historical Edit from a commit; only a worktree-backed column outside one can. */
    editFrom?(commit: BranchHistoryCommit): void
    checkOutDetached?(commit: BranchHistoryCommit): void
    /** Moves the branch the column's worktree has checked out back to a commit, keeping the later commits' changes as Working Changes. */
    softReset?(commit: BranchHistoryCommit): void
    compareWith(to: ComparisonRef): void
    /** Opens the Branch Comparison Column from `from` to `to` beside this column. */
    compare(from: ComparisonRef, to: ComparisonRef): void
    /** Resolves the conflicts that rewrites deferred in the column's commits. */
    conflicts: Conflicts
    /** Publishes a branch's Active Stack from its header. */
    publish: Publish
    /** Pulls the column's Active Stack from its own branch's header. */
    pull: PullLatest
    /** Another operation is running, which can move the stacks. */
    busy: boolean
    repositoryId: string
}

/**
 * A branch column's Commit Trail: its branch's commits, then each base it was built on, which unfold
 * below it. A commit unfolds to its message and files.
 */
export function CommitTrail(props: CommitTrailProps) {
    let { column, graph, inspected } = props
    let [rewording, setRewording] = useState<string>()
    let stack = branchStack(graph, column.branch, inspected?.bases ?? {})
    let tags = commitTags(graph)
    return (
        <div className="commit-trail">
            {stack.map((branch, index) => (
                <StackBranch
                    key={branch.id}
                    {...props}
                    branch={branch}
                    own={index == 0}
                    above={stack[index - 1]}
                    below={stack[index + 1]}
                    rewording={rewording}
                    onReword={setRewording}
                    tags={tags}
                />
            ))}
        </div>
    )
}

/** The names of the tags at each commit, by object ID: those on Branch Nodes' tips and the graph's Tag Nodes. */
function commitTags(graph: BranchGraph) {
    let tags = new Map<string, string[]>()
    let add = (objectId: string, names: string[]) => tags.set(objectId, [...new Set([...tags.get(objectId) ?? [], ...names])])
    for (let branch of graph.branches) {
        if (branch.tags.length > 0)
            add(branch.tip, branch.tags)
    }
    for (let tag of graph.tags)
        add(tag.objectId, [tag.name])
    return tags
}

interface StackBranchProps extends CommitTrailProps {
    branch: BranchGraphBranchNode
    /** The column's own branch, whose commits always show; the bases below fold. */
    own: boolean
    /** The branches either side of this one in the stack: the one built on it, and its base. */
    above?: BranchGraphBranchNode
    below?: BranchGraphBranchNode
    /** The commit whose message is being edited, by object ID. */
    rewording?: string
    onReword(objectId?: string): void
    /** The names of the tags at each commit, by object ID. */
    tags: ReadonlyMap<string, string[]>
}

function StackBranch(props: StackBranchProps) {
    let { branch, own, above, below, column, inspected, inspection } = props
    let history = inspected?.history[branch.id]
    let open = own || history?.open == true
    let publishing = publishRef(props.graph, branch)
    let unresolved = branch.unresolved && (
        <WarningIcon className="branch-conflict" role="img" aria-label={`${branch.name} has unresolved conflicts`} aria-hidden={false} />
    )
    // A local branch takes whole commits and other branches; any but the primary branch can move onto another.
    let scope = useTransferScope()
    let branchTarget = { kind: "branch" as const, branch: branch.preferredRef, tip: branch.tip }
    let { target: headingRef, props: targetProps } = useTransferTarget<HTMLHeadingElement>(
        scope?.composition,
        scope && !branch.remoteOnly ? { kind: "compose", repositoryId: scope.repositoryId, target: branchTarget } : undefined,
    )
    let base = movableBase(branch)
    // The count names what moves only once the trail has read all of the branch's own commits.
    let page = history?.page
    let moving = base && page && page.nextOffset == undefined && page.tip == branch.tip && page.baseTips.includes(base.tip) ? page.commits.length : undefined
    let menu = {
        label: `Actions for branch ${branch.name}`,
        items: () => (
            <>
                <MenuItem onAction={() => props.compareWith({ kind: "branch", ref: branch.preferredRef })}>Compare with…</MenuItem>
                {base && <MenuItem onAction={() => props.moveIntoBase(branch)}>{moveIntoBaseLabel(base, moving)}</MenuItem>}
                {branch.localRefs.length > 0 && <MenuItem onAction={() => props.deleteBranch(branch)}>Delete branch</MenuItem>}
                <Separator />
                <MenuItem onAction={() => void copyText(branch.name)}>Copy branch name</MenuItem>
            </>
        ),
    }
    let { row: menuRef, openMenu } = useRowMenu<HTMLHeadingElement>(menu)
    // The local branch built on this one that it has moved on from, which Restack moves up onto it. An Unresolved
    // Stack is already part-way through a rewrite.
    let lagging = above?.behindBase && above.localRefs.length > 0 && !above.unresolved && above.base.status == "known" && above.base.branchId == branch.id
        ? above
        : undefined
    return (
        <section className={clsx("stack-branch", branch.published && "remote")} aria-label={`Branch ${branch.name}`}>
            {/* The seam at this branch's tip belongs to the branch built on it. */}
            {scope && above && !above.remoteOnly && (
                <TransferSeam
                    composition={scope.composition}
                    repositoryId={scope.repositoryId}
                    target={{ kind: "seam", branch: above.preferredRef, parentId: branch.tip }}
                />
            )}
            <h3
                ref={element => {
                    headingRef.current = element
                    menuRef.current = element
                }}
                {...targetProps}
                className="stack-heading"
                onContextMenu={openMenu}
            >
                {scope && !branch.remoteOnly && !branch.primary && (
                    <TransferGrip
                        composition={scope.composition}
                        selection={{ repositoryId: scope.repositoryId, selectedRemote: scope.selectedRemote, source: branchTarget, label: branch.name }}
                    />
                )}
                {own
                    ? (
                        <span className="stack-title">
                            <BranchIcon className="stack-icon" />
                            {branch.localRefs.length > 0
                                ? <EditableName name={branch.name} label={`branch ${branch.name}`} onCommit={props.renameBranch} />
                                : <span className="stack-name">{branch.name}</span>}
                            {unresolved}
                        </span>
                    )
                    : (
                        <AriaButton className="stack-toggle" aria-expanded={open} data-drags-row onPress={() => inspection.toggleHistory(column.id, branch.id)}>
                            <ChevronRight className="toggle-chevron" />
                            <BranchIcon className="stack-icon" />
                            <span className="stack-name">{branch.name}</span>
                            {unresolved}
                        </AriaButton>
                    )}
                {lagging && (
                    <span className="stack-ahead">
                        <Hint text={`${branch.name} has ${plural(lagging.baseAhead, "commit")} ${lagging.name} isn't built on.`}>
                            <span className="stack-ahead-count">{lagging.baseAhead} ahead</span>
                        </Hint>
                        <Button
                            variant="quiet"
                            aria-label={`Restack ${lagging.name} onto ${branch.name}`}
                            isDisabled={props.busy}
                            onPress={() => props.restack(lagging)}
                        >
                            Restack
                        </Button>
                    </span>
                )}
                {own && branch.preferredRef.startsWith("refs/heads/") && (
                    <PullButton
                        pull={props.pull}
                        repositoryId={props.repositoryId}
                        branch={branch.preferredRef}
                        name={branch.name}
                        incoming={incoming(props.graph, branch, inspected?.bases ?? {})}
                        remotes={props.graph.availableRemotes.length > 0}
                        busy={props.busy}
                    />
                )}
                {publishing && (
                    <PublishButton
                        publish={props.publish}
                        repositoryId={props.repositoryId}
                        branch={publishing}
                        offered={offersPublish(props.graph, branch, below)}
                        confirms={branch.primary}
                        busy={props.busy}
                    />
                )}
                {/* The branch at the bottom of the stack has no base in the column, so only those above it compare. */}
                {below && (
                    <IconButton
                        label={`Compare ${branch.name} with ${below.name}`}
                        small
                        onPress={() =>
                            props.compare({ kind: "merge-base", ref: below.preferredRef, withRef: branch.preferredRef }, {
                                kind: "branch",
                                ref: branch.preferredRef,
                            })}
                    >
                        <DiffIcon />
                    </IconButton>
                )}
                <span className="row-actions">
                    <MoreMenu label={menu.label}>{menu.items()}</MoreMenu>
                </span>
            </h3>
            {scope && <TransferReview composition={scope.composition} repositoryId={scope.repositoryId} target={branchTarget} />}
            {scope && !branch.remoteOnly && (
                <TransferSeam
                    composition={scope.composition}
                    repositoryId={scope.repositoryId}
                    target={{ kind: "seam", branch: branch.preferredRef, parentId: branch.tip }}
                />
            )}
            {open && (
                <div className="stack-commits">
                    {history?.loading && !history.page && <p className="column-placeholder" role="status">Reading commits…</p>}
                    {history?.error && (
                        <p className="column-placeholder" role="alert">
                            {history.error} <Button variant="quiet" onPress={() => inspection.readHistory(column.id, branch.id)}>Retry</Button>
                        </p>
                    )}
                    {page?.commits.map((commit, index) =>
                        (!inspected?.conflictsOnly || commit.conflictId)
                        && <TrailCommit key={commit.objectId} {...props} commit={commit} previous={page.commits[index + 1]} />
                    )}
                    {history?.page?.nextOffset != undefined && (
                        <Button
                            variant="quiet"
                            isDisabled={history.loading}
                            onPress={() => inspection.readHistory(column.id, branch.id, true)}
                        >
                            Load more
                        </Button>
                    )}
                    {history?.page && history.page.nextOffset == undefined && branch.base.status == "ambiguous" && (
                        <BaseChoice {...props} candidates={branch.base.candidates} />
                    )}
                </div>
            )}
        </section>
    )
}

/** An ambiguous base: the history ends here until one of the candidates is chosen to continue it. */
function BaseChoice({ branch, column, inspected, inspection, candidates }: StackBranchProps & { candidates: { branchId: string; name: string }[] }) {
    return (
        <Select
            className="react-aria-Select trail-choice"
            label="Base branch"
            aria-label={`Base branch for ${branch.name}`}
            placeholder="Choose base…"
            selectedKey={inspected?.bases[branch.id] ?? null}
            onSelectionChange={key => inspection.chooseBase(column.id, branch.id, key == "none" ? undefined : String(key))}
        >
            <SelectItem id="none">None</SelectItem>
            {candidates.map(candidate => <SelectItem key={candidate.branchId} id={candidate.branchId}>{candidate.name}</SelectItem>)}
        </Select>
    )
}

function TrailCommit(props: StackBranchProps & { commit: BranchHistoryCommit; previous?: BranchHistoryCommit }) {
    let { commit, previous, branch, below, column, inspected, inspection, view, onViewChange, rewording, onReword } = props
    let files = inspected?.files[commit.objectId]
    let open = files?.open == true
    // Only a local branch's history can be reworded, and merge commits can't be. Historical Edit also leaves the Primary Branch alone.
    let rewordable = !branch.remoteOnly && commit.parentIds.length == 1
    let editFrom = props.editFrom
    // The reset moves the branch the column's worktree has checked out, also from a commit in one of the bases below it.
    let softReset = props.softReset, resetRef = column.worktree?.branchRef
    let edit = column.worktree?.historicalEdit
    let editing = edit?.commit == commit.objectId
    let tags = props.tags.get(commit.objectId)
    let scope = useTransferScope()
    let canChange = scope && !branch.remoteOnly && !commit.conflictId && commit.parentIds.length <= 1
    let canMerge = previous && previous.objectId == commit.parentIds[0] && previous.parentIds.length <= 1 && !previous.conflictId
    // The developer's own commits stay plain, so other people's stand out.
    let { users, repositoryId } = props
    let { selectedRemote } = props.graph
    let others = !authoredBy(props.graph.authorIdentities, commit.authorEmail)
    let user = useSyncExternalStore(users.subscribe, () => others ? users.user(commit.authorEmail) : undefined)
    useEffect(() => {
        if (others)
            users.ask(repositoryId, selectedRemote, commit)
    }, [users, repositoryId, selectedRemote, commit, others])
    let act = (action: keyof typeof commitActionLabels) =>
        void scope?.composition.actOnCommit(scope.repositoryId, {
            action,
            objectId: commit.objectId,
            branch: branch.preferredRef,
            tip: branch.tip,
            selectedRemote: scope.selectedRemote,
            allowConflicts: false,
        }, commit.subject)
    let menu = {
        label: `Actions for commit ${commit.subject}`,
        items: () => (
            <>
                {props.checkOutDetached && <MenuItem isDisabled={props.busy} onAction={() => props.checkOutDetached?.(commit)}>Check out detached</MenuItem>}
                <MenuItem onAction={() => props.compareWith(comparisonCommit(commit))}>Compare with…</MenuItem>
                {editFrom && rewordable && !branch.primary && <MenuItem onAction={() => editFrom(commit)}>Edit from here</MenuItem>}
                {rewordable && <MenuItem onAction={() => onReword(commit.objectId)}>Reword commit…</MenuItem>}
                {canChange && canMerge && <MenuItem isDisabled={props.busy} onAction={() => act("squash")}>{commitActionLabels.squash}</MenuItem>}
                {canChange && <MenuItem isDisabled={props.busy} onAction={() => act("revert")}>{commitActionLabels.revert}</MenuItem>}
                {canChange && rewordable && <MenuItem isDisabled={props.busy} onAction={() => act("drop")}>{commitActionLabels.drop}</MenuItem>}
                {softReset && resetRef && commit.objectId != column.worktree?.head && (
                    <MenuItem isDisabled={props.busy} onAction={() => softReset(commit)}>{`Soft reset ${shortBranchRef(resetRef)} to here`}</MenuItem>
                )}
                <MenuItem onAction={() => props.createBranchAt(commit)}>Create branch here…</MenuItem>
                <MenuItem onAction={() => props.createTagAt(commit)}>Create tag here…</MenuItem>
                <Separator />
                <CommitCopyItems commit={commit} />
            </>
        ),
    }
    let { row: rowRef, openMenu } = useRowMenu(menu)
    // A file row's menu reverts its changes, or drops them from the commit, as the commit's own does the whole commit;
    // a right-click on one of several chosen files acts on them all. Kept across renders, so the list skips renders
    // that change nothing it shows.
    let columnId = column.id, { objectId, subject } = commit, ref = branch.preferredRef, { tip } = branch
    let fileItems = useCallback((file: ChangedFile) => {
        if (!scope)
            return undefined
        let files = inspection.menuFiles(columnId, objectId, file)
        let several = files.length > 1
        let act = (action: "drop" | "revert") =>
            void scope.composition.actOnCommit(scope.repositoryId, {
                action,
                objectId,
                branch: ref,
                tip,
                files: files.map(chosen => ({ path: chosen.path })),
                selectedRemote: scope.selectedRemote,
                allowConflicts: false,
            }, subject)
        return (
            <>
                <MenuItem onAction={() => act("revert")}>{several ? `Revert ${files.length} selected files` : "Revert changes"}</MenuItem>
                {rewordable && (
                    <MenuItem onAction={() => act("drop")}>{several ? `Drop ${files.length} selected files from commit` : "Drop from commit"}</MenuItem>
                )}
            </>
        )
    }, [scope, inspection, columnId, objectId, subject, ref, tip, rewordable])
    // A commit takes files and other commits, and a pointer near its top or bottom edge inserts beside it.
    let commitTarget = { kind: "commit" as const, objectId: commit.objectId, branch: branch.preferredRef }
    let parentId = commit.parentIds[0]
    let edges = branch.remoteOnly ? {} : {
        above: { kind: "seam" as const, parentId: commit.objectId, branch: branch.preferredRef },
        below: parentId ? { kind: "seam" as const, parentId, branch: branch.preferredRef } : undefined,
    }
    let { target: targetRef, props: targetProps } = useTransferTarget<HTMLDivElement>(
        scope?.composition,
        scope && { kind: "compose", repositoryId: scope.repositoryId, target: commitTarget },
        edges,
    )
    // The seam below the branch's last commit is its base's tip, which the base's own seam already offers.
    let seamBelow = !branch.remoteOnly && parentId && !(branch.base.status == "known" && branch.base.tip == parentId && below)
    let comparedParent = files?.source.kind == "commit" ? files.source.parentId : undefined
    return (
        <div className="trail-commit" data-expanded={open || undefined} data-remote={commit.remote || undefined} data-editing={editing || undefined}>
            <div
                ref={element => {
                    rowRef.current = element
                    targetRef.current = element
                }}
                {...targetProps}
                className="commit-row"
                onContextMenu={openMenu}
            >
                <span className="commit-node" aria-hidden="true" />
                {scope && (
                    // A single parent also tells composition which seams sit beside the commit.
                    <TransferGrip
                        composition={scope.composition}
                        selection={{
                            repositoryId: scope.repositoryId,
                            selectedRemote: scope.selectedRemote,
                            source: {
                                kind: "commit",
                                objectId: commit.objectId,
                                branch: branch.preferredRef,
                                ...comparedParent ? { parentId: comparedParent } : commit.parentIds.length == 1 ? { parentId } : {},
                            },
                            label: commit.subject,
                        }}
                    />
                )}
                {/* A commit with deferred conflicts opens to resolve them. */}
                {commit.conflictId && (
                    <IconButton
                        label={`Resolve conflicts in ${commit.subject}`}
                        small
                        onPress={() => open || inspection.toggleCommit(column.id, commit.objectId)}
                    >
                        <WarningIcon className="commit-conflict" />
                    </IconButton>
                )}
                <AriaButton className="commit-toggle" aria-expanded={open} data-drags-row onPress={() => inspection.toggleCommit(column.id, commit.objectId)}>
                    <Hint text={commitMessage(commit)}>
                        <span className="commit-subject">{commit.subject}</span>
                    </Hint>
                    {commit.body && !open && <MoreIcon className="message-indicator" role="img" aria-label="Has message body" aria-hidden={false} />}
                    {tags && (
                        <Hint text={tags.join("\n")} delay={0}>
                            <span className="commit-tag" role="img" aria-label={`Tagged ${tags.join(", ")}`}>
                                <TagIcon />
                            </span>
                        </Hint>
                    )}
                    {others && (
                        <Hint text={`${commit.authorName} <${commit.authorEmail}>${user ? `\n${user.login} on GitHub` : ""}`}>
                            <Avatar
                                className="commit-author"
                                role="img"
                                aria-label={`Authored by ${commit.authorName}`}
                                url={user?.avatarUrl}
                                initials={authorInitials(commit.authorName, commit.authorEmail)}
                            />
                        </Hint>
                    )}
                </AriaButton>
                {editing && <small className="commit-editing">Editing</small>}
                <CommitAge authoredAt={commit.authoredAt} />
                {open && (
                    <IconButton
                        label={`Show full diff for commit ${commit.subject}`}
                        small
                        onPress={() => inspection.openDiffColumn(column.id, commit.objectId, commit.subject)}
                    >
                        <DiffIcon />
                    </IconButton>
                )}
                {open && <FileListViewMenu label={`File list view for commit ${commit.subject}`} view={view} small onChange={onViewChange} />}
                <span className="row-actions" data-visible={open || undefined}>
                    <MoreMenu label={menu.label}>{menu.items()}</MoreMenu>
                </span>
            </div>
            {rewording == commit.objectId && <RewordForm {...props} close={() => onReword(undefined)} />}
            {/* The Historical Edit banner shows the review of changes applied to the commit it edits. */}
            {scope && !(editing && edit?.branch == branch.preferredRef) && (
                <TransferReview composition={scope.composition} repositoryId={scope.repositoryId} target={commitTarget} />
            )}
            {open && files && (
                <div className="commit-files">
                    {commit.body && <CommitMessage body={commit.body} />}
                    {commit.parentIds.length > 1 && (
                        <Select
                            className="react-aria-Select trail-choice"
                            label="Compare parent"
                            aria-label={`Parent for ${commit.subject}`}
                            selectedKey={files.source.kind == "commit" && files.source.parentId || commit.parentIds[0]}
                            onSelectionChange={key => inspection.chooseParent(column.id, commit.objectId, String(key))}
                        >
                            {commit.parentIds.map((parent, index) => <SelectItem key={parent} id={parent}>{parentLabel(commit, parent, index)}</SelectItem>)}
                        </Select>
                    )}
                    {commit.conflictId
                        ? (
                            <ConflictResolution
                                conflicts={props.conflicts}
                                repositoryId={props.repositoryId}
                                subject={commit.conflictId}
                                path={props.root}
                                files={conflicted => (
                                    <FileList
                                        columnId={column.id}
                                        group={commit.objectId}
                                        label={`Files in commit ${commit.subject}`}
                                        files={conflicted && files.inventory
                                            ? {
                                                ...files,
                                                inventory: { ...files.inventory, files: files.inventory.files.filter(file => !conflicted.includes(file.path)) },
                                            }
                                            : files}
                                        inspected={inspected}
                                        inspection={inspection}
                                        view={view}
                                        root={props.root}
                                        selectable
                                        empty={conflicted ? "" : "No changes against this parent"}
                                    />
                                )}
                            />
                        )
                        : (
                            <FileList
                                columnId={column.id}
                                group={commit.objectId}
                                label={`Files in commit ${commit.subject}`}
                                files={files}
                                inspected={inspected}
                                inspection={inspection}
                                view={view}
                                root={props.root}
                                selectable
                                menuItems={canChange ? fileItems : undefined}
                                empty="No changes against this parent"
                            />
                        )}
                </div>
            )}
            {scope && seamBelow && (
                <TransferSeam
                    composition={scope.composition}
                    repositoryId={scope.repositoryId}
                    target={{ kind: "seam", branch: branch.preferredRef, parentId }}
                />
            )}
        </div>
    )
}

/** A commit's description, which folds to one line. */
function CommitMessage({ body }: { body: string }) {
    let [expanded, setExpanded] = useState(true)
    return (
        <div className="commit-message">
            <AriaButton
                className="commit-message-toggle"
                aria-label={expanded ? "Collapse commit description" : "Expand commit description"}
                aria-expanded={expanded}
                onPress={() => setExpanded(!expanded)}
            >
                <ChevronRight className="toggle-chevron" />
                {!expanded && <span className="commit-message-preview">{body}</span>}
            </AriaButton>
            {expanded && <p className="commit-message-body">{body}</p>}
        </div>
    )
}

/** Edits a commit's title and message in place, with the commit composer's fields. */
function RewordForm({ branch, commit, reword, close }: StackBranchProps & { commit: BranchHistoryCommit; close(): void }) {
    let [controller] = useState(() => reword(branch, commit, close))
    let state = useSnapshot(controller)
    let composition = state.preview?.composition
    return (
        <section className="reword-form" aria-label={`Reword commit ${commit.subject}`}>
            <TextField
                aria-label="Commit title"
                placeholder="Commit title (required)"
                value={state.title}
                onChange={title => controller.edit({ title })}
                isDisabled={state.busy}
                autoFocus
            />
            <TextArea
                aria-label="Commit message"
                placeholder="Message (optional)"
                value={state.message}
                onChange={message => controller.edit({ message })}
                isDisabled={state.busy}
            />
            {!!composition?.published.length && (
                <p className="reword-warning" role="alert">
                    Rewrites history already published on {composition.published.join(", ")}. The next Publish needs force-with-lease.
                </p>
            )}
            <RemovedCommits preview={composition} />
            {!!composition?.branches.length && <p>Affected: {composition.branches.join(", ")}</p>}
            {state.error && (
                <p role="status">
                    <FailureText message={state.error} />
                </p>
            )}
            <div className="commit-actions">
                <Button variant="secondary" isDisabled={state.busy} onPress={close}>Cancel</Button>
                {state.preview
                    ? <Button variant="accent" isDisabled={state.busy} onPress={() => void controller.execute()}>Rewrite history</Button>
                    : (
                        <Button variant="accent" isDisabled={state.busy || !state.title.trim() || !state.edited} onPress={() => void controller.apply()}>
                            {state.busy ? "Working…" : "Apply"}
                        </Button>
                    )}
            </div>
        </section>
    )
}
