import { type PullRequestComment, type PullRequestCommits, type PullRequestDetails, type PullRequestPost, type PullRequestThread, type ReviewLine, reviewMessageOptional } from "@laneway/shared"
import { createStore } from "../state/store"

type Post = PullRequestPost["post"]
type Decision = Extract<Post, { kind: "review" }>["event"]

export interface Draft extends ReviewLine {
    revision: string
    code: string
}

type Editor =
    & Message
    & (
        | { kind: "comment" }
        | { kind: "line"; draft: Draft }
        | { kind: "review"; revision: string | undefined; event: Decision }
    )

interface ReviewState {
    drafts: Draft[]
    /** Drafts survive folding a thread or redrawing its diff row. */
    replies: ReadonlyMap<string, Message>
    summary: string
    editor?: Editor
}

interface Message {
    body: string
    sending?: boolean
    error?: string
}

export type ReplyTarget = PullRequestThread | PullRequestComment

export function canReply(target: ReplyTarget, draft?: Message) {
    let text = draft?.body.trim()
    return !!text && !draft?.sending && ("comments" in target || !target.author || text != `@${target.author.login}`)
}

export function reviewRevision({ fromObjectId, toObjectId }: PullRequestCommits) {
    return `${fromObjectId}..${toObjectId}`
}

function reviewProblem({ drafts, editor }: ReviewState, details: PullRequestDetails, revision: string | undefined) {
    if (editor?.kind != "review" && editor?.kind != "line")
        return
    if (details.state != "open")
        return "This pull request is no longer open."
    if (editor.kind == "review" && !editor.revision)
        return "The latest diff isn't ready. Close this dialog and check the refreshed files before reviewing."
    if (!revision)
        return "The latest diff isn't ready yet."
    if ((editor.kind == "review" ? editor.revision : editor.draft.revision) != revision)
        return "The diff changed. Close this dialog and check the new diff."
    if (editor.kind == "review" && drafts.some(draft => draft.revision != revision))
        return "Remove outdated comments and add them again on the new diff."
}

export function reviewStatus(state: ReviewState, details: PullRequestDetails, revision: string | undefined) {
    let { editor, drafts } = state
    let problem = reviewProblem(state, details, revision)
    let bodyOptional = editor?.kind == "review" && reviewMessageOptional(editor.event, drafts.length)
    return { problem, canSend: !!editor && !editor.sending && !problem && (bodyOptional || !!editor.body.trim()) }
}

export type Review = ReturnType<typeof createReview>

/** Drafts belong to one pull request, independent of which files, lines or threads are currently drawn. */
export function createReview(login: string, post: (post: Post) => Promise<string | undefined>) {
    let store = createStore<ReviewState>({ drafts: [], replies: new Map(), summary: "" })
    let update = (change: Partial<ReviewState>) => store.publish({ ...store.snapshot(), ...change })
    function setReply(id: string, draft?: Message) {
        let replies = new Map(store.snapshot().replies)
        if (draft)
            replies.set(id, draft)
        else
            replies.delete(id)
        update({ replies })
    }
    function edit(editor: Editor) {
        if (!store.snapshot().editor?.sending)
            update({ editor: { ...editor, error: undefined } })
    }

    return {
        login,
        subscribe: store.subscribe,
        snapshot: store.snapshot,
        comment: () => edit({ kind: "comment", body: "" }),
        writeReply(id: string, body: string) {
            if (!store.snapshot().replies.get(id)?.sending)
                setReply(id, body ? { body } : undefined)
        },
        async sendReply(target: ReplyTarget) {
            let { id } = target
            let draft = store.snapshot().replies.get(id)
            if (!draft || !canReply(target, draft))
                return
            let { body } = draft
            setReply(id, { body, sending: true })
            let error = await post("comments" in target ? { kind: "reply", threadId: id, body } : { kind: "comment", replyTo: target.databaseId, body })
            setReply(id, error == undefined ? undefined : { body, error })
        },
        line: (draft: Draft) => edit({ kind: "line", draft, body: draft.body }),
        startReview: (revision?: string) => edit({ kind: "review", revision, event: "comment", body: store.snapshot().summary }),
        edit,
        close() {
            let { editor, summary } = store.snapshot()
            if (!editor?.sending)
                update({ editor: undefined, summary: editor?.kind == "review" ? editor.body : summary })
        },
        remove(draft: Draft) {
            let { drafts, editor } = store.snapshot()
            if (!editor?.sending)
                update({ drafts: drafts.filter(item => item != draft), editor: editor && { ...editor, error: undefined } })
        },
        async submit(details: PullRequestDetails, revision: string | undefined) {
            let state = store.snapshot()
            let { editor, drafts } = state
            if (!editor || !reviewStatus(state, details, revision).canSend)
                return
            let { body } = editor
            if (editor.kind == "line") {
                let draft = { ...editor.draft, body }
                let next = drafts.includes(editor.draft) ? drafts.map(item => item == editor.draft ? draft : item) : [...drafts, draft]
                return update({ drafts: next, editor: undefined })
            }
            update({ editor: { ...editor, sending: true, error: undefined } })
            let error = await post(
                editor.kind == "comment" ? { kind: "comment", body } : {
                    kind: "review",
                    headObjectId: details.headObjectId,
                    baseObjectId: details.baseObjectId,
                    event: editor.event,
                    body,
                    comments: drafts.map(({ path, side, line, body }) => ({ path, side, line, body })),
                },
            )
            if (error != undefined)
                return update({ editor: { ...editor, error } })
            update(editor.kind == "review" ? { editor: undefined, drafts: [], summary: "" } : { editor: undefined })
        },
    }
}
