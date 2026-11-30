import type { CommitChange, TourCommits } from "@laneway/tour/check"

// GitHub, as one signed-in person sees it through the instance's GitHub App: every call carries their token, so the
// App reads only what both it and they can. Nothing here holds a credential of the App's own.
//
// Behaviour relied on, from GitHub's documentation:
// - A user access token reaches only what both the user and the App can:
//   https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app
// - The installations a user can reach, and their permission on each repository in one:
//   https://docs.github.com/en/rest/apps/installations
// - Files come from Git's trees and blobs, which, unlike the contents endpoint, never follow a symlink, and from no
//   comparison, whose list of files stops at 300: https://docs.github.com/en/rest/git/trees,
//   https://docs.github.com/en/rest/git/blobs, https://docs.github.com/en/rest/commits/commits#compare-two-commits

/** GitHub didn't answer as it should, so nothing can be concluded: the caller fails rather than guessing. */
export class GitHubUnavailable extends Error {}

/** The token isn't, or is no longer, a signed-in person's. */
export class GitHubSignedOut extends Error {}

export interface GitHubUser {
    id: number
    login: string
}

export interface PullRequestState {
    state: "open" | "closed"
    merged: boolean
    closedAt?: string
    head: string
    /** Its base branch's commit, from which GitHub diffs it where the two fork. */
    base?: string
}

export interface Installation {
    /** The organization or user the App is installed on. */
    account: string
    /** Where its owner chooses which repositories the App reaches. */
    settingsUrl?: string
    repositories: InstalledRepository[]
}

export interface InstalledRepository {
    id: number
    owner: string
    name: string
    canWrite: boolean
}

let name = /^[A-Za-z0-9_.-]+$/
let sha = /^[0-9a-f]{40}([0-9a-f]{24})?$/

export function repositoryName(owner: string, repo: string) {
    if (!name.test(owner) || !name.test(repo) || repo == "." || repo == "..")
        throw new GitHubUnavailable(`Not a repository: ${owner}/${repo}`)
    return `${owner}/${repo}`
}

export function gitHub(apiUrl: string, token: string, fetcher: typeof fetch = fetch) {
    let request = async (path: string, accept = "application/vnd.github+json") => {
        let response: Response
        try {
            response = await fetcher(`${apiUrl}${path}`, {
                headers: { authorization: `Bearer ${token}`, accept, "x-github-api-version": "2022-11-28", "user-agent": "laneway-tour-web" },
                signal: AbortSignal.timeout(30000),
            })
        } catch (error) {
            throw new GitHubUnavailable(`GitHub couldn't be reached: ${error instanceof Error ? error.message : String(error)}`)
        }
        if (response.status == 401)
            throw new GitHubSignedOut("The GitHub sign-in has expired.")
        return response
    }
    // A missing thing is undefined; any other failure, such as a rate limit, is GitHub unavailable.
    let json = async <T>(path: string, missing = [404]): Promise<T | undefined> => {
        let response = await request(path)
        if (missing.includes(response.status))
            return undefined
        if (!response.ok)
            throw new GitHubUnavailable(`GitHub answered ${response.status} for ${path.split("?")[0]}`)
        return await response.json() as T
    }
    let paged = async function*<T>(path: string, key?: string) {
        for (let page = 1;; page++) {
            let body = await json<T[] | Record<string, T[]>>(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`)
            let items = (key ? (body as Record<string, T[]> | undefined)?.[key] : body as T[] | undefined) ?? []
            yield* items
            if (items.length < 100)
                return
        }
    }
    return {
        async user(): Promise<GitHubUser> {
            let user = await json<GitHubUser>("/user", [])
            return { id: user!.id, login: user!.login }
        },
        /** The repository's ID, if this person can read it through the App; a renamed one is followed. */
        async readableRepository(owner: string, repo: string) {
            let found = await json<{ id: number }>(`/repos/${repositoryName(owner, repo)}`, [403, 404])
            return found?.id
        },
        /**
         * The repository in one of the App's installations this person can reach, with whether they can write to it,
         * or nothing when the App isn't installed on it or they can't reach it.
         */
        async installedRepository(owner: string, repo: string) {
            let full = repositoryName(owner, repo).toLowerCase()
            for await (let installation of paged<{ id: number; account?: { login?: string } }>("/user/installations", "installations")) {
                if (installation.account?.login?.toLowerCase() != owner.toLowerCase())
                    continue
                let repositories = paged<{ id: number; full_name: string; permissions?: { push?: boolean } }>(
                    `/user/installations/${installation.id}/repositories`,
                    "repositories",
                )
                for await (let candidate of repositories) {
                    if (candidate.full_name.toLowerCase() == full)
                        return { id: candidate.id, canWrite: !!candidate.permissions?.push }
                }
            }
            return undefined
        },
        /** Every installation of the App this person can reach, with the repositories they can reach in it. */
        async installations(): Promise<Installation[]> {
            let installations: { id: number; account?: { login?: string }; html_url?: string }[] = []
            for await (let installation of paged<(typeof installations)[number]>("/user/installations", "installations"))
                installations.push(installation)
            return Promise.all(installations.map(async installation => {
                let repositories: InstalledRepository[] = []
                let listed = paged<{ id: number; name: string; owner: { login: string }; permissions?: { push?: boolean } }>(
                    `/user/installations/${installation.id}/repositories`,
                    "repositories",
                )
                for await (let repository of listed) {
                    repositories.push({
                        id: repository.id,
                        owner: repository.owner.login,
                        name: repository.name,
                        canWrite: !!repository.permissions?.push,
                    })
                }
                return {
                    account: installation.account?.login ?? "",
                    ...installation.html_url ? { settingsUrl: installation.html_url } : {},
                    repositories,
                }
            }))
        },
        async pullRequest(owner: string, repo: string, number: number): Promise<PullRequestState | undefined> {
            let pull = await json<
                { state: "open" | "closed"; merged_at: string | null; closed_at: string | null; head: { sha: string }; base?: { sha?: string } }
            >(`/repos/${repositoryName(owner, repo)}/pulls/${number}`)
            return pull && {
                state: pull.state,
                merged: !!pull.merged_at,
                ...pull.closed_at ? { closedAt: pull.closed_at } : {},
                head: pull.head.sha,
                ...pull.base?.sha ? { base: pull.base.sha } : {},
            }
        },
        /** How `head` stands against `base`: GitHub's own comparison, without its capped list of files. */
        async compare(owner: string, repo: string, base: string, head: string) {
            let result = await json<{ status: string; ahead_by: number; merge_base_commit: { sha: string } }>(
                `/repos/${repositoryName(owner, repo)}/compare/${commit(base)}...${commit(head)}?per_page=1`,
                [404, 422],
            )
            return result && { status: result.status, aheadBy: result.ahead_by, mergeBase: result.merge_base_commit.sha }
        },
        commits(owner: string, repo: string): TourCommits {
            return githubCommits(repositoryName(owner, repo), json, request)
        },
    }
}

export type GitHub = ReturnType<typeof gitHub>

function commit(value: string) {
    if (!sha.test(value))
        throw new GitHubUnavailable(`Not a commit: ${value}`)
    return value
}

interface TreeEntry {
    path: string
    mode: string
    type: "blob" | "tree" | "commit"
    sha: string
}

/** A repository's commits on GitHub, read through Git's own objects for a check. */
function githubCommits(
    repository: string,
    json: <T>(path: string, missing?: number[]) => Promise<T | undefined>,
    request: (path: string, accept?: string) => Promise<Response>,
): TourCommits {
    let trees = new Map<string, Promise<Map<string, TreeEntry>>>()
    let roots = new Map<string, Promise<string | undefined>>()
    let rootOf = (sha: string) => {
        if (!roots.has(sha))
            roots.set(sha, json<{ tree: { sha: string } }>(`/repos/${repository}/git/commits/${commit(sha)}`, [404, 422]).then(found => found?.tree.sha))
        return roots.get(sha)!
    }
    let tree = (sha: string) => {
        if (!trees.has(sha)) {
            trees.set(
                sha,
                json<{ tree: TreeEntry[]; truncated?: boolean }>(`/repos/${repository}/git/trees/${commit(sha)}`).then(found => {
                    // A folder GitHub lists only in part could hide a file the check must see.
                    if (!found || found.truncated)
                        throw new GitHubUnavailable(`A tree of ${repository} is missing or too big to list`)
                    return new Map(found.tree.map(entry => [entry.path, entry]))
                }),
            )
        }
        return trees.get(sha)!
    }
    let entryAt = async (commitSha: string, path: string) => {
        let at = await rootOf(commitSha)
        let parts = path.split("/")
        for (let [index, part] of parts.entries()) {
            let entry: TreeEntry | undefined = at ? (await tree(at)).get(part) : undefined
            if (!entry || index == parts.length - 1)
                return entry
            at = entry.type == "tree" ? entry.sha : undefined
        }
        return undefined
    }
    // Two trees compared folder by folder, descending only where they differ.
    let differences = async (from: string | undefined, to: string | undefined, prefix: string, into: Map<string, CommitChange>) => {
        let before = from ? await tree(from) : new Map<string, TreeEntry>()
        let after = to ? await tree(to) : new Map<string, TreeEntry>()
        for (let key of new Set([...before.keys(), ...after.keys()])) {
            let old = before.get(key)
            let current = after.get(key)
            if (old && current && old.sha == current.sha && old.mode == current.mode)
                continue
            let path = `${prefix}${key}`
            let oldTree = old?.type == "tree" ? old.sha : undefined
            let newTree = current?.type == "tree" ? current.sha : undefined
            if (oldTree || newTree)
                await differences(oldTree, newTree, `${path}/`, into)
            let oldFile = old && old.type != "tree" ? old : undefined
            let newFile = current && current.type != "tree" ? current : undefined
            if (oldFile || newFile) {
                into.set(path, {
                    status: !oldFile ? "added" : !newFile ? "deleted" : "modified",
                    submodule: oldFile?.type == "commit" || newFile?.type == "commit",
                })
            }
        }
    }
    return {
        async missing(commits) {
            let found = await Promise.all(commits.map(rootOf))
            return commits.filter((_, index) => !found[index])
        },
        async mergeBase(one, other) {
            let result = await json<{ merge_base_commit?: { sha: string } }>(`/repos/${repository}/compare/${commit(one)}...${commit(other)}?per_page=1`, [404])
            return result?.merge_base_commit?.sha
        },
        async changes(from, to) {
            let into = new Map<string, CommitChange>()
            await differences(await rootOf(from), await rootOf(to), "", into)
            return into
        },
        async read(commitSha, path) {
            let entry = await entryAt(commitSha, path)
            if (!entry || entry.type != "blob")
                return undefined
            let response = await request(`/repos/${repository}/git/blobs/${commit(entry.sha)}`, "application/vnd.github.raw+json")
            if (!response.ok)
                throw new GitHubUnavailable(`GitHub answered ${response.status} for a blob of ${repository}`)
            return new Uint8Array(await response.arrayBuffer())
        },
    }
}
