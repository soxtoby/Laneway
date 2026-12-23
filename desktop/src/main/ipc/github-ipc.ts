import { BranchPullRequestsRequestSchema, CommitAuthorsRequestSchema, PullRequestCommitsRequestSchema, PullRequestListRequestSchema, PullRequestPostSchema } from "@laneway/shared"
import { ipcMain } from "electron"
import type { GitHub } from "../github"
import type { OpenRepositories } from "../repositories"

/** Signing in to GitHub and working with an open repository's pull requests. The token never leaves main. */
export function registerGitHubHandlers(github: GitHub, repositories: OpenRepositories) {
    let remoteName = (value: unknown) => typeof value == "string" && value ? value : undefined

    ipcMain.handle("github:sign-in", () => github.account.beginSignIn())
    ipcMain.handle("github:sign-in-finish", () => github.account.finishSignIn())
    ipcMain.handle("github:sign-in-cancel", () => github.account.cancelSignIn())
    ipcMain.handle("github:sign-out", () => github.account.signOut())
    ipcMain.handle("github:state", () => github.account.state())
    ipcMain.handle("github:dismiss-prompt", () => repositories.setGitHubSettings({ signInPromptDismissed: true }))
    ipcMain.handle("github:panel-width", (_event, width: unknown) => {
        if (typeof width != "number" || !Number.isFinite(width) || width <= 0)
            throw new Error("Invalid Pull Requests Panel width.")
        return repositories.setPullRequestsWidth(width)
    })

    ipcMain.handle("github:repository", async (_event, repositoryId: unknown, remote: unknown) => {
        try {
            return typeof repositoryId == "string" ? await github.repository(repositoryId, remoteName(remote)) : undefined
        } catch {
            // A repository Git can't read has no remote to name.
            return undefined
        }
    })

    ipcMain.handle(
        "github:pull-requests",
        (_event, repositoryId: string, request: unknown) => github.listPullRequests(repositoryId, PullRequestListRequestSchema.parse(request)),
    )

    ipcMain.handle("github:pull-request", (_event, repositoryId: string, remote: unknown, number: unknown) => {
        if (typeof number != "number" || !Number.isSafeInteger(number) || number <= 0)
            throw new Error("Invalid pull request.")
        return github.readPullRequest(repositoryId, remoteName(remote), number)
    })

    ipcMain.handle(
        "github:post",
        (_event, repositoryId: string, request: unknown) => github.postPullRequest(repositoryId, PullRequestPostSchema.parse(request)),
    )

    ipcMain.handle(
        "github:branch-pull-requests",
        (_event, repositoryId: string, request: unknown) => github.branchPullRequests(repositoryId, BranchPullRequestsRequestSchema.parse(request)),
    )

    ipcMain.handle(
        "github:commit-authors",
        (_event, repositoryId: string, request: unknown) => github.commitAuthors(repositoryId, CommitAuthorsRequestSchema.parse(request)),
    )

    ipcMain.handle(
        "github:pull-request-commits",
        (_event, repositoryId: string, request: unknown) => github.pullRequestCommits(repositoryId, PullRequestCommitsRequestSchema.parse(request)),
    )
}
