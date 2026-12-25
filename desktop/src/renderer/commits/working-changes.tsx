import { type AISettings, type BranchGraphMarker, type ChangedFile, type FileListView, providerNames } from "@laneway/shared"
import { createContext, type ReactNode, useCallback, useContext, useEffect, useEffectEvent, useState } from "react"
import { Button as AriaButton, Form } from "react-aria-components"
import type { Landing, TransferSelection } from "../changes/composition"
import { applyTarget } from "../changes/historical-edit-banner"
import { TransferReview, useTransferScope, useTransferTarget } from "../changes/transfer"
import { FileList, FileListViewMenu } from "../inspection/file-list"
import { type ColumnInspection, discardable, type FilesState, type Inspection } from "../inspection/inspection"
import { useSnapshot } from "../state/use-snapshot"
import { Hint, IconButton, MoreMenu } from "../ui/controls"
import { EditableName } from "../ui/editable-name"
import { FailureText } from "../ui/failure-text"
import { ArchiveIcon, ChevronDownIcon, CloseIcon, DetachedIcon, FolderIcon, OpenColumnIcon, StagedAboveIcon } from "../ui/icons"
import { Button } from "../ui/kit/Button"
import { ChevronRight } from "../ui/kit/icons"
import { Menu, MenuItem, MenuTrigger, Separator } from "../ui/kit/Menu"
import { TextArea, TextField } from "../ui/kit/TextField"
import { Tooltip, TooltipTrigger } from "../ui/kit/Tooltip"
import type { ColumnView } from "../workspace/branch-workspace"
import { stashMessage } from "../workspace/stash-columns"
import { applySelection } from "./apply-selection"
import { type CommitComposer, defaultBranchName } from "./commit-composer"

export let CommitProvider = createContext<AISettings["provider"] | undefined>(undefined)

interface WorkingChangesProps {
    column: Extract<ColumnView, { kind: "branch" | "virtual" }>
    /** The column's worktree, which is on disk. */
    path: string
    inspected?: ColumnInspection
    inspection: Inspection
    /** Called once; the composer lives as long as this view. */
    createComposer(): CommitComposer
    blocked: boolean
    /** Every Historical Edit's stash, in any worktree. */
    sessionStashes: string[]
    /** What a stash's card offers in its menu. */
    stashItems(stash: BranchGraphMarker): ReactNode
    view: FileListView
    onViewChange(view: FileListView): void
}

/**
 * A worktree's Working Changes and their stashes. Staged files sit above a divider and the rest below
 * it; a clean worktree folds to one quiet row. A detached worktree also shows the branch its next
 * commit creates. In a Historical Edit, the changes apply to the edited commit instead of committing.
 */
export function WorkingChanges(
    { column, path, inspected, inspection, createComposer, blocked, sessionStashes, stashItems, view, onViewChange }: WorkingChangesProps,
) {
    let [composer] = useState(createComposer)
    useEffect(() => void composer.start(), [composer])

    let state = useSnapshot(composer)
    let [expanded, setExpanded] = useState(true)
    let working = inspected?.files.working
    let files = working?.inventory?.files.filter(file => !file.ignored) ?? []
    let stagingFiles = state.staging.size > 0 || !!column.pendingIndex
    if (stagingFiles || inspected?.confirmedIndex) {
        files = files.map(file => {
            let pending = column.pendingIndex?.get(file.path)
            if (pending)
                return { ...file, ...pending }
            let staged = state.staging.get(file.path)
            if (staged != undefined)
                return { ...file, staged, unstaged: !staged, untracked: false }
            let confirmed = inspected?.confirmedIndex?.get(file.path)
            return confirmed ? { ...file, ...confirmed } : file
        })
    }
    let staged = files.filter(file => file.staged)
    let indexChanged = useEffectEvent(() => composer.indexChanged(staged.length ? inspected?.stagedToken : undefined))
    useEffect(() => indexChanged(), [inspected?.indexRevision])
    // A reset, rewrite, or undo moves HEAD without the form, which fills Amend from the last commit it read.
    let head = column.worktree?.head
    useEffect(() => {
        if (head)
            composer.headChanged(head)
    }, [composer, head])
    let unstaged = files.filter(file => file.unstaged || file.untracked)
    let disabled = state.busy || blocked || stagingFiles
    let clean = working?.inventory != undefined && files.length == 0 && !state.composing && !state.stashing
    let { draft, preview, amend } = state
    let edit = column.worktree?.historicalEdit
    let detached = !edit && (column.kind == "virtual" || state.loaded && preview != undefined && (!preview.branch || preview.unborn))
    let unborn = column.kind == "virtual" && /^0+$/.test(column.branch.objectId) || preview?.unborn == true
    // Only a branch's last commit can be amended; a detached head has no branch to move.
    let amendable = state.loaded && preview?.branch != undefined && preview.lastCommit != undefined
    let fields = amend ?? draft
    let provider = useContext(CommitProvider)
    let generate = !fields.title.trim() && !fields.message.trim() ? provider : undefined
    let canCommit = !disabled && (!!fields.title.trim() || !!generate) && files.length > 0
        && (preview?.branch != undefined || !amend && draft.branch.trim() != "")
        && !state.hook
    let commitLabel = `${amend ? "Amend with" : "Commit"} ${staged.length ? `staged (${staged.length})` : `all changes (${files.length})`}`
    let reveal = (action: () => void) => () => {
        setExpanded(true)
        action()
    }
    // Changes from commits and stashes land in Working Changes.
    let scope = useTransferScope()
    let workingTarget = { kind: "working" as const, worktreePath: path }
    let { target: section, props: targetProps } = useTransferTarget<HTMLElement>(
        scope?.composition,
        scope && { kind: "compose", repositoryId: scope.repositoryId, target: workingTarget },
    )

    // While composing, files move between the staged and unstaged lists to stage or unstage them.
    let staging = (group: "working-staged" | "working-unstaged"): Landing | undefined =>
        scope && state.composing && !state.busy && !blocked && !column.pendingIndex
            ? {
                kind: "stage",
                repositoryId: scope.repositoryId,
                worktreePath: path,
                view: group == "working-staged" ? "staged" : "unstaged",
                apply: paths => void composer.stage(files.filter(file => paths.includes(file.path)), group == "working-unstaged"),
            }
            : undefined
    // Kept across renders, so the lists skip renders that change nothing they show.
    let columnId = column.id
    let stagedItems = useCallback((file: ChangedFile) => discardItem(columnId, "working-staged", file, inspection), [columnId, inspection])
    let unstagedItems = useCallback((file: ChangedFile) => discardItem(columnId, "working-unstaged", file, inspection), [columnId, inspection])
    let list = (group: "working-staged" | "working-unstaged", label: string) => (
        <FileList
            columnId={column.id}
            group={group}
            label={label}
            files={stagingFiles && working?.inventory
                ? { ...working, inventory: { ...working.inventory, files: group == "working-staged" ? staged : unstaged } }
                : inspected?.files[group]}
            inspected={inspected}
            inspection={inspection}
            view={view}
            root={path}
            selectable
            staging={staging(group)}
            menuItems={stagingFiles ? undefined : group == "working-staged" ? stagedItems : unstagedItems}
        />
    )

    return (
        <section ref={section} {...targetProps} className="working-changes" aria-label="Working Changes">
            {scope && <TransferReview composition={scope.composition} repositoryId={scope.repositoryId} target={workingTarget} />}
            {column.kind == "branch"
                && column.branch.markers.map(stash => (
                    <StashCard
                        key={stash.id}
                        columnId={column.id}
                        stash={stash}
                        inspected={inspected}
                        inspection={inspection}
                        view={view}
                        root={path}
                        menu={stashItems(stash)}
                        // A Historical Edit's own stash comes back when it returns, so it stays as it is until then,
                        // including on a branch another worktree checked out meanwhile.
                        actions={sessionStashes.includes(stash.objectId)
                            ? undefined
                            : { disabled, apply: () => void composer.applyStash(stash.objectId), drop: () => void composer.dropStash(stash.objectId) }}
                    />
                ))}
            <div className={clean ? "commit-card clean" : "commit-card"} data-expanded={expanded || undefined}>
                <header className="commit-header">
                    <h3 className="commit-title">
                        {/* A clean worktree has nothing to unfold or act on. */}
                        {clean
                            ? (
                                <span className="working-changes-label">
                                    <FolderIcon />
                                    <span>No Working Changes</span>
                                </span>
                            )
                            : (
                                <AriaButton
                                    className="working-changes-toggle"
                                    aria-label={expanded ? "Collapse Working Changes" : "Expand Working Changes"}
                                    aria-expanded={expanded}
                                    onPress={() => setExpanded(!expanded)}
                                >
                                    <ChevronRight className="toggle-chevron" />
                                    <FolderIcon />
                                    <span>Working Changes</span>
                                </AriaButton>
                            )}
                    </h3>
                    {!clean && (
                        <>
                            <FileListViewMenu label="File list view for Working Changes" view={view} small onChange={onViewChange} />
                            <IconButton label="Open diff column" small isDisabled={!files.length} onPress={() => inspection.openWorkingDiffColumn(column.id)}>
                                <OpenColumnIcon />
                            </IconButton>
                        </>
                    )}
                    {!clean && edit && scope && (
                        <ApplyButton
                            disabled={disabled || !files.length || edit.state != "active"}
                            selection={applySelection(scope.repositoryId, path, inspected, scope.selectedRemote)}
                            apply={selection =>
                                scope.composition.land(selection, { kind: "compose", repositoryId: scope.repositoryId, target: applyTarget(edit) }, false)}
                        />
                    )}
                    {/* The form's own Commit button takes over while composing. */}
                    {!clean && !edit && !state.composing && (
                        <div className="commit-split">
                            <Button variant="accent" isDisabled={disabled || !state.loaded || !files.length} onPress={reveal(composer.compose)}>
                                Commit…
                            </Button>
                            <MenuTrigger>
                                <TooltipTrigger>
                                    <Button variant="accent" aria-label="More commit actions" isDisabled={disabled || !files.length}>
                                        <ChevronDownIcon />
                                    </Button>
                                    <Tooltip>More commit actions</Tooltip>
                                </TooltipTrigger>
                                <Menu>
                                    <MenuItem isDisabled={!amendable} onAction={reveal(composer.amend)}>Amend last commit…</MenuItem>
                                    <MenuItem onAction={reveal(composer.openStash)}>Stash Working Changes…</MenuItem>
                                    {/* Two presses away, set apart at the end, and undoable while its notice shows. */}
                                    <Separator />
                                    <MenuItem isDisabled={!files.some(discardable)} onAction={() => void inspection.discardAll(column.id)}>
                                        Discard Working Changes
                                    </MenuItem>
                                </Menu>
                            </MenuTrigger>
                        </div>
                    )}
                </header>
                {(expanded || clean) && (
                    <div className="commit-content">
                        {state.composing && (
                            <div className="commit-form">
                                <TextField
                                    aria-label="Commit title"
                                    placeholder={generate ? `Leave blank to generate with ${providerNames[generate]}` : "Commit title (required)"}
                                    value={fields.title}
                                    onChange={title => composer.edit({ title })}
                                    isDisabled={state.busy || blocked}
                                    autoFocus
                                />
                                <TextArea
                                    aria-label="Commit message"
                                    placeholder="Message (optional)"
                                    value={fields.message}
                                    onChange={message => composer.edit({ message })}
                                    isDisabled={state.busy || blocked}
                                />
                                <div className="commit-bulk-actions">
                                    <Button
                                        variant="quiet"
                                        isDisabled={state.busy || blocked || !!column.pendingIndex || !unstaged.length}
                                        onPress={() => void composer.stage(unstaged, false)}
                                    >
                                        Stage all
                                    </Button>
                                    <Button
                                        variant="quiet"
                                        isDisabled={state.busy || blocked || !!column.pendingIndex || !staged.length}
                                        onPress={() => void composer.stage(staged, true)}
                                    >
                                        Unstage all
                                    </Button>
                                </div>
                                <div className="commit-actions">
                                    <Button variant="secondary" isDisabled={disabled} onPress={composer.cancel}>Cancel</Button>
                                    <Button variant="accent" isDisabled={!canCommit} onPress={() => void composer.commit(provider)}>
                                        {state.generating ? "Generating message…" : state.busy ? "Working…" : commitLabel}
                                    </Button>
                                </div>
                            </div>
                        )}
                        {state.hook && (
                            <div className="commit-review" role="alert">
                                <strong>Hook changed files</strong>
                                <ul>{state.hook.changedFiles?.map(changed => <li key={changed}>{changed}</li>)}</ul>
                                <p>Continue with the prepared commit, or cancel to review the changes.</p>
                                <div className="commit-actions">
                                    <Button variant="secondary" isDisabled={disabled} onPress={composer.dismissHook}>Cancel</Button>
                                    <Button variant="accent" isDisabled={disabled} onPress={() => void composer.commit()}>
                                        {amend ? "Continue amend" : "Continue commit"}
                                    </Button>
                                </div>
                            </div>
                        )}
                        {state.stashing && (
                            <Form
                                className="commit-review"
                                onSubmit={event => {
                                    event.preventDefault()
                                    void composer.stash()
                                }}
                            >
                                <TextField
                                    aria-label="Stash label"
                                    placeholder="Stash label (optional)"
                                    value={state.stashLabel}
                                    onChange={composer.setStashLabel}
                                    autoFocus
                                />
                                <div className="commit-actions">
                                    <Button variant="secondary" isDisabled={disabled} onPress={composer.cancelStash}>Cancel</Button>
                                    <Button variant="accent" type="submit" isDisabled={disabled}>Stash all changes</Button>
                                </div>
                            </Form>
                        )}
                        {working?.loading && !working.inventory && <p className="column-placeholder" role="status">Reading Working Changes…</p>}
                        {working?.error && (
                            <p className="column-placeholder" role="alert">
                                {working.error} <Button variant="quiet" onPress={() => inspection.retry(column.id, "working")}>Retry</Button>
                            </p>
                        )}
                        {(staged.length > 0 || state.composing) && (
                            <>
                                {list("working-staged", "Staged files")}
                                <div className="staged-divider" role="separator" aria-label="Staged changes">
                                    <span>
                                        <StagedAboveIcon />Staged · {staged.length}
                                    </span>
                                </div>
                            </>
                        )}
                        {list("working-unstaged", "Working Changes files")}
                        {state.error && (
                            <p className="commit-notice" role="status">
                                <FailureText message={state.error} />
                            </p>
                        )}
                    </div>
                )}
            </div>
            {/* A detached worktree has no branch below its Working Changes, so the branch its next commit creates stands in for one. */}
            {detached && (
                <Hint text={unborn ? "No commits yet; the first commit creates this branch" : "Committing creates this branch at the detached head"}>
                    <div className="virtual-branch">
                        <DetachedIcon className="virtual-branch-icon" />
                        <EditableName
                            name={draft.branch || preview?.suggestedBranch || defaultBranchName(path)}
                            label="new branch"
                            saveOnBlur
                            isDisabled={disabled}
                            onCommit={composer.nameBranch}
                        />
                        <small>{unborn ? "Unborn" : "Created on commit"}</small>
                    </div>
                </Hint>
            )}
        </section>
    )
}

/** Apply changes, the default action of a Historical Edit: the chosen changes, or all of them, into the edited commit. */
function ApplyButton({ disabled, selection, apply }: { disabled: boolean; selection: TransferSelection; apply(selection: TransferSelection): void }) {
    return (
        <Button variant="accent" isDisabled={disabled} onPress={() => apply(selection)}>
            {selection.files ? "Apply selected" : "Apply changes"}
        </Button>
    )
}

/** A branch's stashes when no worktree has it checked out: their files, without a worktree here to apply them to. */
export function StashedChanges({ column, inspected, inspection, view, root, sessionStashes, stashItems, disabled, drop }: {
    column: Extract<ColumnView, { kind: "branch" }>
    inspected?: ColumnInspection
    inspection: Inspection
    view: FileListView
    root?: string
    /** Every Historical Edit's stash, in any worktree. */
    sessionStashes: string[]
    stashItems(stash: BranchGraphMarker): ReactNode
    disabled: boolean
    drop(stash: BranchGraphMarker): void
}) {
    return (
        <section className="working-changes" aria-label="Stashed Working Changes">
            {column.branch.markers.map(stash => (
                <StashCard
                    key={stash.id}
                    columnId={column.id}
                    stash={stash}
                    inspected={inspected}
                    inspection={inspection}
                    view={view}
                    root={root}
                    menu={stashItems(stash)}
                    actions={sessionStashes.includes(stash.objectId) ? undefined : { disabled, drop: () => drop(stash) }}
                />
            ))}
        </section>
    )
}

interface StashCardProps {
    columnId: string
    stash: BranchGraphMarker
    inspected?: ColumnInspection
    inspection: Inspection
    view: FileListView
    root?: string
    /** Its menu's items: opening it in its own column, and moving it to another branch. */
    menu: ReactNode
    /** Applying, which needs the column's worktree, and dropping; a Historical Edit's own stash has neither. */
    actions?: { disabled: boolean; apply?(): void; drop(): void }
}

/** A stash as a card that unfolds to its files; its untracked files, kept on the stash's third parent, list after them. */
function StashCard({ columnId, stash, inspected, inspection, view, root, menu, actions }: StashCardProps) {
    let files = inspected?.files[stash.objectId]
    let open = files?.open ?? false
    let untracked = files?.inventory?.parents[2]
    let untrackedFiles = untracked ? inspected?.files[untracked] : undefined
    let message = stashMessage(stash)
    let list = (group: string, label: string, listed?: FilesState) => (
        <FileList
            columnId={columnId}
            group={group}
            label={label}
            files={listed}
            inspected={inspected}
            inspection={inspection}
            view={view}
            root={root}
            selectable
            empty="No changes in this stash"
        />
    )
    return (
        <div className="branch-stash" data-expanded={open || undefined}>
            <div className="branch-stash-row">
                <AriaButton
                    className="branch-stash-toggle"
                    aria-expanded={open}
                    aria-label={`Stash ${stash.label}: ${message}`}
                    onPress={() => inspection.toggleStash(columnId, stash.objectId)}
                >
                    <ChevronRight className="toggle-chevron" />
                    <ArchiveIcon />
                    <Hint text={stash.tooltip}>
                        <span className="branch-stash-message">{message}</span>
                    </Hint>
                    <small>{stash.label}</small>
                </AriaButton>
                {actions?.apply && (
                    <Button variant="secondary" aria-label={`Apply stash ${stash.label}`} isDisabled={actions.disabled} onPress={actions.apply}>
                        Apply
                    </Button>
                )}
                <MoreMenu label={`Actions for stash ${stash.label}`}>{menu}</MoreMenu>
                {actions && (
                    <>
                        <IconButton label={`Drop stash ${stash.label}`} small isDisabled={actions.disabled} onPress={actions.drop}>
                            <CloseIcon />
                        </IconButton>
                    </>
                )}
            </div>
            {open && (
                <div className="branch-stash-files">
                    {(files?.inventory?.files.length || !untrackedFiles?.inventory?.files.length)
                        && list(stash.objectId, `Files in stash ${stash.label}`, files)}
                    {untrackedFiles && list(untracked!, `Untracked files in stash ${stash.label}`, untrackedFiles)}
                </div>
            )}
        </div>
    )
}

/** Discard sits in the context menu only, so nothing on a row discards with one click. */
function discardItem(columnId: string, group: string, file: ChangedFile, inspection: Inspection) {
    let target = inspection.discardTarget(columnId, group, file)
    return target && <MenuItem onAction={() => void inspection.discard(columnId, group, file)}>{target.label}</MenuItem>
}
