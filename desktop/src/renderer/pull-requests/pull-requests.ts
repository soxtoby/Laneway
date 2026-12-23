import type { BranchGraph, BranchGraphBranchNode, BranchPullRequestsRequest, ProviderError, ProviderRepository, ProviderResult, PullRequestAuthorFilter, PullRequestDetails, PullRequestStateFilter, PullRequestSummary } from "@laneway/shared"
import { errorMessage, type Notice } from "../state/notice"
import { sharedSnapshot } from "../state/shared-snapshot"
import { createStore, type RepositoryStore } from "../state/store"
import { type BackgroundFetchEnvironment, windowEnvironment } from "../sync/background-fetch"
import type { BranchWorkspace } from "../workspace/branch-workspace"
import type { GitHub } from "./github"
import { createReview, type Review, reviewRevision } from "./review"

type Api = Pick<
    Window["laneway"],
    "providerRepository" | "listPullRequests" | "readPullRequest" | "postPullRequest" | "branchPullRequests" | "pullRequestCommits"
>

/** The Pull Requests Panel: its filters, and the pull requests they match. */
export interface PullRequestsPanelView {
    shown: boolean
    author: PullRequestAuthorFilter
    state: PullRequestStateFilter
    query: string
    /** The matching pull requests read so far; absent until the first read settles. */
    pullRequests?: PullRequestSummary[]
    /** How many match in all. */
    total: number
    /** More match than are listed. */
    more: boolean
    loading: boolean
    error?: string
}

/** What an open Pull Request Column shows of its pull request. */
export interface OpenPullRequest {
    details?: PullRequestDetails
    review?: Review
    /** The actual comparison for this revision, once both commits are available. */
    revision?: string
    loading: boolean
    error?: ProviderError
    /** Why the commits its diff runs between couldn't be fetched, so its files may be missing or out of date. */
    filesError?: string
    /** The review threads its diffs show whole, by ID; the others show as a line each. */
    expanded: string[]
    /** The review thread last gone to, which the next and the previous are counted from. */
    current?: string
}

export interface PullRequestsSnapshot {
    /**
     * Whether the repository's pull requests can be read: `reading` until its remote is looked at, `elsewhere` for a
     * remote that isn't on GitHub, and `signed-out` for one that is while Laneway isn't signed in.
     */
    status: "reading" | "elsewhere" | "signed-out" | "ready"
    /** The repository on GitHub that its selected remote names. */
    provider?: ProviderRepository
    panel: PullRequestsPanelView
    /** The pull request of each branch that has one, by the branch's name on its remote. */
    branches: Record<string, PullRequestSummary>
    /** Each open Pull Request Column's pull request, by number. */
    open: Record<number, OpenPullRequest>
}

/** A repository's Provider Overlay: the pull requests its provider holds, for the panel, the Branch Graph, and columns. */
export interface PullRequests extends RepositoryStore<PullRequestsSnapshot> {
    /** Shows or hides the active repository's Pull Requests Panel. */
    togglePanel(): void
    setAuthor(author: PullRequestAuthorFilter): void
    setState(state: PullRequestStateFilter): void
    /** Narrows the list to pull requests matching the text, once typing pauses. */
    setQuery(query: string): void
    /** Lists the next pull requests that match. */
    loadMore(): void
    /** Reads everything the active repository shows of its pull requests again. */
    refresh(): void
    /** Opens a pull request's Pull Request Column beside `sourceId`, or after the last column. */
    open(pullRequest: { number: number; title: string }, sourceId?: string): void
    /** Reads an open pull request again after it failed. */
    retry(number: number): void
    /** Shows a review thread of an open pull request whole in its diff, or folds it to a line. */
    expandThread(number: number, id: string, expanded: boolean): void
    /** Shows a review thread whole, as going to it does, and counts the next and the previous from it. */
    readThread(number: number, id: string): void
    dispose(): void
}

interface PullRequestsOptions {
    api: Api
    notify(notice: Notice): void
    columns: Pick<BranchWorkspace, "subscribe" | "snapshot" | "openPullRequest" | "resolvePullRequest">
    github: Pick<GitHub, "subscribe" | "snapshot" | "offerSignIn" | "refresh">
    environment?: BackgroundFetchEnvironment
}

interface RepositoryPullRequests {
    /** The remote the provider was read for; `null` once read with none selected. */
    remote?: string | null
    providerRead: boolean
    provider?: ProviderRepository
    panel: PullRequestsPanelView
    /** Where the next page of the list starts. */
    next?: string
    /** More pull requests were listed after the first ones, which reading those again would drop. */
    extended: boolean
    /** Counts list reads, so only the latest one's answer shows. */
    listing: number
    branches: Record<string, PullRequestSummary>
    /** The branches last asked about, which another read waits for a change in. */
    branchesKey?: string
    open: Record<number, OpenPullRequest>
    /** Only the latest read may replace a conversation, in particular after a post. */
    reads: Record<number, symbol>
    reviews: Map<string, Review>
    /** When everything was last read, in milliseconds since the epoch. */
    readAt: number
}

// While the window is in use, what shows is read again every five minutes; returning to the window reads at once
// unless the last read is under a minute old.
let interval = 5 * 60_000
let fresh = 60_000
let typingPause = 300
// The provider is asked about at most this many branches, which is what one request to the main process takes.
let branchLimit = 500

let closedPanel: PullRequestsPanelView = { shown: false, author: "others", state: "open", query: "", total: 0, more: false, loading: false }
let inactive: PullRequestsSnapshot = { status: "reading", panel: closedPanel, branches: {}, open: {} }

export function createPullRequests({ api, columns, github, notify, environment = windowEnvironment() }: PullRequestsOptions): PullRequests {
    let store = createStore<PullRequestsSnapshot>(inactive)
    let states = new Map<string, RepositoryPullRequests>()
    let published = new Map<string, PullRequestsSnapshot>()
    let activeId: string | undefined
    let typing: ReturnType<typeof setTimeout> | undefined
    let login = () => {
        let { state } = github.snapshot()
        return state.status == "signed-in" ? state.account.login : undefined
    }
    let signedIn = () => !!login()
    let lastLogin = login()

    function stateFor(repositoryId: string) {
        let state = states.get(repositoryId)
        if (!state) {
            state = {
                providerRead: false,
                panel: { ...closedPanel },
                extended: false,
                listing: 0,
                branches: {},
                open: {},
                reads: {},
                reviews: new Map(),
                readAt: 0,
            }
            states.set(repositoryId, state)
        }
        return state
    }

    function publish() {
        let state = activeId ? states.get(activeId) : undefined
        if (!activeId || !state) {
            if (store.snapshot() != inactive)
                store.publish(inactive)
            return
        }
        let snapshot = sharedSnapshot<PullRequestsSnapshot>(published.get(activeId), {
            status: !state.providerRead ? "reading" : !state.provider ? "elsewhere" : signedIn() ? "ready" : "signed-out",
            provider: state.provider,
            panel: state.panel,
            branches: state.branches,
            // Its entries are replaced in place, so a snapshot holding it would change with it and never look changed.
            open: { ...state.open },
        })
        published.set(activeId, snapshot)
        if (store.snapshot() != snapshot)
            store.publish(snapshot)
    }

    // Reads whatever the active repository shows that hasn't been read: its provider, its branches' pull requests,
    // the open Pull Request Columns', and the panel's list.
    function sync() {
        let { repositoryId, graph, columns: views } = columns.snapshot()
        activeId = repositoryId
        let state = repositoryId ? stateFor(repositoryId) : undefined
        if (!repositoryId || !state || !graph)
            return publish()

        let remote = graph.selectedRemote ?? null
        if (state.remote !== remote) {
            resetReads(state)
            state.remote = remote
            state.provider = undefined
            state.providerRead = remote == null
            if (remote != null)
                void readProvider(repositoryId, state, remote)
        }
        if (state.provider && !signedIn())
            github.offerSignIn()
        if (state.provider && signedIn()) {
            let numbers = views.flatMap(view => view.kind == "pull-request" ? [view.number] : [])
            for (let number of Object.keys(state.open).map(Number)) {
                if (!numbers.includes(number)) {
                    let entry = state.open[number]
                    let review = entry?.review?.snapshot()
                    if (entry?.details && !review?.drafts.length && !review?.summary && !review?.replies.size)
                        state.reviews.delete(entry.details.id)
                    delete state.open[number]
                    delete state.reads[number]
                }
            }
            for (let number of numbers) {
                if (!state.open[number]) {
                    state.open[number] = { loading: true, expanded: [] }
                    void readPullRequest(repositoryId, state, number)
                }
            }
            let request = branchesRequest(graph)
            let key = JSON.stringify(request)
            if (state.branchesKey != key) {
                state.branchesKey = key
                void readBranches(repositoryId, state, request)
            }
            if (state.panel.shown && !state.panel.pullRequests && !state.panel.loading && !state.panel.error)
                void list(repositoryId, state)
            state.readAt ||= environment.now()
        }
        publish()
    }

    async function readProvider(repositoryId: string, state: RepositoryPullRequests, remote: string) {
        let provider = await api.providerRepository(repositoryId, remote).catch(() => undefined)
        if (state.remote !== remote)
            return
        state.provider = provider
        state.providerRead = true
        if (repositoryId == activeId)
            sync()
    }

    async function readBranches(repositoryId: string, state: RepositoryPullRequests, branches: BranchPullRequestsRequest["branches"]) {
        if (!branches.length) {
            state.branches = {}
            return shown(repositoryId)
        }
        let result = await api.branchPullRequests(repositoryId, { remote: state.remote ?? undefined, branches }).catch(failure)
        if (!result.ok) {
            // The next change to the branches, or the next refresh, asks again.
            state.branchesKey = undefined
            return rejected(result.error)
        }
        state.branches = result.value
        if (repositoryId == activeId)
            publish()
    }

    function reviewFor(repositoryId: string, state: RepositoryPullRequests, details: PullRequestDetails) {
        let existing = state.reviews.get(details.id)
        if (existing)
            return existing
        let { number, id } = details
        let reviewer = login()!
        let review = createReview(reviewer, async post => {
            if (!state.remote || state.open[number]?.review != review)
                return "Reopen the pull request before posting."
            let result = await api.postPullRequest(repositoryId, { remote: state.remote, number, id, login: reviewer, post }).catch(failure)
            if (!result.ok) {
                rejected(result.error)
                return result.error.message
            }
            if (state.open[number]?.review == review) {
                let sent = post.kind == "review" ? "Review submitted" : post.kind == "reply" || post.replyTo ? "Reply posted" : "Comment posted"
                notify({ code: "github.posted", message: `${sent} on #${number}.`, transient: true })
                void readPullRequest(repositoryId, state, number)
            }
        })
        state.reviews.set(id, review)
        return review
    }

    async function readPullRequest(repositoryId: string, state: RepositoryPullRequests, number: number) {
        let read = state.reads[number] = Symbol()
        let remote = state.remote ?? undefined
        let result = await api.readPullRequest(repositoryId, remote, number).catch(failure)
        let entry = state.open[number]
        if (!entry || state.reads[number] != read)
            return
        if (!result.ok) {
            state.open[number] = { ...entry, loading: false, error: result.error }
            rejected(result.error)
            return shown(repositoryId)
        }
        let details = result.value
        let review = reviewFor(repositoryId, state, details)
        // Either tip moving requires a fresh merge base. Drafts only go stale if the comparison itself changes.
        let revision = entry.details?.baseObjectId == details.baseObjectId && entry.details.headObjectId == details.headObjectId ? entry.revision : undefined
        state.open[number] = { ...entry, details, review, revision, loading: false, error: undefined }
        shown(repositoryId)
        columns.resolvePullRequest(repositoryId, number, { title: details.title })

        if (revision)
            return
        let commits = await api.pullRequestCommits(repositoryId, {
            remote,
            number,
            headObjectId: details.headObjectId,
            baseObjectId: details.baseObjectId,
        }).catch(failure)
        let current = state.open[number]
        if (!current || state.reads[number] != read)
            return
        if (commits.ok) {
            state.open[number] = { ...current, revision: reviewRevision(commits.value), filesError: undefined }
            columns.resolvePullRequest(repositoryId, number, {
                title: details.title,
                range: { ...commits.value, baseRef: details.baseRef, headRef: details.headRef },
            })
        } else {
            state.open[number] = { ...current, filesError: commits.error.message }
        }
        shown(repositoryId)
    }

    async function list(repositoryId: string, state: RepositoryPullRequests, more = false) {
        let listing = ++state.listing
        let { author, state: status, query } = state.panel
        state.panel = { ...state.panel, loading: true, error: undefined }
        shown(repositoryId)
        let result = await api.listPullRequests(repositoryId, {
            remote: state.remote ?? undefined,
            author,
            state: status,
            query: query.trim().slice(0, 256),
            ...(more && state.next ? { after: state.next } : {}),
        }).catch(failure)
        if (listing != state.listing)
            return
        if (result.ok) {
            let { pullRequests, total, next } = result.value
            let listed = more ? state.panel.pullRequests ?? [] : []
            state.next = next
            state.extended = more
            state.panel = {
                ...state.panel,
                loading: false,
                pullRequests: [...listed, ...pullRequests.filter(pullRequest => !listed.some(other => other.number == pullRequest.number))],
                total,
                more: next != undefined,
            }
        } else {
            state.panel = { ...state.panel, loading: false, error: result.error.message }
            rejected(result.error)
        }
        shown(repositoryId)
    }

    function shown(repositoryId: string) {
        if (repositoryId == activeId)
            publish()
    }

    // A sign-in GitHub no longer accepts shows as signed out, which the main process already knows.
    function rejected(error: ProviderError) {
        if (error.code == "signed-out")
            void github.refresh()
    }

    function refresh(stale: boolean) {
        let state = activeId ? states.get(activeId) : undefined
        if (!activeId || !state || !state.provider || !signedIn() || stale && environment.now() - state.readAt < fresh)
            return
        state.readAt = environment.now()
        state.branchesKey = undefined
        for (let number of Object.keys(state.open).map(Number))
            void readPullRequest(activeId, state, number)
        // Reading the first matches again would drop any listed after them, so a longer list waits to be asked.
        if (state.panel.shown && !(stale && state.extended))
            void list(activeId, state)
        sync()
    }

    function filter(change: Partial<PullRequestsPanelView>, pause = 0) {
        let repositoryId = activeId
        let state = repositoryId ? states.get(repositoryId) : undefined
        if (!repositoryId || !state)
            return
        state.panel = { ...state.panel, ...change }
        // An answer to the filters before this change no longer shows.
        state.listing++
        publish()
        clearTimeout(typing)
        typing = setTimeout(() => {
            if (state.provider && signedIn())
                void list(repositoryId, state)
        }, pause)
    }

    function resetReads(state: RepositoryPullRequests) {
        state.listing++
        state.next = undefined
        state.extended = false
        state.panel = { ...state.panel, pullRequests: undefined, total: 0, more: false, loading: false, error: undefined }
        state.branches = {}
        state.branchesKey = undefined
        state.open = {}
        state.reads = {}
        state.readAt = 0
    }

    let stops = [
        columns.subscribe(sync),
        github.subscribe(() => {
            if (login() == lastLogin)
                return
            lastLogin = login()
            // Nothing read as one account shows for another, or once signed out.
            for (let state of states.values()) {
                resetReads(state)
                state.reviews.clear()
            }
            sync()
        }),
        environment.every(interval, () => {
            if (environment.focused())
                refresh(true)
        }),
        environment.onFocus(() => refresh(true)),
    ]

    return {
        subscribe: store.subscribe,
        snapshot: store.snapshot,
        snapshotFor: repositoryId => published.get(repositoryId),

        togglePanel() {
            let state = activeId ? states.get(activeId) : undefined
            if (!state)
                return
            state.panel = { ...state.panel, shown: !state.panel.shown }
            sync()
        },

        setAuthor: author => filter({ author }),
        setState: state => filter({ state }),
        setQuery: query => filter({ query }, typingPause),

        loadMore() {
            let state = activeId ? states.get(activeId) : undefined
            if (activeId && state?.next && !state.panel.loading)
                void list(activeId, state, true)
        },

        refresh: () => refresh(false),

        open(pullRequest, sourceId) {
            columns.openPullRequest(pullRequest, sourceId)
        },

        retry(number) {
            let state = activeId ? states.get(activeId) : undefined
            let entry = state?.open[number]
            if (!activeId || !state || !entry || entry.loading)
                return
            state.open[number] = { ...entry, loading: true, error: undefined, filesError: undefined, revision: undefined }
            publish()
            void readPullRequest(activeId, state, number)
        },

        expandThread(number, id, expanded) {
            let state = activeId ? states.get(activeId) : undefined
            let entry = state?.open[number]
            if (!state || !entry)
                return
            let others = entry.expanded.filter(other => other != id)
            state.open[number] = { ...entry, expanded: expanded ? [...others, id] : others }
            publish()
        },

        readThread(number, id) {
            let state = activeId ? states.get(activeId) : undefined
            let entry = state?.open[number]
            if (!state || !entry)
                return
            state.open[number] = { ...entry, current: id, expanded: entry.expanded.includes(id) ? entry.expanded : [...entry.expanded, id] }
            publish()
        },

        dispose() {
            clearTimeout(typing)
            for (let stop of stops)
                stop()
            store.clear()
        },
    }
}

function failure(error: unknown): ProviderResult<never> {
    return { ok: false, error: { code: "failed", message: errorMessage(error) } }
}

/**
 * The names a branch could have on its provider: those of its remote branches and its upstream, without their remote.
 * A branch that was never pushed has none.
 */
export function providerBranchNames(branch: BranchGraphBranchNode, remotes: string[]) {
    let refs = [branch.upstreamRef, ...branch.remoteRefs].filter(ref => ref != undefined)
    return [
        ...new Set(refs.flatMap(ref => {
            let remote = remotes.find(remote => ref.startsWith(`refs/remotes/${remote}/`))
            return remote ? [ref.slice(`refs/remotes/${remote}/`.length)] : []
        })),
    ]
}

function branchesRequest(graph: BranchGraph): BranchPullRequestsRequest["branches"] {
    let tips = new Map<string, Set<string>>()
    for (let branch of graph.branches) {
        for (let name of providerBranchNames(branch, graph.availableRemotes)) {
            let known = tips.get(name) ?? new Set()
            tips.set(name, known)
            known.add(branch.tip)
            if (branch.upstreamTip)
                known.add(branch.upstreamTip)
        }
    }
    return [...tips].sort(([a], [b]) => a.localeCompare(b)).slice(0, branchLimit).map(([name, known]) => ({ name, tips: [...known].sort() }))
}

/**
 * A branch's pull request, if it has one. Local branches on one commit share that commit's remote branches, so there
 * the pull request shows on the branch it is named for, when one of them is.
 */
export function branchPullRequest(
    pullRequests: Record<string, PullRequestSummary>,
    graph: Pick<BranchGraph, "availableRemotes" | "branches">,
    branch: BranchGraphBranchNode,
) {
    for (let name of providerBranchNames(branch, graph.availableRemotes)) {
        let pullRequest = pullRequests[name]
        let namesake = `refs/heads/${pullRequest?.headRef}`
        if (
            pullRequest && (branch.localRefs.includes(namesake) || !graph.branches.some(other => other.tip == branch.tip && other.localRefs.includes(namesake)))
        ) {
            return pullRequest
        }
    }
    return undefined
}
