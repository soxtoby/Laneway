import type { ChangedFile, DiffSource, FileHistorySource, FileListView } from "@laneway/shared"
import clsx from "clsx"
import { memo, type ReactNode, type RefObject, useEffect, useMemo, useState } from "react"
import { Button as AriaButton } from "react-aria-components"
import type { Landing } from "../changes/composition"
import { TransferGrip, transferSource, useTransferScope, useTransferTarget } from "../changes/transfer"
import { DiffControls } from "../diffs/diff-panel"
import { useScopedSnapshotValue } from "../state/use-snapshot"
import { TreeIcon } from "../ui/icons"
import { Button } from "../ui/kit/Button"
import { Menu, MenuItem, MenuSection, MenuTrigger, Separator } from "../ui/kit/Menu"
import { Tooltip, TooltipTrigger } from "../ui/kit/Tooltip"
import { type ComparisonColumnNode, comparisonHistorySource } from "../workspace/comparison-columns"
import { ColumnDiffPanel } from "./diff-panel"
import { fileListViewOptions } from "./file-list-view"
import { type FileInspection, FileRowsLayout, FileTree, revealRow } from "./file-tree"
import { type ColumnInspection, diffKey, type FilesState, hostedView, type Inspection, matchesFilter } from "./inspection"

interface FileListProps {
    columnId: string
    group: string
    label: string
    files?: FilesState
    inspected?: ColumnInspection
    inspection: Inspection
    view: FileListView
    root?: string
    /** Whether files and diff lines can be chosen, to move or for a bulk action. */
    selectable?: boolean
    menuItems?(file: ChangedFile): ReactNode
    /** What an empty list says, such as "No changes in this stash". */
    empty?: string
    /** Files from the other Working Changes list land here to be staged or unstaged. */
    staging?: Landing
    /** Whether files show their diffs in the column's diff column; a File History column shows them under their rows instead. */
    diffColumn?: boolean
    /** Whether pressing a file opens the diff column, rather than only scrolling an open one to it. */
    openOnPress?: boolean
    /** A comparison's ends, whose histories its files open in. */
    comparison?: ComparisonColumnNode
}

/**
 * One list of a column's files, with its reading and failure states and, once files are chosen, how many. It renders
 * again only when what it shows changes, not with each update to its column, such as each diff a diff column reads.
 */
export const FileList = memo(function FileList(
    {
        columnId,
        group,
        label,
        files,
        inspected,
        inspection,
        view,
        root,
        selectable = false,
        menuItems,
        empty,
        staging,
        diffColumn: breaksOut = true,
        openOnPress = false,
        comparison,
    }: FileListProps,
) {
    let scope = useTransferScope()
    let { target, props } = useTransferTarget<HTMLDivElement>(scope?.composition, staging)
    let [layout] = useState(() => new FileRowsLayout())
    let filter = inspected?.filter
    let allFiles = files?.inventory?.files
    let listed = useMemo(() => allFiles?.filter(file => !file.ignored && (!filter || matchesFilter(filter, file))) ?? [], [allFiles, filter])
    if (!files)
        return null
    let hidden = filter != undefined && files.inventory?.files.some(file => !file.ignored) == true
    let prefix = `${group}:`
    let selected = new Set(inspected?.selected.filter(id => id.startsWith(prefix)).map(id => id.slice(prefix.length)))
    let working = group.startsWith("working-")
    let inventory = files.inventory
    let source = inventory && transferSource(inventory.source, scope?.branch)
    // Every grip in the selection takes the same files, in list order, excluding any hidden by the filter.
    let isChosen = (file: ChangedFile) => selected.has(file.path)
    let chosenFiles = selected.size ? listed.filter(isChosen).map(file => ({ path: file.path })) : []
    let leading = selectable && scope && inventory && source
        ? (rowFiles: ChangedFile[], rowLabel: string) => {
            let chosen = rowFiles.some(isChosen)
            let taken = chosen ? chosenFiles : rowFiles.map(file => ({ path: file.path }))
            return (
                <TransferGrip
                    composition={scope.composition}
                    selection={{
                        repositoryId: scope.repositoryId,
                        source,
                        files: taken,
                        inventoryVersion: inventory.version,
                        selectedRemote: scope.selectedRemote,
                        view: group == "working-staged" ? "staged" : group == "working-unstaged" ? "unstaged" : "combined",
                        label: chosen && taken.length > 1
                            ? `${taken.length} files`
                            : rowFiles.length > 1
                            ? `${rowFiles.length} files in ${rowLabel}`
                            : rowLabel,
                    }}
                />
            )
        }
        : undefined
    // A Workspace Column's files show their diffs only in its diff column: pressing a row scrolls an open one to its
    // file, and a double-click, Enter, or the row's button opens it there, generated or not. A Commit Diff column's
    // press opens it too. A File History column's rows open their diffs under themselves.
    let columnInspection: FileInspection = {
        press: file => inspection.showInDiffColumn(columnId, group, file.path, openOnPress),
        open: (file, focus) => inspection.openFileDiff(columnId, group, file.path, { focus }),
    }
    let inspect: FileInspection | undefined = inspected && (breaksOut
        ? columnInspection
        : {
            press: file => inspection.toggleDiff(columnId, group, file.path),
            inline: {
                isOpen: file => inspected.diffs[diffKey(group, file.path)] != undefined,
                close: hidden => inspection.closeDiffs(columnId, group, hidden.map(file => file.path)),
                controls: file => {
                    let id = diffKey(group, file.path)
                    let diff = inspected.diffs[id]
                    return diff && <DiffControls columnId={columnId} id={id} diff={diff} controller={inspection} />
                },
                diff: file => {
                    let id = diffKey(group, file.path)
                    let diff = inspected.diffs[id]
                    return diff && (
                        <ColumnDiffPanel columnId={columnId} id={id} diff={diff} inspection={inspection} eligible={selectable && group != "comparison"} />
                    )
                },
            },
        })
    // A file's history reads from where the list was read; a comparison's file has one at either end.
    let history = historySource(files.source)
    let histories = (file: ChangedFile) =>
        comparison
            ? [{
                label: `History in ${comparison.from.label}`,
                source: comparisonHistorySource(
                    comparison.from,
                    files.source.kind == "comparison" ? files.source.fromObjectId : undefined,
                ),
                path: file.oldPath ?? file.path,
            }, {
                label: `History in ${comparison.to.label}`,
                source: comparisonHistorySource(
                    comparison.to,
                    files.source.kind == "comparison" ? files.source.toObjectId : undefined,
                ),
                path: file.path,
            }]
            // A stash's untracked files have no history: they are in a commit of their own.
            : history && !(files.source.kind == "stash" && file.untracked)
            ? [{ label: "File history", source: history, path: file.path }]
            : []
    let items = (file: ChangedFile) => {
        let own = menuItems?.(file)
        let opened = histories(file)
        return (
            <>
                {opened.map((item, side) => (
                    <MenuItem key={side} onAction={() => inspection.openHistory(columnId, item.source, item.path)}>{item.label}</MenuItem>
                ))}
                {opened.length > 0 && own && <Separator />}
                {own}
            </>
        )
    }
    return (
        <div ref={target} {...props} className="change-file-list" data-group={group}>
            <ActiveRow list={target} layout={layout} inspection={inspection} columnId={columnId} group={group} />
            {staging && group == "working-staged" && !listed.length && <p className="staging-hint">Drop files here to stage them</p>}
            {!working && files.loading && !files.inventory && <p className="column-placeholder" role="status">Reading files…</p>}
            {!working && files.error && (
                <p className="column-placeholder" role="alert">
                    {files.error} <Button variant="quiet" onPress={() => inspection.retry(columnId, group)}>Retry</Button>
                </p>
            )}
            {!working && files.inventory && !listed.length && <p className="column-placeholder">{hidden ? "No files match the filter" : empty}</p>}
            {listed.length > 0 && (
                <FileTree
                    label={label}
                    files={listed}
                    view={view}
                    selected={selected}
                    onSelect={selectable
                        ? (chosenFiles, how) => inspection.select(columnId, group, chosenFiles, how)
                        : undefined}
                    root={root}
                    hideStagedBadge={working}
                    highlight={filter?.text}
                    menuItems={items}
                    leading={leading}
                    inspect={inspect}
                    layout={layout}
                />
            )}
            {selected.size > 0 && (
                <div className="selection-summary" role="status">
                    {selected.size} of {listed.length} selected
                    <Button variant="quiet" onPress={() => inspection.clearSelection(columnId)}>Clear</Button>
                </div>
            )}
        </div>
    )
}, sameList)

// A list shows its column's filter and chosen files, and, in an auxiliary column, the diffs open under its rows.
function sameList({ inspected: before, ...props }: FileListProps, { inspected: after, ...next }: FileListProps) {
    let keys = new Set([...Object.keys(props), ...Object.keys(next)]) as Set<keyof typeof props>
    if ([...keys].some(key => props[key] !== next[key]))
        return false
    if (before == after)
        return true
    return before != undefined && after != undefined && before.filter == after.filter && before.selected == after.selected
        && (props.diffColumn != false || before.diffs == after.diffs)
}

/**
 * Marks the row of the file at the top of the column's diff column, and keeps it in view, scrolling only the list's
 * own column. It follows the inspection itself, so the list's rows don't re-render each time the diff column scrolls
 * to another file, and marks rows the Tree draws again, such as an unfolded folder's.
 */
function ActiveRow({ list, layout, inspection, columnId, group }: {
    list: RefObject<HTMLElement | null>
    layout: FileRowsLayout
    inspection: Inspection
    columnId: string
    group: string
}) {
    let shown = useScopedSnapshotValue(inspection, snapshot => {
        let diffColumn = snapshot.columns[columnId]?.diffColumn ?? Object.values(snapshot.auxiliary)
            .map(views => hostedView(views, columnId))
            .find(Boolean)?.host.diffColumn
        return diffColumn?.group == group ? diffColumn.shown : undefined
    })
    useEffect(() => {
        let element = list.current
        if (!element)
            return
        let mark = () => {
            for (let row of element.querySelectorAll<HTMLElement>(".file-row[data-row-key]")) {
                let active = row.dataset.rowKey == shown
                if (row.hasAttribute("data-active") != active)
                    row.toggleAttribute("data-active", active)
            }
        }
        mark()
        let rows = new MutationObserver(mark)
        rows.observe(element, { childList: true, subtree: true })
        // The Tree redraws its rows a render later, so it waits a frame, by which time a diff that was open under the row has gone.
        let tree = element.querySelector<HTMLElement>(".file-tree")
        let frame = requestAnimationFrame(() => {
            if (tree && shown != undefined)
                revealRow(tree, layout, shown)
        })
        return () => {
            rows.disconnect()
            cancelAnimationFrame(frame)
        }
    }, [list, layout, shown])
    return null
}

/** Where a list's file history reads from: a worktree's Working Changes, or a commit or stash. */
function historySource(source: DiffSource): FileHistorySource | undefined {
    if (source.kind == "working")
        return { kind: "worktree", worktreePath: source.worktreePath }
    if (source.kind == "commit" || source.kind == "stash")
        return { kind: "commit", objectId: source.objectId }
    return undefined
}

/** The layout and grouping of every file list; the choice applies to them all and is saved. */
export function FileListViewMenu({ label, view, small, onChange }: { label: string; view: FileListView; small?: boolean; onChange(view: FileListView): void }) {
    return (
        <MenuTrigger>
            <TooltipTrigger>
                <AriaButton className={clsx("icon-button", small && "small")} aria-label={label}>
                    <TreeIcon />
                </AriaButton>
                <Tooltip>File list view</Tooltip>
            </TooltipTrigger>
            <Menu aria-label="File list view">
                <MenuSection
                    selectionMode="single"
                    selectedKeys={[view.layout]}
                    onSelectionChange={keys => keys != "all" && keys.size && onChange({ ...view, layout: [...keys][0] as FileListView["layout"] })}
                >
                    {fileListViewOptions.layout.map(option => <MenuItem key={option.value} id={option.value}>{option.label}</MenuItem>)}
                </MenuSection>
                <Separator />
                <MenuSection
                    selectionMode="single"
                    selectedKeys={[view.grouping]}
                    onSelectionChange={keys => keys != "all" && keys.size && onChange({ ...view, grouping: [...keys][0] as FileListView["grouping"] })}
                >
                    {fileListViewOptions.grouping.map(option => <MenuItem key={option.value} id={option.value}>{option.label}</MenuItem>)}
                </MenuSection>
            </Menu>
        </MenuTrigger>
    )
}
