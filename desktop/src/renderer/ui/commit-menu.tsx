import type { BranchHistoryCommit } from "@laneway/shared"
import { copyText } from "./file-paths"
import { MenuItem } from "./kit/Menu"

/** What a merge commit's menu calls one of its parents. */
export function parentLabel(commit: BranchHistoryCommit, parent: string, index: number) {
    let subject = commit.parentSubjects?.[parent]
    return subject ? `Parent ${index + 1} · ${subject}` : `Parent ${index + 1}`
}

/** Copy the exact identity or the full message from a commit menu. */
export function CommitCopyItems({ commit }: { commit: Pick<BranchHistoryCommit, "objectId" | "subject" | "body"> }) {
    return (
        <>
            <MenuItem onAction={() => void copyText(commit.objectId)}>Copy commit hash</MenuItem>
            <MenuItem onAction={() => void copyText(commitMessage(commit))}>Copy commit message</MenuItem>
        </>
    )
}

/** The commit's whole message: its subject, then its body after a blank line. */
export function commitMessage(commit: Pick<BranchHistoryCommit, "subject" | "body">) {
    return commit.body ? `${commit.subject}\n\n${commit.body}` : commit.subject
}
