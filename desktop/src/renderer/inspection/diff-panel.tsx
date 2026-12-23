import type { ChangedFile, DiffView } from "@laneway/shared"
import { useRef } from "react"
import { TransferGrip, transferSource, useTransferScope } from "../changes/transfer"
import { type DiffNote, DiffPanel, type NoteAction } from "../diffs/diff-panel"
import { FileLineItems, type FileScriptRunner } from "../scripts/file-scripts"
import { useContextMenu } from "../ui/context-menu"
import { CommentIcon } from "../ui/icons"
import { Button } from "../ui/kit/Button"
import { MenuItem, Text } from "../ui/kit/Menu"
import { SegmentedControl, SegmentedControlItem } from "../ui/kit/SegmentedControl"
import type { FileDiffState, Inspection } from "./inspection"

interface ColumnDiffPanelProps {
    columnId: string
    /** The diff's `diffKey`. */
    id: string
    diff: FileDiffState
    inspection: Inspection
    eligible: boolean
    /** Has a right-click on a line open the line's menu, which runs these File Scripts on the file at that line. */
    lineMenu?: { scripts?: FileScriptRunner }
    /** What is said about the file, among its lines. */
    notes?: DiffNote[]
    noteAction?: NoteAction
}

/**
 * A file's diff in a column, where Laneway's operations reach it: its lines, choosable in every list but a
 * comparison's, with the chosen lines' grip and discard; a Working Changes diff also switches between its staged and
 * unstaged sides.
 */
export function ColumnDiffPanel({ columnId, id, diff, inspection, eligible, lineMenu, notes, noteAction }: ColumnDiffPanelProps) {
    let panel = useRef<HTMLElement>(null)
    let openMenu = useContextMenu()
    let path = diff.path
    let openLineMenu = (line: number, point: { x: number; y: number }, comment?: () => void) =>
        openMenu({
            target: panel,
            point: new DOMRect(point.x, point.y, 0, 0),
            keyboard: false,
            label: `Line ${line} of ${path}`,
            items: () => (
                <>
                    {comment && (
                        <MenuItem textValue="Add review comment" onAction={comment}>
                            <CommentIcon />
                            <Text slot="label">Add review comment</Text>
                        </MenuItem>
                    )}
                    <FileLineItems path={path} line={line} scripts={lineMenu?.scripts} />
                </>
            ),
        })
    let scope = useTransferScope()
    let page = diff.page
    let selection = eligible ? diff.selection : undefined
    let views = page?.source.kind == "working" ? viewChoices(diff, page.file) : []
    let source = page && transferSource(page.source, scope?.branch)
    let discardable = page?.source.kind == "working" && (diff.view == "unstaged" || diff.view == "combined" && !page.file.staged)
    return (
        <DiffPanel
            ref={panel}
            columnId={columnId}
            id={id}
            diff={diff}
            controller={inspection}
            selectable={eligible}
            lineMenu={lineMenu && openLineMenu}
            notes={notes}
            noteAction={noteAction}
            views={views.length > 1
                ? (
                    <div className="diff-views">
                        <SegmentedControl
                            aria-label="Comparison"
                            selectedKeys={[diff.view]}
                            disallowEmptySelection
                            onSelectionChange={keys => {
                                let view = [...keys][0]
                                if (view && view != diff.view)
                                    inspection.changeView(columnId, id, view as DiffView)
                            }}
                        >
                            {views.map(view => (
                                <SegmentedControlItem key={view} id={view}>
                                    {view == "combined" ? "Working Changes" : `${view[0]!.toUpperCase()}${view.slice(1)}`}
                                </SegmentedControlItem>
                            ))}
                        </SegmentedControl>
                    </div>
                )
                : undefined}
        >
            {page && selection && (
                <div className="line-selection" role="status">
                    {scope && source && (
                        <TransferGrip
                            composition={scope.composition}
                            alone
                            selection={{
                                repositoryId: scope.repositoryId,
                                selectedRemote: scope.selectedRemote,
                                source,
                                files: [{ path: diff.path, version: page.version, entireFile: page.entireFile, lineIds: selection.lineIds }],
                                view: diff.view == "staged" || diff.view == "unstaged" ? diff.view : "combined",
                                label: `${selection.lineIds.length} lines in ${diff.path}`,
                            }}
                        />
                    )}
                    <span className="line-selection-count">
                        {selection.lineIds.length} {selection.lineIds.length == 1 ? "line" : "lines"} selected{selection.rename ? " · rename selected" : ""}
                    </span>
                    {discardable && selection.lineIds.length > 0 && (
                        <Button
                            variant="quiet"
                            className="discard-lines"
                            onPress={() => void inspection.discardLines(columnId, id)}
                        >
                            Discard selected
                        </Button>
                    )}
                    <Button variant="quiet" onPress={() => inspection.clearLines(columnId, id)}>Clear selection</Button>
                </div>
            )}
        </DiffPanel>
    )
}

// The staged and unstaged lists each show their own side of a file, so only conflict views remain to choose there;
// the combined Working Changes view keeps its staged and unstaged choices.
function viewChoices(diff: FileDiffState, file: ChangedFile): DiffView[] {
    let fixed = diff.group.startsWith("working-")
    return [
        ...(fixed ? [diff.view] : ["combined" as const, ...(file.staged ? ["staged" as const, "unstaged" as const] : [])]),
        ...(file.conflicted ? ["base" as const, "ours" as const, "theirs" as const] : []),
    ]
}
