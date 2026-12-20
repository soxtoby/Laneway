import { findGitLockfileFailure, type GitLockfileFailure } from "@laneway/shared"
import { createContext, useContext, useState } from "react"
import { Link } from "react-aria-components/Link"
import { errorMessage } from "../state/notice"

/** Removes the lockfiles a failure named; absent where nothing can, as for a view tested on its own. */
export let GitLockfileRemoval = createContext<((failure: GitLockfileFailure) => Promise<void>) | undefined>(undefined)

/** A removal of the lockfiles one failure named: under way until it has an outcome. */
interface Removal {
    message: string
    outcome?: string
}

/**
 * An operation's failure. One that Git lockfiles caused asks for them to be removed if no Git command is running, and
 * its "Remove them" removes them.
 */
export function FailureText({ message }: { message: string }) {
    let remove = useContext(GitLockfileRemoval)
    let [removal, setRemoval] = useState<Removal>()
    let failure = remove ? findGitLockfileFailure(message) : undefined
    if (!failure)
        return message

    // A later failure starts again, even in the same place.
    let current = removal?.message == message ? removal : undefined

    async function removeLockfiles() {
        if (!remove || !failure)
            return
        let them = failure.lockfiles.length == 1 ? "it" : "them"
        setRemoval({ message })
        try {
            await remove(failure)
            setRemoval({ message, outcome: `Removed ${them}. Try again.` })
        } catch (error) {
            setRemoval({ message, outcome: `Couldn't remove ${them}: ${errorMessage(error)}` })
        }
    }

    return (
        <>
            {failure.before}
            {current?.outcome ?? (
                <>
                    <Link className="inline-action" isDisabled={current != undefined} onPress={() => void removeLockfiles()}>{failure.remove}</Link>
                    {failure.condition}
                </>
            )}
            {failure.after}
        </>
    )
}
