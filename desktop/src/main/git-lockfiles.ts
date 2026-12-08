import { normalize } from "@laneway/git"
import { isBlockingGitLockfile } from "@laneway/shared"
import { rm } from "node:fs/promises"
import { resolve } from "node:path"

/**
 * Removes lockfiles a failure named, which the user judged left behind. Only lockfiles that could stop a Laneway
 * Operation go, and only from an open repository's Git directory; one already gone is no failure.
 */
export async function removeGitLockfiles(openDirectories: string[], gitDirectory: string, lockfiles: string[]) {
    let directory = openDirectories.find(open => normalize(open) == normalize(gitDirectory))
    if (!directory)
        throw new Error(`${gitDirectory} isn't the Git directory of an open repository.`)
    let refused = lockfiles.find(path => !isBlockingGitLockfile(path))
    if (refused != undefined)
        throw new Error(`${refused} isn't a Git lockfile Laneway removes.`)

    await Promise.all(lockfiles.map(path => rm(resolve(directory, path), { force: true })))
}
