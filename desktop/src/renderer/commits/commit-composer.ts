import { type AISettings, type ChangedFile, type CommitDraft, isImmediateLocal, type LocalPreview, type LocalRequest, type LocalResult } from "@laneway/shared"
import { errorMessage, type Notice } from "../state/notice"
import { createStore, type Store } from "../state/store"

type Api = Window["laneway"]

export interface ComposerSnapshot {
    /** The saved draft and HEAD have arrived. Commit… waits for them. */
    loaded: boolean
    /** The commit form shows. */
    composing: boolean
    /** The stash form shows. */
    stashing: boolean
    busy: boolean
    generating?: boolean
    /** Last requested destination for each file, until Git's inventory catches up. */
    staging: ReadonlyMap<string, boolean>
    draft: CommitDraft
    /** The form amends the last commit with these fields, prefilled from it and never saved as the draft. */
    amend?: Pick<CommitDraft, "title" | "message">
    preview?: LocalPreview
    /** A commit whose hooks changed files, waiting for Continue or Cancel. */
    hook?: LocalResult
    stashLabel: string
    /** The last operation's failure, shown under the files; outcomes go to the app's notices. */
    error?: string
}

/** Committing and stashing one worktree's Working Changes. */
export interface CommitComposer extends Store<ComposerSnapshot> {
    /** Reads the saved draft and the first preview. */
    start(): Promise<void>
    compose(): void
    /** Opens the form to amend the worktree's last commit, its title and message filled from it. */
    amend(): void
    /** Closes the form, keeping the draft for next time. */
    cancel(): void
    edit(change: Partial<Pick<CommitDraft, "title" | "message">>): void
    /** Names the branch a detached worktree's commit creates. */
    nameBranch(name: string): void
    stage(files: ChangedFile[], unstage: boolean): Promise<void>
    indexChanged(stagedToken?: string): void
    /** The worktree's HEAD is now `head`. One the form hasn't read, as after a reset or a rewrite, is read for Amend and the review. */
    headChanged(head: string): void
    /** Commits the staged files, or every change when none are staged, amending the last commit in its form; continues past a hook review. */
    commit(provider?: AISettings["provider"]): Promise<void>
    dismissHook(): void
    openStash(): void
    cancelStash(): void
    setStashLabel(label: string): void
    stash(): Promise<void>
    applyStash(objectId: string): Promise<void>
    dropStash(objectId: string): Promise<void>
}

export interface ComposerOptions {
    api: Api
    repositoryId: string
    path: string
    /** An interrupted worktree removal blocks local operations; the composer is recreated once it clears. */
    blocked: boolean
    notify(notice: Notice): void
    /** Reads Working Changes again, and the Branch Graph too when the operation changed what it shows. */
    changed(
        refreshGraph: boolean,
        stagedToken?: string,
        committed?: LocalResult["committed"],
        paths?: string[],
        destinations?: ReadonlyMap<string, boolean>,
    ): Promise<void>
    /** Marks a local operation running or finished, so quiet refreshes wait for it. */
    mutating(busy: boolean, keepFeedback?: boolean): void
    performed?(): void
    staged(repositoryId: string, id: string | undefined, path: string, files: ChangedFile[], unstage: boolean): void
}

export function createCommitComposer({ api, repositoryId, path, blocked, notify, changed, mutating, staged, performed }: ComposerOptions): CommitComposer {
    let store = createStore<ComposerSnapshot>({
        loaded: false,
        composing: false,
        stashing: false,
        busy: false,
        staging: new Map(),
        draft: { title: "", message: "", branch: "" },
        stashLabel: "",
    })
    let state = store.snapshot
    let set = (change: Partial<ComposerSnapshot>) => store.publish({ ...state(), ...change })
    // Reviewed operations wait for the newest preview. Staging acts directly on the chosen paths.
    let refreshing: Promise<void> | undefined
    let previewGeneration = 0

    async function act(action: () => Promise<void>) {
        if (state().busy || state().staging.size || blocked)
            return
        set({ busy: true, error: undefined })
        mutating(true)
        try {
            await action()
        } catch (error) {
            set({ error: errorMessage(error) })
        } finally {
            set({ busy: false, generating: false })
            mutating(false)
        }
    }

    // Each gesture keeps its own Undo entry. Read the inventory and prepare the next commit once per burst.
    let queue: { files: ChangedFile[]; request: Extract<LocalRequest, { action: "stage" }> }[] = []
    let staging: Promise<void> | undefined

    function stage(files: ChangedFile[], unstage: boolean) {
        if (state().busy || blocked || !files.length)
            return Promise.resolve()
        let destinations = new Map(state().staging)
        for (let file of files)
            destinations.set(file.path, !unstage)
        let paths = files.flatMap(file => file.oldPath ? [file.oldPath, file.path] : [file.path])
        queue.push({ files, request: { action: "stage", path, files: paths, unstage } })
        set({ staging: destinations, hook: undefined, error: undefined })
        return staging ??= drainStages()
    }

    async function drainStages() {
        mutating(true, true)
        try {
            do {
                let token: string | undefined
                let paths = new Set<string>()
                while (queue.length) {
                    let { files, request } = queue.shift()!
                    let response = await api.localOperation(repositoryId, request)
                    if (!response.ok)
                        throw new Error(response.error.message)
                    if (response.result.status != "performed")
                        throw new Error(response.result.message ?? "Staging failed.")
                    performed?.()
                    staged(repositoryId, response.result.operationId, path, files, request.unstage)
                    token = response.result.stagedToken
                    for (let file of response.result.indexPaths ?? request.files ?? [])
                        paths.add(file)
                }
                await changed(false, token, undefined, [...paths], state().staging)
            } while (queue.length)
        } catch (error) {
            // Later gestures may depend on the failed move. Keep earlier successes and reconcile against Git.
            let cancelled = queue.length
            queue.length = 0
            set({ busy: true, error: errorMessage(error) + (cancelled ? " Remaining staging actions cancelled." : "") })
            await changed(false)
        } finally {
            staging = undefined
            set({ staging: new Map(), busy: false })
            mutating(false)
        }
    }

    async function save() {
        try {
            await api.saveCommitDraft(repositoryId, path, { ...state().draft })
        } catch (error) {
            set({ error: `Could not save commit draft: ${errorMessage(error)}` })
        }
    }

    async function run(request: LocalRequest, expectedToken?: string) {
        let immediate = isImmediateLocal(request)
        if (!immediate)
            await refreshing
        let token = immediate ? undefined : state().preview?.token
        if (expectedToken && token != expectedToken)
            throw new Error("Working Changes changed. Review the files and try again.")
        if (!immediate && !token)
            throw new Error(state().error ?? "Refresh Working Changes and try again.")
        if (request.action == "commit" && expectedToken) {
            // Once the preview matches, keep the generated message for retries and hook review.
            let { title, message } = request
            set(request.amend ? { amend: { title, message } } : { draft: { ...state().draft, title, message } })
        }
        let response = await api.localOperation(repositoryId, request, token)
        if (!response.ok) {
            // A rejected token means Working Changes moved on; show the current files for another attempt.
            await changed(false)
            refreshInBackground()
            throw new Error(response.error.message)
        }
        let { status } = response.result
        if (status == "performed")
            performed?.()
        let committed = request.action == "commit" && status == "performed"
        let stashed = request.action == "stash-create" && status == "performed"
        // Reopening Amend must wait for the new HEAD, even while the previous list is still visible.
        let preview = state().preview
        if (committed && preview)
            set({ preview: { ...preview, token: "", lastCommit: undefined } })
        // A stash leaves the commit header alone. The next form opening requests a fresh review.
        if (stashed && preview)
            set({ preview: { ...preview, token: "", staged: false } })
        else
            refreshInBackground(status != "performed" || state().composing && request.action != "commit")
        let refresh = changed(status == "failed" || request.action.startsWith("stash") || committed, undefined, response.result.committed)
        if (committed || stashed) {
            void refresh.catch(error =>
                notify({
                    code: stashed ? "stash.refresh" : "commit.refresh",
                    message: `${stashed ? "Stash" : "Commit"} saved. Refresh failed: ${errorMessage(error)}`,
                })
            )
        } else {
            await refresh
        }
        if (status == "failed")
            throw new Error(response.result.message)
        return response.result
    }

    // The commit form can use an index-only review. Stash always needs the working files too.
    function refreshInBackground(review = true) {
        refreshing = refreshPreview(review).catch(error => set({ error: errorMessage(error) }))
    }

    async function refreshPreview(review: boolean) {
        if (blocked)
            return
        // Overlapping refreshes may finish out of order; only the newest result may become the preview.
        let generation = ++previewGeneration
        let result = await api.localOperation(
            repositoryId,
            review && state().stashing
                ? { action: "stash-create", path, label: state().stashLabel }
                : { action: "commit-info", path, review },
        )
        if (generation != previewGeneration)
            return
        if (!result.ok && result.error.code == "operation.recovery-blocked")
            return
        if (!result.ok)
            throw new Error(result.error.message)
        let preview = result.result.preview
        let draft = state().draft
        set({ preview, draft: draft.branch ? draft : { ...draft, branch: preview?.suggestedBranch ?? "" } })
    }

    async function commit(provider?: AISettings["provider"]) {
        await refreshing
        let { draft, amend, preview, hook } = state()
        let { title, message } = amend ?? draft
        let expectedToken: string | undefined
        let generatedTree: string | undefined
        if (!title.trim()) {
            if (!provider || message.trim() || hook)
                throw new Error("Enter a commit title.")
            if (!preview?.token)
                throw new Error("Review Working Changes and try again.")
            expectedToken = preview.token
            set({ generating: true })
            try {
                let generated = await api.generateCommitMessage(repositoryId, path, expectedToken, !!amend, provider)
                title = generated.title
                message = generated.message
                generatedTree = generated.tree
            } catch (error) {
                refreshInBackground()
                throw error
            }
            set({ generating: false })
        }
        if (!amend) {
            await save()
            if (!preview?.branch || preview.unborn && draft.branch != preview.branch) {
                await run({ action: "branch-create", name: draft.branch, path }, expectedToken)
                if (generatedTree) {
                    // Creating the branch changes the review token. Only carry the message over for the same content.
                    await refreshing
                    let next = state().preview
                    if (next?.branch != draft.branch || next.commitTree != generatedTree || next.lastCommit?.objectId != preview?.lastCommit?.objectId)
                        throw new Error("Working Changes changed. Review the files and try again.")
                    expectedToken = next.token
                }
            }
        }
        let result = await run({ action: "commit", path, title, message, ...(amend ? { amend: true } : {}), acceptHooks: hook?.hookToken }, expectedToken)
        if (result.status == "hook-review")
            return set({ hook: result })
        if (amend) {
            set({ hook: undefined, composing: false, amend: undefined })
            return notify({ code: "commit.amended", message: result.message ?? "Commit amended.", transient: !result.message })
        }
        set({ hook: undefined, composing: false, draft: { title: "", message: "", branch: "" } })
        void save()
        // A post-commit hook failure is reported in the message and deserves to stay until dismissed.
        notify({ code: "commit.created", message: result.message ?? "Commit created.", transient: !result.message })
    }

    return {
        subscribe: store.subscribe,
        snapshot: store.snapshot,

        async start() {
            try {
                set({ draft: await api.readCommitDraft(repositoryId, path) })
                await refreshPreview(false)
                set({ loaded: true })
            } catch (error) {
                set({ error: errorMessage(error) })
            }
        },

        compose() {
            set({ composing: true, amend: undefined })
            refreshInBackground()
        },

        amend() {
            let last = state().preview?.lastCommit
            if (!last)
                return
            set({ composing: true, amend: { title: last.title, message: last.message }, hook: undefined })
            refreshInBackground()
        },

        cancel() {
            let { amend } = state()
            set({ composing: false, amend: undefined, hook: undefined })
            if (!amend)
                void save()
        },

        edit(change) {
            let { amend } = state()
            if (amend)
                return set({ amend: { ...amend, ...change }, hook: undefined })
            set({ draft: { ...state().draft, ...change }, hook: undefined })
            void save()
        },

        nameBranch(name) {
            set({ draft: { ...state().draft, branch: name } })
            void save()
        },

        stage,

        indexChanged(stagedToken) {
            let { composing, stashing, preview } = state()
            if (stagedToken && composing && preview && !stashing) {
                previewGeneration++
                refreshing = undefined
                set({ preview: { ...preview, staged: true, token: stagedToken } })
            } else if (composing || stashing) {
                refreshInBackground()
            }
        },

        headChanged(head) {
            let { composing, stashing, preview } = state()
            // The form's own commit leaves no last commit until its refresh reads the new one.
            if (preview?.lastCommit && preview.lastCommit.objectId != head)
                refreshInBackground(composing || stashing)
        },

        commit: provider => act(() => commit(provider)),

        dismissHook: () => set({ hook: undefined }),

        openStash() {
            set({ stashing: true })
            refreshInBackground()
        },

        cancelStash: () => set({ stashing: false }),

        setStashLabel: label => set({ stashLabel: label }),

        stash: () =>
            act(async () => {
                await run({ action: "stash-create", path, label: state().stashLabel })
                set({ stashing: false, stashLabel: "" })
                notify({ code: "stash.created", message: "Stashed Working Changes.", transient: true })
            }),

        applyStash: objectId => act(async () => void await run({ action: "stash-apply", path, objectId })),

        dropStash: objectId => act(async () => void await run({ action: "stash-drop", objectId })),
    }
}

/** The branch a detached worktree's commit creates, until the engine's preview suggests one; mirrors the engine's default. */
export function defaultBranchName(path: string) {
    return `worktree/${(path.split(/[\\/]/).filter(Boolean).at(-1) ?? "changes").replace(/[^\w.-]+/g, "-")}`
}
