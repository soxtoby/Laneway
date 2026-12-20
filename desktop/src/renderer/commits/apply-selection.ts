import type { TransferSelection } from "../changes/composition"
import type { ColumnInspection } from "../inspection/inspection"

/**
 * What Apply changes moves into the edited commit, by ordinary composition's selection rules: the lines chosen
 * in one diff, otherwise the chosen files, otherwise every Historical Working Change.
 */
export function applySelection(repositoryId: string, path: string, inspected: ColumnInspection | undefined, selectedRemote?: string): TransferSelection {
    let common = { repositoryId, selectedRemote, source: { kind: "working" as const, worktreePath: path } }
    let lines = Object.values(inspected?.diffs ?? {}).find(diff => diff.group.startsWith("working-") && diff.page && diff.selection?.lineIds.length)
    let chosen = inspected?.selected.filter(id => id.startsWith("working-")) ?? []
    let group = chosen[0]?.slice(0, chosen[0].indexOf(":"))
    if (lines) {
        let { page, selection } = lines as Required<typeof lines>
        return {
            ...common,
            files: [{ path: lines.path, version: page.version, entireFile: page.entireFile, lineIds: selection.lineIds }],
            view: lines.view == "staged" || lines.view == "unstaged" ? lines.view : "combined",
            label: `${selection.lineIds.length} lines in ${lines.path}`,
        }
    } else if (group) {
        return {
            ...common,
            files: chosen.map(id => ({ path: id.slice(group.length + 1) })),
            inventoryVersion: inspected?.files[group]?.inventory?.version,
            view: group == "working-staged" ? "staged" : "unstaged",
            label: chosen.length == 1 ? chosen[0]!.slice(group.length + 1) : `${chosen.length} files`,
        }
    } else {
        return { ...common, inventoryVersion: inspected?.files.working?.inventory?.version, label: "Historical Working Changes" }
    }
}
