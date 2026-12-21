import type { BranchHistoryCommit, ProviderUser } from "@laneway/shared"
import type { GitHub } from "./github"
import type { PullRequests } from "./pull-requests"

type Api = Pick<Window["laneway"], "commitAuthors">

/**
 * Who on GitHub wrote the commits Laneway shows. GitHub tells a commit's author from its email, so one commit of an
 * author's says who wrote them all, and no email is sent anywhere.
 */
export interface CommitUsers {
    subscribe(listener: () => void): () => void
    /** GitHub's user for an author's email, once one of their commits was asked about and GitHub knew whose it was. */
    user(email: string): ProviderUser | undefined
    /** Finds out who wrote a commit, unless its author has been asked about already. */
    ask(repositoryId: string, remote: string | undefined, commit: Pick<BranchHistoryCommit, "objectId" | "authorEmail" | "remote">): void
    dispose(): void
}

interface Options {
    api: Api
    github: Pick<GitHub, "subscribe" | "snapshot">
    /** Says whether a repository's remote is on GitHub and can be asked, and when that changes. */
    pullRequests: Pick<PullRequests, "subscribe" | "snapshotFor">
}

interface Wanted {
    repositoryId: string
    remote?: string
    /** Each author's commits to ask about, by email, pushed ones first: the next is asked about when the one before says nothing. */
    commits: Map<string, Candidate[]>
}

interface Candidate {
    objectId: string
    /** It was pushed, so GitHub holds it; one that wasn't is never named to GitHub, and another of its author's answers for it. */
    pushed: boolean
}

// What one request to the main process takes.
let limit = 100
// An author nothing is learned of from one commit, having pushed nothing GitHub holds, gets a few tries.
let tries = 3

export function createCommitUsers({ api, github, pullRequests }: Options): CommitUsers {
    // Authors by email, in lower case: `null` for one GitHub knows no user for, who isn't asked about again.
    let users = new Map<string, ProviderUser | null>()
    // The commits shown, which are asked about again as another account.
    let wanted = new Map<string, Wanted>()
    // The commits this account has asked about, and the authors it is waiting to hear of.
    let asked = new Set<string>()
    let pending = new Set<string>()
    let listeners = new Set<() => void>()
    let scheduled = false
    let account = signedInAs()

    function signedInAs() {
        let { state } = github.snapshot()
        return state.status == "signed-in" ? state.account.login : undefined
    }

    // The rows of a Commit Trail ask one after another as they draw, and are answered together.
    function schedule() {
        if (scheduled)
            return
        scheduled = true
        queueMicrotask(() => {
            scheduled = false
            for (let group of wanted.values()) {
                if (pullRequests.snapshotFor(group.repositoryId)?.status != "ready")
                    continue
                let commits = [...group.commits].flatMap(([email, candidates]) => {
                    let next = users.has(email) || pending.has(email) ? undefined : candidates.find(candidate => !asked.has(candidate.objectId))
                    return next ? [[email, next] as const] : []
                })
                for (let start = 0; start < commits.length; start += limit)
                    void read(group, commits.slice(start, start + limit))
            }
        })
    }

    async function read({ repositoryId, remote }: Wanted, commits: (readonly [email: string, commit: Candidate])[]) {
        let from = account
        for (let [email, { objectId }] of commits) {
            asked.add(objectId)
            pending.add(email)
        }
        let objectIds = (pushed: boolean) => commits.flatMap(([, commit]) => commit.pushed == pushed ? [commit.objectId] : [])
        let result = await api.commitAuthors(repositoryId, { remote, objectIds: objectIds(true), unpushed: objectIds(false) }).catch(() => undefined)
        if (account != from)
            return
        for (let [email, { objectId }] of commits) {
            pending.delete(email)
            let user = result?.ok ? result.value[objectId] : undefined
            // A commit that says nothing of its author, who has pushed nothing GitHub holds, gives way to their next.
            if (user !== undefined)
                users.set(email, user)
            // After a failure the commits wait to be asked about again, the next time anything is read.
            if (!result?.ok)
                asked.delete(objectId)
        }
        if (result?.ok) {
            listeners.forEach(listener => listener())
            schedule()
        }
    }

    let stops = [
        pullRequests.subscribe(schedule),
        github.subscribe(() => {
            if (signedInAs() == account)
                return
            // Who an account can see isn't who another can, and nothing shows once signed out.
            account = signedInAs()
            users.clear()
            asked.clear()
            pending.clear()
            listeners.forEach(listener => listener())
            schedule()
        }),
    ]

    return {
        subscribe(listener) {
            listeners.add(listener)
            return () => {
                listeners.delete(listener)
            }
        },

        user: email => users.get(email.toLowerCase()) ?? undefined,

        ask(repositoryId, remote, commit) {
            let email = commit.authorEmail.toLowerCase()
            let key = JSON.stringify([repositoryId, remote])
            let group: Wanted = wanted.get(key) ?? { repositoryId, remote, commits: new Map() }
            wanted.set(key, group)
            let candidates = group.commits.get(email) ?? []
            let candidate = { objectId: commit.objectId, pushed: commit.remote == true }
            let ahead = candidates.filter(other => other.pushed)
            let behind = candidates.filter(other => !other.pushed)
            // A pushed commit comes ahead of the ones that weren't, and takes the place of one once there are enough.
            if (candidates.some(other => other.objectId == candidate.objectId) || candidates.length >= tries && !(candidate.pushed && behind.length))
                return
            group.commits.set(email, (candidate.pushed ? [...ahead, candidate, ...behind] : [...candidates, candidate]).slice(0, tries))
            if (!users.has(email))
                schedule()
        },

        dispose() {
            for (let stop of stops)
                stop()
            listeners.clear()
            wanted.clear()
        },
    }
}
