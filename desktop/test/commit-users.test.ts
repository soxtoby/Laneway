import type { CommitAuthors, GitHubState, ProviderResult } from "@laneway/shared"
import { describe, expect, test } from "bun:test"
import { createCommitUsers } from "../src/renderer/pull-requests/commit-users"
import type { GitHubSnapshot } from "../src/renderer/pull-requests/github"
import type { PullRequestsSnapshot } from "../src/renderer/pull-requests/pull-requests"

describe("commit users", () => {
    test("asks about one commit for each author, a pushed one where there is one, and gives every commit of theirs the user GitHub names", async () => {
        let { sut, asked } = scenario({ [id("a")]: hubot, [id("c")]: null })
        let seen = 0
        sut.subscribe(() => seen++)

        // GitHub holds a pushed commit itself, so it is asked about ahead of one that wasn't.
        sut.ask("repo", "origin", { ...commit("d", "Hubot@Example.test"), remote: false })
        sut.ask("repo", "origin", commit("a", "hubot@example.test"))
        sut.ask("repo", "origin", commit("b", "hubot@example.test"))
        sut.ask("repo", "origin", commit("c", "nobody@example.test"))
        // An author with nothing pushed is asked about apart, so their commit is never named to GitHub.
        sut.ask("repo", "origin", { ...commit("e", "local@example.test"), remote: false })
        await settled()

        expect(asked).toEqual([{ repositoryId: "repo", remote: "origin", objectIds: [id("a"), id("c")], unpushed: [id("e")] }])
        expect(sut.user("hubot@example.test")).toEqual(hubot)
        expect(sut.user("nobody@example.test")).toBeUndefined()
        expect(seen).toBe(1)

        // Neither the author GitHub named nor the one it didn't is asked about again.
        sut.ask("repo", "origin", commit("f", "hubot@example.test"))
        sut.ask("repo", "origin", commit("0", "nobody@example.test"))
        await settled()
        expect(asked).toHaveLength(1)
    })

    test("a commit that says nothing of its author gives way to their next", async () => {
        let { sut, asked } = scenario({ [id("b")]: hubot })

        sut.ask("repo", undefined, commit("a", "hubot@example.test"))
        sut.ask("repo", undefined, commit("b", "hubot@example.test"))
        await settled()

        expect(asked.map(request => request.objectIds)).toEqual([[id("a")], [id("b")]])
        expect(sut.user("hubot@example.test")).toEqual(hubot)
    })

    test("waits for a repository whose remote isn't known to be on GitHub, and asks again as another account", async () => {
        let { sut, asked, github, pullRequests } = scenario({ [id("a")]: hubot })
        pullRequests.set("signed-out")
        github.set({ status: "signed-out" })

        sut.ask("repo", "origin", commit("a", "hubot@example.test"))
        await settled()
        expect(asked).toEqual([])

        github.set(signedInAs("octocat"))
        pullRequests.set("ready")
        await settled()
        expect(sut.user("hubot@example.test")).toEqual(hubot)

        // Nothing read as one account shows for another.
        github.set(signedInAs("monalisa"))
        expect(sut.user("hubot@example.test")).toBeUndefined()
        await settled()
        expect(asked).toHaveLength(2)
        expect(sut.user("hubot@example.test")).toEqual(hubot)
    })

    test("a read that fails is asked again the next time the repository's pull requests are read", async () => {
        let { sut, asked, pullRequests, fail } = scenario({ [id("a")]: hubot })
        fail(true)

        sut.ask("repo", "origin", commit("a", "hubot@example.test"))
        await settled()
        expect(sut.user("hubot@example.test")).toBeUndefined()

        fail(false)
        pullRequests.set("ready")
        await settled()
        expect(asked).toHaveLength(2)
        expect(sut.user("hubot@example.test")).toEqual(hubot)
    })
})

let hubot = { login: "hubot", avatarUrl: "https://avatars.example/hubot" }

function id(digit: string) {
    return digit.repeat(40)
}

function commit(digit: string, authorEmail: string) {
    return { objectId: id(digit), authorEmail, remote: true }
}

function signedInAs(login: string): GitHubState {
    return { status: "signed-in", account: { login }, kept: true }
}

/** Lets the answers to everything asked so far arrive, and what they ask in turn. */
async function settled() {
    for (let turn = 0; turn < 10; turn++)
        await Promise.resolve()
}

/** GitHub answering with `authors` for the commits it holds, signed in to a repository whose remote is on GitHub. */
function scenario(authors: CommitAuthors) {
    let asked: { repositoryId: string; remote?: string; objectIds: string[]; unpushed?: string[] }[] = []
    let failing = false
    let store = <T>(snapshot: T) => {
        let listeners = new Set<() => void>()
        return {
            subscribe(listener: () => void) {
                listeners.add(listener)
                return () => void listeners.delete(listener)
            },
            snapshot: () => snapshot,
            publish(next: T) {
                snapshot = next
                listeners.forEach(listener => listener())
            },
        }
    }
    let signIn = store<GitHubSnapshot>({ state: signedInAs("octocat"), offering: false })
    let repository = store<Pick<PullRequestsSnapshot, "status">>({ status: "ready" })
    let sut = createCommitUsers({
        api: {
            commitAuthors: async (repositoryId, { remote, objectIds, unpushed = [] }): Promise<ProviderResult<CommitAuthors>> => {
                asked.push({ repositoryId, remote, objectIds, ...unpushed.length ? { unpushed } : {} })
                objectIds = [...objectIds, ...unpushed]
                if (failing)
                    return { ok: false, error: { code: "failed", message: "Couldn't reach GitHub." } }
                return {
                    ok: true,
                    value: Object.fromEntries(objectIds.filter(objectId => objectId in authors).map(objectId => [objectId, authors[objectId]!])),
                }
            },
        },
        github: signIn,
        pullRequests: { subscribe: repository.subscribe, snapshotFor: () => repository.snapshot() as PullRequestsSnapshot },
    })
    return {
        sut,
        asked,
        fail: (fails: boolean) => failing = fails,
        github: { set: (state: GitHubState) => signIn.publish({ state, offering: false }) },
        pullRequests: { set: (status: PullRequestsSnapshot["status"]) => repository.publish({ status }) },
    }
}
