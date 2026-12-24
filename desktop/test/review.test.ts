import type { PullRequestComment, PullRequestDetails, PullRequestPost, PullRequestThread } from "@laneway/shared"
import { describe, expect, test } from "bun:test"
import { canReply, createReview, reviewRevision, reviewStatus } from "../src/renderer/pull-requests/review"

let base = "1".repeat(40)
let head = "2".repeat(40)
let revision = reviewRevision({ fromObjectId: base, toObjectId: head })

function details(overrides: Partial<PullRequestDetails> = {}): PullRequestDetails {
    return {
        id: "PR_7",
        number: 7,
        title: "Add gears",
        url: "https://github.com/octo/widgets/pull/7",
        state: "open",
        draft: false,
        author: { login: "hubot" },
        headRef: "feature/laneway",
        headObjectId: head,
        crossRepository: false,
        baseRef: "main",
        baseObjectId: base,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-02T00:00:00Z",
        comments: 0,
        body: "",
        discussion: [],
        discussionTruncated: false,
        ...overrides,
    }
}

describe("review controller", () => {
    test("adds, edits with stable IDs, removes line drafts, and validates review decisions", async () => {
        let sent: PullRequestPost["post"][] = []
        let review = createReview(details(), "octocat", async post => {
            sent.push(post)
            return undefined
        })
        review.sync(details(), revision)

        review.line({ path: "a.ts", side: "old", line: 4, code: "old()", body: "", revision })
        expect(reviewStatus(review.snapshot()).canSend).toBe(false)
        review.edit({ ...review.snapshot().editor!, body: "Why delete this?" })
        expect(reviewStatus(review.snapshot()).canSend).toBe(true)
        await review.submit()
        expect(review.snapshot().drafts).toHaveLength(1)
        let first = review.snapshot().drafts[0]!

        review.line({ path: "a.ts", side: "new", line: 5, code: "new()", body: "", revision })
        review.edit({ ...review.snapshot().editor!, body: "Second note" })
        await review.submit()
        expect(review.snapshot().drafts.map(d => d.id)).toHaveLength(2)

        // Editing an existing draft keeps its stable ID.
        review.line(first)
        review.edit({ ...review.snapshot().editor!, body: "Updated note" })
        await review.submit()
        expect(review.snapshot().drafts[0]!.id).toBe(first.id)
        expect(review.snapshot().drafts[0]!.body).toBe("Updated note")

        // Removing the first draft leaves the second draft's ID unchanged.
        let secondId = review.snapshot().drafts[1]!.id
        review.remove(review.snapshot().drafts[0]!)
        expect(review.snapshot().drafts.map(d => d.id)).toEqual([secondId])

        // Decision rules: comment allows empty body when drafts exist; request-changes requires a message; approve allows empty even with 0 drafts.
        review.startReview(revision)
        expect(reviewStatus(review.snapshot()).canSend).toBe(true)
        review.edit({ kind: "review", revision, event: "request-changes", body: "   " })
        expect(reviewStatus(review.snapshot()).canSend).toBe(false)
        review.edit({ kind: "review", revision, event: "request-changes", body: "Please revise." })
        expect(reviewStatus(review.snapshot()).canSend).toBe(true)

        // Closing remembers the review summary without sending.
        review.close()
        expect(review.snapshot().editor).toBeUndefined()
        expect(review.snapshot().summary).toBe("Please revise.")
        expect(sent).toHaveLength(0)

        review.startReview(revision)
        expect(review.snapshot().editor?.body).toBe("Please revise.")
        await review.submit()
        expect(sent).toEqual([{
            kind: "review",
            headObjectId: head,
            baseObjectId: base,
            event: "comment",
            body: "Please revise.",
            comments: [{ path: "a.ts", side: "new", line: 5, body: "Second note" }],
        }])
        expect(review.snapshot().drafts).toEqual([])
        expect(review.snapshot().summary).toBe("")

        // With no drafts, comment requires a body while approve does not.
        review.startReview(revision)
        expect(reviewStatus(review.snapshot()).canSend).toBe(false)
        review.edit({ kind: "review", revision, event: "approve", body: "" })
        expect(reviewStatus(review.snapshot()).canSend).toBe(true)
    })

    test("tracks revision freshness, preserves drafts across same-merge-base refreshes, and keeps state on post failure", async () => {
        let fail = true
        let sent: PullRequestPost["post"][] = []
        let review = createReview(details(), "octocat", async post => {
            sent.push(post)
            return fail ? "Try later." : undefined
        })
        review.sync(details(), revision)

        review.line({ path: "a.ts", side: "new", line: 1, code: "x", body: "", revision })
        review.edit({ ...review.snapshot().editor!, body: "Keep" })
        await review.submit()

        // Base advances while review dialog is open: waits while revision is unresolved, re-enables if merge base matches.
        review.startReview(revision)
        let advanced = details({ baseObjectId: "3".repeat(40) })
        review.sync(advanced, undefined)
        expect(reviewStatus(review.snapshot())).toEqual({ problem: "The latest diff isn't ready yet.", canSend: false })
        review.sync(advanced, revision)
        expect(reviewStatus(review.snapshot())).toEqual({ problem: undefined, canSend: true })

        // Failed submit retains editor, drafts, and error; retry succeeds.
        await review.submit()
        expect(review.snapshot().editor?.error).toBe("Try later.")
        expect(review.snapshot().drafts).toHaveLength(1)
        fail = false
        await review.submit()
        expect(sent).toHaveLength(2)
        expect(review.snapshot().drafts).toEqual([])
        expect(review.snapshot().editor).toBeUndefined()

        // A review opened before the diff was ready stays blocked even once a revision arrives.
        review.sync(advanced, undefined)
        review.startReview(undefined)
        review.sync(advanced, revision)
        expect(reviewStatus(review.snapshot()).problem).toContain("latest diff isn't ready")
        expect(reviewStatus(review.snapshot()).canSend).toBe(false)
        review.close()

        // When either head or merge base changes, open review and older drafts are flagged until outdated drafts are removed.
        review.line({ path: "a.ts", side: "new", line: 2, code: "y", body: "", revision })
        review.edit({ ...review.snapshot().editor!, body: "Old draft" })
        await review.submit()
        review.startReview(revision)
        let movedRevision = reviewRevision({ fromObjectId: "4".repeat(40), toObjectId: head })
        review.sync(details({ baseObjectId: "4".repeat(40) }), movedRevision)
        expect(reviewStatus(review.snapshot()).problem).toContain("The diff changed")
        review.close()

        review.startReview(movedRevision)
        expect(reviewStatus(review.snapshot()).problem).toContain("Remove outdated comments")
        review.remove(review.snapshot().drafts[0]!)
        review.edit({ kind: "review", revision: movedRevision, event: "approve", body: "" })
        expect(reviewStatus(review.snapshot())).toEqual({ problem: undefined, canSend: true })

        // Closing the PR blocks review submission, while standalone comments remain postable.
        review.sync(details({ state: "closed" }), movedRevision)
        expect(reviewStatus(review.snapshot()).problem).toContain("no longer open")
        review.comment()
        review.edit({ kind: "comment", body: "Following up" })
        expect(reviewStatus(review.snapshot())).toEqual({ problem: undefined, canSend: true })
        await review.submit()
        expect(sent.at(-1)).toEqual({ kind: "comment", body: "Following up" })
    })

    test("validates and sends thread and conversation replies, keeping drafts on failure", async () => {
        let fail = true
        let sent: PullRequestPost["post"][] = []
        let review = createReview(details(), "octocat", async post => {
            sent.push(post)
            return fail ? "Rate limited" : undefined
        })
        let comment: PullRequestComment = {
            id: "c1",
            databaseId: "20",
            author: { login: "hubot" },
            body: "Hi",
            createdAt: "2026-01-02T00:00:00Z",
            url: "https://github.com/octo/widgets/pull/7#c1",
        }
        let thread: PullRequestThread = {
            id: "t1",
            path: "a.ts",
            line: 1,
            side: "new",
            resolved: false,
            outdated: false,
            comments: [comment],
        }

        // Bare @author mention cannot be sent on a conversation comment, but is allowed in a review thread.
        review.writeReply(comment.id, "@hubot ")
        expect(canReply(comment, review.snapshot().replies.get(comment.id))).toBe(false)
        review.writeReply(thread.id, "@hubot")
        expect(canReply(thread, review.snapshot().replies.get(thread.id))).toBe(true)

        review.writeReply(comment.id, "@hubot Thanks")
        await review.sendReply(comment)
        expect(review.snapshot().replies.get(comment.id)).toEqual({ body: "@hubot Thanks", error: "Rate limited" })

        fail = false
        await review.sendReply(comment)
        expect(review.snapshot().replies.has(comment.id)).toBe(false)
        await review.sendReply(thread)
        expect(review.snapshot().replies.has(thread.id)).toBe(false)
        expect(sent).toEqual([{ kind: "comment", replyTo: "20", body: "@hubot Thanks" }, { kind: "comment", replyTo: "20", body: "@hubot Thanks" }, {
            kind: "reply",
            threadId: "t1",
            body: "@hubot",
        }])
    })

    test("tracks expanded and current review threads independently of pending drafts", () => {
        let review = createReview(details(), "octocat", async () => undefined)
        review.sync(details(), revision)
        review.writeReply("t1", "Draft reply")
        review.expandThread("t1", true)
        review.expandThread("t1", true)
        expect(review.snapshot().expanded).toEqual(["t1"])

        review.readThread("t2")
        expect(review.snapshot().current).toBe("t2")
        expect(review.snapshot().expanded).toEqual(["t1", "t2"])

        review.expandThread("t1", false)
        expect(review.snapshot().expanded).toEqual(["t2"])

        review.resetView()
        expect(review.snapshot().expanded).toEqual([])
        expect(review.snapshot().current).toBeUndefined()
        expect(review.snapshot().replies.get("t1")?.body).toBe("Draft reply")
    })
})
