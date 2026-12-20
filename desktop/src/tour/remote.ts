// Where a repository's files and pull requests are on the web, from its remote's URL. Only GitHub's pages are known;
// any other host gives no links rather than wrong ones.

/** The repository's page, such as `https://github.com/owner/name`, or nothing for a remote on another host. */
export function webRepository(remote: string | undefined) {
    let match = remote?.trim().match(/^(?:https:\/\/(?:[^@/]+@)?|ssh:\/\/(?:[^@/]+@)?|git@)github\.com(?::\d+)?[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i)
    return match ? `https://github.com/${match[1]}/${match[2]}` : undefined
}

/** A file's page at a commit. */
export function fileUrl(repository: string | undefined, commit: string, path: string) {
    return repository && `${repository}/blob/${commit}/${path.split("/").map(encodeURIComponent).join("/")}`
}

export function pullRequestUrl(repository: string | undefined, number: number) {
    return repository && `${repository}/pull/${number}`
}
