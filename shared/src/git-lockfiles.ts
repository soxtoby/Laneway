/**
 * Where Git keeps the lockfiles of what a Laneway Operation changes: branches, tags, the stash and Laneway's own refs,
 * their reflogs, each linked worktree's HEAD and index, and the repository's HEAD, index, configuration and packed refs.
 * A lock on anything else, such as a remote-tracking ref another tool's fetch is updating, can't get in an operation's way.
 */
export let blockingGitLockfiles = {
    files: [
        "config.lock",
        "gc.log.lock",
        "HEAD.lock",
        "index.lock",
        "packed-refs.lock",
        "shallow.lock",
        "refs/stash.lock",
        "logs/HEAD.lock",
        "logs/refs/stash.lock",
    ],
    directories: ["refs/heads", "refs/tags", "refs/laneway", "logs/refs/heads", "logs/refs/tags", "logs/refs/laneway", "worktrees"],
}

export interface GitLockfile {
    /** Its path in the repository's Git directory, with forward slashes. */
    path: string
    ageMs: number
}

/** A failure Git lockfiles caused, found in the text that reports it, which may say more around it. */
export interface GitLockfileFailure {
    gitDirectory: string
    /** The lockfiles' paths in the Git directory. */
    lockfiles: string[]
    /** The text before the failure's last sentence, which asks for the lockfiles to be removed. */
    before: string
    /** That sentence's request, "Remove them", followed by its `condition`. */
    remove: string
    condition: string
    after: string
}

export type GitLockfileRemovalResult = { ok: true } | { ok: false; error: { message: string } }

let failurePattern =
    /(?:A Git lockfile in (.+?) prevents|Git lockfiles in (.+?) prevent) the Laneway Operation: (.+?)\. (Remove (?:it|them))( if no Git command is running\.)/
let lockfilePattern = /(.+?) \((?:under a minute|\d+ (?:minute|hour|day)s?) old\)(?:, |$)/g

/** Whether a path in a Git directory is a lockfile that can stop a Laneway Operation, and so one Laneway may remove. */
export function isBlockingGitLockfile(path: string) {
    let parts = path.split("/")
    return path.endsWith(".lock")
        && parts.every(part => part != "" && part != "." && part != ".." && !part.includes("\\"))
        && (blockingGitLockfiles.files.includes(path) || blockingGitLockfiles.directories.some(directory => path.startsWith(`${directory}/`)))
}

/** Why Git lockfiles stop a Laneway Operation, naming each with its age so the user can tell one left behind. */
export function gitLockfileMessage(gitDirectory: string, lockfiles: GitLockfile[]) {
    let listed = lockfiles.map(lockfile => `${lockfile.path} (${describeAge(lockfile.ageMs)})`).join(", ")
    return lockfiles.length == 1
        ? `A Git lockfile in ${gitDirectory} prevents the Laneway Operation: ${listed}. Remove it if no Git command is running.`
        : `Git lockfiles in ${gitDirectory} prevent the Laneway Operation: ${listed}. Remove them if no Git command is running.`
}

/** Finds the failure `gitLockfileMessage` reported in text that may say more around it. */
export function findGitLockfileFailure(text: string): GitLockfileFailure | undefined {
    let match = failurePattern.exec(text)
    if (!match)
        return undefined

    let [found, singleDirectory, directory, listed, remove, condition] = match
    let items = [...listed.matchAll(lockfilePattern)]
    let end = match.index + found.length
    let sentenceStart = end - remove.length - condition.length
    return items.map(item => item[0]).join("") == listed
        ? {
            gitDirectory: singleDirectory ?? directory,
            lockfiles: items.map(item => item[1]),
            before: text.slice(0, sentenceStart),
            remove,
            condition,
            after: text.slice(end),
        }
        : undefined
}

function describeAge(ageMs: number) {
    let minutes = Math.floor(ageMs / 60_000)
    let hours = Math.floor(minutes / 60)
    let days = Math.floor(hours / 24)
    return minutes < 1
        ? "under a minute old"
        : minutes < 60
        ? count(minutes, "minute")
        : hours < 24
        ? count(hours, "hour")
        : count(days, "day")
}

function count(amount: number, unit: string) {
    return `${amount} ${unit}${amount == 1 ? "" : "s"} old`
}
