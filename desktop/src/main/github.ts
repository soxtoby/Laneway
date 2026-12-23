import { redactGitText, type RepositoryGit } from "@laneway/git"
import type { BranchPullRequestsRequest, CommitAuthors, CommitAuthorsRequest, ProviderRepository, ProviderResult, PullRequestCommits, PullRequestCommitsRequest, PullRequestDetails, PullRequestListRequest, PullRequestPage, PullRequestPost, PullRequestSummary } from "@laneway/shared"
import { webRepository } from "../tour/remote"
import { type GitHubAccount, githubClientId, type GitHubEndpoints } from "./github-account"
import { branchPullRequests, commitAuthors, GitHubError, type GitHubFetch, type GitHubQuery, graphql, listPullRequests, postPullRequest, readPullRequest } from "./github-api"

/** GitHub itself, unless a development run names a stand-in for it, as the tests do. A packaged Laneway only asks GitHub. */
export function githubEndpoints(packaged: boolean, environment: NodeJS.ProcessEnv): GitHubEndpoints {
    let named = packaged ? {} : environment
    return {
        web: named.LANEWAY_GITHUB_URL ?? "https://github.com",
        api: named.LANEWAY_GITHUB_API_URL ?? "https://api.github.com",
        clientId: named.LANEWAY_GITHUB_CLIENT_ID ?? githubClientId,
    }
}

/** A repository on GitHub, from a remote's URL; nothing for a remote on another host. */
export function providerRepository(remoteUrl: string | undefined): ProviderRepository | undefined {
    let url = webRepository(remoteUrl)
    let [owner, name] = url?.split("/").slice(-2) ?? []
    return url && owner && name ? { provider: "github", owner, name, url } : undefined
}

/** The Provider Overlay works as the signed-in user on a repository one of the open repository's remotes names. */
export class GitHub {
    constructor(
        readonly account: GitHubAccount,
        private readonly repositories: { worktreeRepository(repositoryId: string): RepositoryGit },
        private readonly fetch: GitHubFetch,
    ) {}

    /** The repository on GitHub that a remote, or else `origin`, or else its only remote, names. */
    async repository(repositoryId: string, requested?: string): Promise<ProviderRepository | undefined> {
        let git = this.repositories.worktreeRepository(repositoryId)
        let remote = await configuredRemote(git, requested)
        if (!remote)
            return undefined
        let url = await git.run(git.descriptor.mainWorktree, ["remote", "get-url", "--", remote])
        return url.exitCode == 0 ? providerRepository(url.stdout.toString().trim()) : undefined
    }

    listPullRequests(repositoryId: string, request: PullRequestListRequest): Promise<ProviderResult<PullRequestPage>> {
        return this.ask(repositoryId, request.remote, (query, repository) => listPullRequests(query, repository, request))
    }

    readPullRequest(repositoryId: string, remote: string | undefined, number: number): Promise<ProviderResult<PullRequestDetails>> {
        return this.ask(repositoryId, remote, (query, repository) => readPullRequest(query, repository, number))
    }

    postPullRequest(repositoryId: string, request: PullRequestPost): Promise<ProviderResult<void>> {
        return this.ask(repositoryId, request.remote, (query, repository) => postPullRequest(query, repository, request), request.login)
    }

    branchPullRequests(repositoryId: string, request: BranchPullRequestsRequest): Promise<ProviderResult<Record<string, PullRequestSummary>>> {
        return this.ask(repositoryId, request.remote, (query, repository) => branchPullRequests(query, repository, request.branches))
    }

    /**
     * Who on GitHub wrote each commit. GitHub tells an author from a commit it holds, so a commit that was never
     * pushed is answered for by one its author did push, the latest the remote's branches reach.
     */
    async commitAuthors(repositoryId: string, request: CommitAuthorsRequest): Promise<ProviderResult<CommitAuthors>> {
        let read = (objectIds: string[]) => this.ask(repositoryId, request.remote, (query, repository) => commitAuthors(query, repository, objectIds))
        let held = await read(request.objectIds)
        let unheld = held.ok ? [...request.unpushed ?? [], ...request.objectIds.filter(objectId => !(objectId in held.value))] : []
        if (!held.ok || !unheld.length)
            return held
        let pushed = await this.pushedBySameAuthor(repositoryId, request.remote, unheld).catch(() => new Map<string, string>())
        let authors = pushed.size ? await read([...new Set(pushed.values())]) : undefined
        if (!authors?.ok)
            return held
        for (let [objectId, standIn] of pushed) {
            if (standIn in authors.value)
                held.value[objectId] = authors.value[standIn]!
        }
        return held
    }

    /** For each commit, a commit its author wrote that the remote's branches reach, where there is one. */
    private async pushedBySameAuthor(repositoryId: string, requested: string | undefined, objectIds: string[]) {
        let found = new Map<string, string>()
        let git = this.repositories.worktreeRepository(repositoryId)
        let main = git.descriptor.mainWorktree
        let remote = await configuredRemote(git, requested)
        let listed = remote ? await git.run(main, ["log", "--no-walk=unsorted", "--ignore-missing", "--format=%H %aE", ...objectIds, "--"]) : undefined
        if (!remote || !listed || listed.exitCode != 0)
            return found
        let emails = new Map<string, string[]>()
        for (let line of listed.stdout.toString().split("\n")) {
            let [objectId, email] = line.trim().split(" ")
            if (objectId && email)
                emails.set(email.toLowerCase(), [...emails.get(email.toLowerCase()) ?? [], objectId])
        }
        for (let [email, commits] of emails) {
            // The whole address, as an author line holds it between its brackets.
            let latest = await git.run(main, [
                "log",
                "-1",
                "--format=%H",
                "--fixed-strings",
                "--regexp-ignore-case",
                `--author=<${email}>`,
                `--remotes=${remote}`,
                "--",
            ])
            let standIn = latest.exitCode == 0 ? latest.stdout.toString().trim() : ""
            if (standIn)
                commits.forEach(objectId => found.set(objectId, standIn))
        }
        return found
    }

    /**
     * The commits a pull request's diff runs between, fetching its head, and its base's commit, from the remote when
     * the repository lacks them. They're fetched without a ref, so the repository's branches stay as they are.
     */
    async pullRequestCommits(repositoryId: string, request: PullRequestCommitsRequest): Promise<ProviderResult<PullRequestCommits>> {
        try {
            let git = this.repositories.worktreeRepository(repositoryId)
            let main = git.descriptor.mainWorktree
            let has = async (objectId: string) => (await git.run(main, ["cat-file", "-e", `${objectId}^{commit}`])).exitCode == 0
            let remote = await configuredRemote(git, request.remote)
            if (!remote)
                return { ok: false, error: { code: "no-repository", message: "This repository has no remote to fetch the pull request from." } }
            // Nobody may be there to answer a prompt, as when a column opens with Laneway, so Git fails instead of asking.
            let ownSsh = process.env.GIT_SSH_COMMAND || process.env.GIT_SSH || (await git.run(main, ["config", "core.sshCommand"])).exitCode == 0
            let env = { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", ...(ownSsh ? {} : { GIT_SSH_COMMAND: "ssh -o BatchMode=yes" }) }
            let fetch = (ref: string) =>
                git.run(main, ["fetch", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", "--", remote, ref], undefined, env)
            let failure: string | undefined
            if (!await has(request.headObjectId)) {
                let fetched = await fetch(`refs/pull/${request.number}/head`)
                // The pull request may have moved on since it was read, and its head then is another commit.
                if (!await has(request.headObjectId))
                    fetched = await fetch(request.headObjectId)
                failure = fetched.exitCode ? redactGitText(fetched.stderr.toString()).trim() : undefined
            }
            if (!await has(request.baseObjectId)) {
                let fetched = await fetch(request.baseObjectId)
                failure ??= fetched.exitCode ? redactGitText(fetched.stderr.toString()).trim() : undefined
            }
            if (!await has(request.headObjectId) || !await has(request.baseObjectId)) {
                let reason = failure ? `: ${failure}` : "."
                return { ok: false, error: { code: "failed", message: `Couldn't fetch pull request #${request.number}'s commits from ${remote}${reason}` } }
            }
            let fork = await git.run(main, ["merge-base", request.baseObjectId, request.headObjectId])
            // Histories with nothing in common compare whole.
            let fromObjectId = fork.exitCode == 0 ? fork.stdout.toString().trim() : request.baseObjectId
            return { ok: true, value: { fromObjectId, toObjectId: request.headObjectId } }
        } catch (error) {
            return { ok: false, error: { code: "failed", message: error instanceof Error ? error.message : String(error) } }
        }
    }

    /**
     * Downloads a picture as anyone would, except one attached to a comment or description: GitHub keeps those on its
     * own site, and shows one from a private repository only to someone who can read it. Asked as the signed-in user,
     * GitHub answers with an address that serves the picture for a few minutes, which is then asked for without the
     * token: that goes to GitHub alone.
     */
    async fetchPicture(url: string, init: RequestInit): Promise<Response> {
        let token = isAttachment(url, this.account.web) ? await this.account.token() : undefined
        if (token) {
            let answer = await this.fetch(url, { signal: init.signal, redirect: "manual", headers: { authorization: `Bearer ${token}` } })
            await answer.body?.cancel()
            let sentTo = answer.status >= 300 && answer.status < 400 ? URL.parse(answer.headers.get("location") ?? "", url) : null
            if (sentTo?.protocol == "https:" || sentTo?.protocol == "http:")
                return this.fetch(sentTo.href, init)
        }
        return this.fetch(url, init)
    }

    private async ask<T>(
        repositoryId: string,
        remote: string | undefined,
        run: (query: GitHubQuery, repository: ProviderRepository) => Promise<T>,
        login?: string,
    ): Promise<ProviderResult<T>> {
        if (!await this.account.token())
            return { ok: false, error: { code: "signed-out", message: "Sign in to GitHub in Settings." } }
        try {
            let repository = await this.repository(repositoryId, remote)
            if (!repository)
                return { ok: false, error: { code: "no-repository", message: "This repository's remote isn't on GitHub." } }
            let query: GitHubQuery = (text, variables) =>
                this.account.withToken((token, account) => {
                    if (login && login != account.login)
                        throw new GitHubError("failed", "The GitHub account changed. Reopen the pull request.")
                    return graphql(this.fetch, this.account.api, token, text, variables)
                })
            return { ok: true, value: await run(query, repository) }
        } catch (error) {
            let code = error instanceof GitHubError ? error.code : "failed"
            return { ok: false, error: { code, message: error instanceof Error ? error.message : String(error) } }
        }
    }
}

/** Whether an address is a picture or file attached on GitHub's own site, the only addresses asked for with the token besides its API. */
export function isAttachment(url: string, web: string) {
    let address = URL.parse(url)
    return address != null && address.origin == URL.parse(web)?.origin && address.pathname.startsWith("/user-attachments/assets/")
}

/** One of the repository's own remotes: the one asked for, or else `origin`, or else its only one. Git fetches from nothing else. */
async function configuredRemote(git: RepositoryGit, requested?: string) {
    let remotes = (await git.command(git.descriptor.mainWorktree, ["remote"])).toString().split("\n").map(name => name.trim()).filter(Boolean)
    if (requested)
        return remotes.includes(requested) ? requested : undefined
    return remotes.includes("origin") ? "origin" : remotes.length == 1 ? remotes[0] : undefined
}
