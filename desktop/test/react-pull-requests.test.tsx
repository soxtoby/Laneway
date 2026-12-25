import { type GitHubSignInResult, type GitHubState, type PullRequestDetails, type PullRequestListRequest, type PullRequestPost, type PullRequestSummary, unchangedFile, type WorkspaceColumn } from "@laneway/shared"
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import type { Window as HappyWindow } from "happy-dom"
import { button, doubleClick, hover, installReactDom, press, startReactApp, stopReactApps, type } from "./react-dom"
import { fakeLaneway, inspectionScenario } from "./renderer-fixtures"

let browserWindow: HappyWindow

beforeAll(() => {
    browserWindow = installReactDom()
})

afterEach(stopReactApps)

afterAll(() => browserWindow.close())

let signedIn: GitHubState = { status: "signed-in", account: { login: "octocat", name: "The Octocat" }, kept: true }
let signedOut: GitHubState = { status: "signed-out" }

describe("React pull requests", () => {
    test("a review keeps drafts on both sides through a refresh, edits them, and submits them together with the chosen decision and message", async () => {
        let { api, details, said } = scenario({ columns: [{ kind: "pull-request", id: "pull-request:7", number: 7, title: "Add gears", width: 380 }] })
        let sent: PullRequestPost[] = []
        api.postPullRequest = async (_id, request) => {
            sent.push(request)
            if (sent.length == 1)
                return { ok: false, error: { code: "failed", message: "Try later." } }
            details.discussion.push({ kind: "comment", comment: said("sent", request.post.body) })
            return { ok: true, value: undefined }
        }
        let app = await startReactApp(api)
        await settle(app)
        let column = pullRequestColumn()!
        let click = (within: Element, name: string) => app.act(() => press(button(within, name)))
        let dialog = () => document.querySelector<HTMLElement>(".review-dialog")!
        let write = (text: string) => app.act(() => type(dialog().querySelector("textarea")!, text))
        await click(column, "2 comments")
        await click(column, "Comment by hubot on src/file.txt:3")
        await settle(app)
        let diff = document.querySelector<HTMLElement>(".diff-column")!
        let host = diff.querySelector<HTMLElement>(".pierre-diff")!
        let gutter = (kind: string) => host.shadowRoot!.querySelector<HTMLElement>(`[aria-label="Add review comment on ${kind} line 1"]`)
        for (let i = 0; i < 150 && !gutter("deletion"); i++)
            await settle(app, 10)
        for (let kind of ["deletion", "addition"]) {
            await app.act(() => press(gutter(kind)!))
            expect(dialog().querySelector("code")?.textContent).toBe(kind == "deletion" ? "old" : "new")
            await write(kind)
            await click(dialog(), "Add to review")
        }
        expect(host.querySelector('[slot="annotation-deletions-1"]')?.textContent).toContain("deletion")
        let added = host.querySelector('[slot="annotation-additions-1"]')!
        await click(added, "Edit")
        await write("Revised")
        await click(dialog(), "Save changes")
        expect(added.textContent).toContain("Revised")
        await click(document.body, "Show Pull Requests")
        await settle(app)
        await click(document.body, "Refresh pull requests")
        await settle(app)
        await click(diff, "Review (2)")
        await click(dialog(), "Request changes")
        expect(button(dialog(), "Submit review").hasAttribute("disabled")).toBe(true)
        await write("Please update.")
        expect(sent).toHaveLength(0)

        // Main advanced while the dialog was open. Wait for Git to confirm the merge base hasn't moved.
        let commits = api.pullRequestCommits
        let fetching = Promise.withResolvers<void>()
        api.pullRequestCommits = async (...args) => {
            await fetching.promise
            return commits(...args)
        }
        details.baseObjectId = "d".repeat(40)
        await app.act(() => app.controller.pullRequests.refresh())
        await settle(app)
        expect(button(dialog(), "Submit review").hasAttribute("disabled")).toBe(true)
        expect(dialog().textContent).not.toContain("Outdated")
        await app.act(() => fetching.resolve())
        await settle(app)
        expect(button(dialog(), "Submit review").hasAttribute("disabled")).toBe(false)
        expect(diff.querySelectorAll(".review-draft")).toHaveLength(2)
        await click(dialog(), "Submit review")
        await settle(app)
        expect(dialog().querySelector("[role=alert]")?.textContent).toContain("Try later.")
        expect(dialog().querySelector("textarea")?.value).toBe("Please update.")
        expect(dialog().textContent).toContain("Revised")
        await click(dialog(), "Submit review")
        await settle(app)
        expect(sent).toHaveLength(2)
        expect(sent[1]).toEqual(sent[0]!)
        expect(sent[1]).toMatchObject({
            id: "PR_7",
            remote: "origin",
            number: 7,
            login: "octocat",
            post: {
                kind: "review",
                headObjectId: details.headObjectId,
                baseObjectId: details.baseObjectId,
                event: "request-changes",
                body: "Please update.",
                comments: [{ path: "src/file.txt", line: 1, side: "old", body: "deletion" }, { path: "src/file.txt", line: 1, side: "new", body: "Revised" }],
            },
        })
        expect(column.textContent).toContain("Please update.")
        expect(diff.querySelector(".review-draft") == null).toBe(true)
        expect(dialog() == null).toBe(true)
    })

    test("a thread keeps its reply above an empty whitespace diff and returns to its line when shown again", async () => {
        let { api, details } = scenario({ columns: [{ kind: "pull-request", id: "pull-request:7", number: 7, title: "Add gears", width: 380 }] })
        let entry = details.discussion[1]
        if (entry?.kind == "thread")
            entry.thread.line = 1
        let read = api.readFileDiff
        api.readFileDiff = async (id, requestId, request) => {
            let result = await read(id, requestId, request)
            if (result.ok && request.ignoreWhitespace)
                Object.assign(result.page, { lines: [], ignoreWhitespace: true, version: "empty" })
            return result
        }
        let app = await startReactApp(api)
        await settle(app)
        let click = (name: string) => app.act(() => press(button(pullRequestColumn()!, name)))
        await click("2 comments")
        await click("Comment by hubot on src/file.txt:1")
        await settle(app)
        let field = (where: string) => document.querySelector<HTMLTextAreaElement>(`.diff-column ${where} .review-reply textarea`)
        let row = '[slot="annotation-additions-1"]'
        await app.act(() => type(field(row)!, "Please explain."))
        await app.act(() => app.controller.inspection.toggleIgnoreWhitespace())
        await settle(app)
        expect(field("[data-apart]")?.value).toBe("Please explain.")
        await app.act(() => app.controller.inspection.toggleIgnoreWhitespace())
        await settle(app)
        expect(field(row)?.value).toBe("Please explain.")
    })

    test("the gutter offers review comments only inside the patch, including in a whole file and an expanded test", async () => {
        let { api, page, details } = scenario({ columns: [{ kind: "pull-request", id: "pull-request:7", number: 7, title: "Add gears", width: 380 }] })
        page.file.path = "gears.test.ts"
        let entry = details.discussion[1]
        if (entry?.kind == "thread")
            Object.assign(entry.thread, { path: page.file.path, line: 5 })
        let context = (n: number, text: string) => ({ id: n, kind: "context" as const, text, oldLine: n, newLine: n, hunk: 0 })
        let patch = [context(2, "    let gears = 1"), context(3, "    gears++"), context(4, "    gears++"), {
            id: 5,
            kind: "deletion" as const,
            text: "    expect(gears).toBe(2)",
            oldLine: 5,
            hunk: 0,
        }, { id: 6, kind: "addition" as const, text: "    expect(gears).toBe(3)", newLine: 5, hunk: 0 }]
        let patchReads = 0
        // Original --unified=3 patch covers lines 2..6 (new) and deleted line 5 (old), not line 1 or shifted deletion line 4.
        api.readPatchLines = async () => {
            patchReads++
            return { ok: true, patch: { old: [[5, 5]], new: [[2, 6]] } }
        }
        let read = api.readFileDiff
        api.readFileDiff = async (id, requestId, request) => {
            let result = await read(id, requestId, request)
            if (result.ok && request.path == page.file.path) {
                let whole = request.entireFile
                result.page.entireFile = whole
                result.page.ignoreWhitespace = request.ignoreWhitespace
                result.page.version = JSON.stringify([whole, request.ignoreWhitespace])
                let lines = request.ignoreWhitespace
                    ? [
                        { id: 0, kind: "hunk" as const, text: whole ? "@@ -1,6 +1,6 @@" : "@@ -3,4 +3,4 @@", hunk: 0 },
                        ...whole ? [context(1, 'test("counts", () => {'), context(2, "    let gears = 1")] : [],
                        context(3, "    gears++"),
                        // Shifted deletion on old line 4 is not in the original patch; line 2 was hidden by Ignore whitespace.
                        { id: 4, kind: "deletion" as const, text: "    gears++", oldLine: 4, hunk: 0 },
                        { id: 5, kind: "addition" as const, text: "    gears++", newLine: 4, hunk: 0 },
                        { id: 6, kind: "addition" as const, text: "    expect(gears).toBe(3)", newLine: 5, hunk: 0 },
                        { ...context(6, "})"), id: 7 },
                    ]
                    : [
                        { id: 0, kind: "hunk" as const, text: whole ? "@@ -1,6 +1,6 @@" : "@@ -2,5 +2,5 @@", hunk: 0 },
                        ...whole ? [context(1, 'test("counts", () => {')] : [],
                        ...patch,
                        { ...context(6, "})"), id: 7 },
                    ]
                result.page.lines = lines
                // The first page ends between a deletion and its replacement. The test shows both.
                if (!whole && !request.ignoreWhitespace) {
                    result.page.nextOffset = 5
                    result.page.lines = result.page.lines.slice(0, 5)
                }
            }
            return result
        }
        let app = await startReactApp(api)
        await settle(app)
        let click = (within: Element, name: string) => app.act(() => press(button(within, name)))
        await click(pullRequestColumn()!, "Open diff column")
        await settle(app)
        let file = document.querySelector("[data-diff-path='gears.test.ts']")!
        let check = async () => {
            let root = () => file.querySelector(".pierre-diff")?.shadowRoot
            for (let i = 0; i < 150 && !root()?.querySelector(".add-note"); i++)
                await settle(app, 10)
            expect(root()?.querySelector("[data-column-number='1']")).not.toBeNull()
            expect(root()?.querySelector("[data-column-number='1'] .add-note") == null).toBe(true)
            expect(root()?.querySelector("[data-column-number='2'] .add-note")).not.toBeNull()
            expect(root()?.querySelectorAll("[data-column-number='5'] .add-note")).toHaveLength(2)
        }
        await click(file, "counts")
        await check()
        await click(file, "Show entire files")
        await settle(app)
        await check()
        await click(file, "Show tests")
        await check()
        await click(file, "Show tests")
        await click(pullRequestColumn()!, "2 comments")
        await click(pullRequestColumn()!, "Comment by hubot on gears.test.ts:5")
        await settle(app)
        expect(button(file, "Show tests").getAttribute("aria-pressed")).toBe("false")
        expect(file.querySelector('[slot="annotation-additions-5"] .review-reply textarea')).not.toBeNull()
        await app.act(() => app.controller.inspection.toggleIgnoreWhitespace())
        await settle(app)
        let root = file.querySelector(".pierre-diff")!.shadowRoot!
        expect(root.querySelector('[aria-label="Add review comment on deletion line 4"]') == null).toBe(true)
        expect(root.querySelector('[aria-label="Add review comment on addition line 5"]')).not.toBeNull()
        expect(file.querySelector(".review-reply textarea")).not.toBeNull()
        // Line 2 belongs to the original patch, hidden by Ignore whitespace until the gap opens.
        await click(file, "Show entire files")
        await settle(app)
        let expanded = () => file.querySelector(".pierre-diff")?.shadowRoot?.querySelector("[data-column-number='2'] .add-note")
        let expand = file.querySelector(".pierre-diff")!.shadowRoot!.querySelector<HTMLElement>(".expand-context")!
        await app.act(() => press(expand))
        await settle(app)
        expect(expanded() != null).toBe(true)
        expect(file.querySelector(".pierre-diff")?.shadowRoot?.querySelector("[data-column-number='1'] .add-note") == null).toBe(true)
        await click(file, "Show tests")
        await settle(app)
        expect(button(file, "counts").getAttribute("aria-expanded")).toBe("true")
        expect(expanded() != null).toBe(true)
        // Patch line ranges are read once and cached across view switches.
        expect(patchReads).toBe(1)
    })

    test("a rendered PR diff drops the previous document while reading a new revision", async () => {
        let { api, page, details } = scenario({ columns: [{ kind: "pull-request", id: "pull-request:7", number: 7, title: "Add gears", width: 380 }] })
        page.file.path = "guide.md"
        let first = details.headObjectId
        let reading = Promise.withResolvers<void>()
        api.readFileVersion = async (_id, _requestId, request) => {
            let previous = request.source.kind == "comparison" && request.source.toObjectId == first
            if (!previous)
                await reading.promise
            let text = request.side == "old" ? "Base" : previous ? "Earlier" : "Latest"
            return { ok: true, content: { state: "ready", bytes: new TextEncoder().encode(text), size: text.length } }
        }
        let app = await startReactApp(api)
        await settle(app)
        await app.act(() => press(button(pullRequestColumn()!, "Open diff column")))
        let file = () => document.querySelector("[data-diff-path='guide.md']")?.textContent
        for (let i = 0; i < 100 && !file()?.includes("Earlier"); i++)
            await settle(app, 10)
        expect(file()).toContain("Earlier")
        details.headObjectId = "e".repeat(40)
        await app.act(() => app.controller.pullRequests.refresh())
        await settle(app)
        expect(file()).not.toContain("Earlier")
        expect(file()).toContain("Reading document")
        await app.act(() => reading.resolve())
        await settle(app)
        expect(file()).toContain("Latest")
    })

    test("approval and threads wait for a successful retry of the latest commits and file list", async () => {
        let { api, details } = scenario({ columns: [{ kind: "pull-request", id: "pull-request:7", number: 7, title: "Add gears", width: 380 }] })
        let app = await startReactApp(api)
        await settle(app)
        let column = pullRequestColumn()!
        let click = (within: Element, name: string) => app.act(() => press(button(within, name)))
        let dialog = () => document.querySelector<HTMLElement>(".review-dialog")!
        await click(column, "Open diff column")
        await settle(app)
        await click(column, "2 comments")
        let thread = () => button(column, "Comment by hubot on src/file.txt:3")
        expect(document.querySelector(".diff-column .review-thread")).not.toBeNull()
        let commits = api.pullRequestCommits
        api.pullRequestCommits = async () => ({ ok: false, error: { code: "failed", message: "Unable to fetch." } })
        details.headObjectId = "e".repeat(40)
        await app.act(() => app.controller.pullRequests.refresh())
        await settle(app)
        expect(column.textContent).toContain("Unable to fetch.")
        expect(thread().hasAttribute("disabled")).toBe(true)
        expect(document.querySelector(".diff-column .review-thread") == null).toBe(true)
        await click(document.querySelector(".diff-column")!, "Review")
        await click(dialog(), "Approve")
        expect(button(dialog(), "Submit review").hasAttribute("disabled")).toBe(true)
        await click(dialog(), "Cancel")
        api.pullRequestCommits = commits
        // Fetching the commits succeeds, but reading their comparison fails. Retry must use the new head.
        let read = api.readChanges
        api.readChanges = async (...args) =>
            args[2].source.kind == "refs"
                ? { ok: false, error: { code: "git.command-failed", message: "Unable to list files." } }
                : read(...args)
        await click(column, "Retry")
        await settle(app)
        expect(column.textContent).toContain("Unable to list files.")
        expect(thread().hasAttribute("disabled")).toBe(true)
        api.readChanges = read
        await click(column, "Retry")
        await settle(app)
        expect(thread().hasAttribute("disabled")).toBe(false)
        expect(document.querySelector(".diff-column .review-thread")).not.toBeNull()
        await click(column, "Review")
        await click(dialog(), "Approve")
        expect(button(dialog(), "Submit review").hasAttribute("disabled")).toBe(false)
    })

    test("a comment from the line menu marks drafts outdated when the pull request diff changes", async () => {
        let { api, details } = scenario({ columns: [{ kind: "pull-request", id: "pull-request:7", number: 7, title: "Add gears", width: 380 }] })
        let app = await startReactApp(api)
        await settle(app)
        let column = pullRequestColumn()!
        let click = (within: Element, name: string) => app.act(() => press(button(within, name)))
        let dialog = () => document.querySelector<HTMLElement>(".review-dialog")!
        await click(column, "Open diff column")
        await settle(app)
        let shadow = document.querySelector(".diff-column .pierre-diff")!.shadowRoot!
        let line = () => shadow.querySelector<HTMLElement>("[data-line][data-line-type*='deletion']")
        for (let i = 0; i < 150 && !line(); i++)
            await settle(app, 10)
        await app.act(() => line()!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, composed: true, cancelable: true, button: 2 })))
        let item = [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find(element => element.textContent.includes("Add review comment"))
        await app.act(() => press(item!))
        expect(dialog().textContent).toContain("src/file.txt:1 (deleted)")
        await app.act(() => type(dialog().querySelector("textarea")!, "Keep this."))
        await click(dialog(), "Add to review")
        await click(column, "Review (1)")
        expect(button(dialog(), "Submit review").hasAttribute("disabled")).toBe(false)
        details.headObjectId = "e".repeat(40)
        await app.act(() => app.controller.pullRequests.refresh())
        await settle(app)
        expect(button(dialog(), "Submit review").hasAttribute("disabled")).toBe(true)
        expect(dialog().textContent).toContain("The diff changed")
        expect(document.querySelector(".diff-column .review-draft") == null).toBe(true)
        await click(dialog(), "Cancel")
        await click(column, "Review (1)")
        expect(dialog().textContent).toContain("Keep this.")
        expect(dialog().textContent).toContain("Outdated")
        expect(button(dialog(), "Submit review").hasAttribute("disabled")).toBe(true)
        await click(dialog(), "Remove")
        await click(dialog(), "Approve")
        expect(button(dialog(), "Submit review").hasAttribute("disabled")).toBe(false)
    })

    test("posting comments, conversation replies and thread replies keeps their destinations separate", async () => {
        let { api } = scenario({ columns: [{ kind: "pull-request", id: "pull-request:7", number: 7, title: "Add gears", width: 380 }] })
        let sent: PullRequestPost["post"][] = []
        api.postPullRequest = async (_id, { post }) => {
            sent.push(post)
            return { ok: true, value: undefined }
        }
        let app = await startReactApp(api)
        await settle(app)
        let column = pullRequestColumn()!
        await app.act(() => press(button(column, "2 comments")))
        await app.act(() => press(button(column, "Comment by hubot on src/file.txt:3")))
        await settle(app)
        let send = async (action: string, message: string, send: string) => {
            await app.act(() => press(button(column, action)))
            let dialog = document.querySelector<HTMLElement>(".review-dialog")!
            let field = dialog.querySelector("textarea")!
            await app.act(() => type(field, message))
            await app.act(() => press(button(dialog, send)))
            await settle(app)
        }
        await send("Comment", "Hello", "Post comment")
        let card = column.querySelector(".pull-request-comment")!
        let input = card.querySelector("textarea")!
        await app.act(() => {
            input.focus()
            // Clicking the start of the empty field can put the caret before the mention.
            input.setSelectionRange(0, 0)
        })
        await app.act(() => new Promise(resolve => requestAnimationFrame(resolve)))
        expect(input.value).toBe("@hubot ")
        expect(input.selectionStart).toBe(input.value.length)
        expect(button(card, "Send reply (Ctrl+Enter)").hasAttribute("disabled")).toBe(true)
        await app.act(() => type(input, input.value + "Thanks"))
        await app.act(() => press(button(card, "Send reply (Ctrl+Enter)")))
        await settle(app)
        expect(input.value).toBe("")
        let field = document.querySelector<HTMLTextAreaElement>(".diff-column .review-reply textarea")!
        await app.act(() => type(field, "Three is enough"))
        await app.act(() => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true })))
        await settle(app)
        await send("Review", "Looks good", "Submit review")
        expect(sent).toMatchObject([{ kind: "comment", body: "Hello" }, { kind: "comment", replyTo: "20", body: "@hubot Thanks" }, {
            kind: "reply",
            threadId: "thread",
            body: "Three is enough",
        }, { kind: "review", event: "comment", body: "Looks good", comments: [] }])
    })

    test("a code comment opens its only reply field in the diff and keeps the draft on failure", async () => {
        let { api } = scenario({ columns: [{ kind: "pull-request", id: "pull-request:7", number: 7, title: "Add gears", width: 380 }] })
        let sent: string[] = []
        api.postPullRequest = async (_id, { post }) => {
            sent.push(post.body)
            return sent.length == 1 ? { ok: false, error: { code: "failed", message: "Try later." } } : { ok: true, value: undefined }
        }
        let app = await startReactApp(api)
        await settle(app)
        let column = pullRequestColumn()!
        await app.act(() => press(button(column, "2 comments")))
        let other = column.querySelector<HTMLTextAreaElement>(".pull-request-comment textarea")!
        let thread = column.querySelector(".pull-request-thread")!
        expect(thread.querySelector("textarea") == null).toBe(true)
        await app.act(() => type(other, "Another reply"))
        await app.act(() => press(button(thread, "Comment by hubot on src/file.txt:3")))
        await settle(app)
        let diff = document.querySelector(".diff-column .review-reply")!
        let field = diff.querySelector("textarea")!
        await app.act(() => type(field, "First"))
        let enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })
        await app.act(() => field.dispatchEvent(enter))
        expect(enter.defaultPrevented).toBe(false)
        expect(sent).toHaveLength(0)
        let message = "First\nSecond"
        await app.act(() => type(field, message))
        await app.act(() => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true })))
        await settle(app)
        expect(diff.querySelector("[role=alert]")?.textContent).toBe("Try later.")
        expect(field.value).toBe(message)
        await app.act(() => press(button(diff, "Send reply (Ctrl+Enter)")))
        await settle(app)
        expect(sent).toEqual([message, message])
        expect(field.value).toBe("")
        expect(other.value).toBe("Another reply")
    })

    test("the Pull Requests toggle shows once signed in for a repository on GitHub, and its panel lists others' open pull requests", async () => {
        let { api, listed } = scenario()
        let app = await startReactApp(api)
        await settle(app)
        expect(panel() == null).toBe(true)

        await app.act(() => press(button(document.body, "Show Pull Requests")))
        await settle(app)

        expect(listed).toEqual([{ remote: "origin", author: "others", state: "open", query: "" }])
        expect(rows().map(row => row.textContent)).toEqual([expect.stringContaining("Add gears")])
        expect(panel()!.textContent).toContain("1 pull request")
        expect(panel()!.textContent).toContain("octo/widgets")

        // The panel's own Close button hides it, as the header's toggle does.
        await app.act(() => press(button(panel()!, "Close Pull Requests")))
        expect(panel() == null).toBe(true)
        expect(button(document.body, "Show Pull Requests").getAttribute("aria-pressed")).toBe("false")
    })

    test("the panel lists again by the author, status, and search chosen, and shows more when asked", async () => {
        let { api, listed } = scenario({ next: "page-2" })
        let app = await startReactApp(api)
        await settle(app)
        await app.act(() => press(button(document.body, "Show Pull Requests")))
        await settle(app)
        let choose = async (from: string, to: string) => {
            await app.act(() => press(button(panel()!, from)))
            await app.act(() => press([...document.querySelectorAll<HTMLElement>("[role=option]")].find(element => element.textContent == to)!))
            await settle(app)
        }

        await choose("Everyone but me", "Me")
        await choose("Open", "Merged")
        await app.act(() => type(panel()!.querySelector<HTMLInputElement>("input[type=search]")!, "gears"))
        await settle(app, 350)
        await app.act(() => press(button(panel()!, "Show more of 60")))
        await settle(app)

        expect(listed.slice(1)).toEqual([
            { remote: "origin", author: "mine", state: "open", query: "" },
            { remote: "origin", author: "mine", state: "merged", query: "" },
            { remote: "origin", author: "mine", state: "merged", query: "gears" },
            { remote: "origin", author: "mine", state: "merged", query: "gears", after: "page-2" },
        ])
    })

    test("double-clicking a pull request opens its column with its description, its comments behind a disclosure, and its files", async () => {
        let { api, graph, saved, sources } = scenario()
        let app = await startReactApp(api)
        await settle(app)
        await app.act(() => press(button(document.body, "Show Pull Requests")))
        await settle(app)

        await app.act(() => doubleClick(rows()[0]!.querySelector<HTMLElement>(".pull-request-row-title")!))
        await settle(app)

        let column = pullRequestColumn()!
        expect(column.getAttribute("aria-label")).toBe("#7 Add gears")
        expect(column.textContent).toContain("Adds gears to the widget.")
        expect(column.textContent).toContain("feature/laneway")
        expect(button(column, "2 comments").getAttribute("aria-expanded")).toBe("false")
        expect(sources).toContainEqual({
            kind: "refs",
            from: { kind: "commit", objectId: graph.branches[0]!.tip },
            to: { kind: "commit", objectId: graph.branches[1]!.tip },
        })
        expect(column.querySelector("[aria-label='Files changed in pull request #7']") != null).toBe(true)
        // The files have a heading of their own, which the folded conversation's would otherwise seem to be.
        expect(column.querySelector(".pull-request-files-heading")?.textContent).toBe("2 files")
        expect(saved().repositories[0]).toMatchObject({ columns: expect.arrayContaining([expect.objectContaining({ kind: "pull-request", number: 7 })]) })

        await app.act(() => press(button(column, "2 comments")))

        expect(button(column, "2 comments").getAttribute("aria-expanded")).toBe("true")
        expect(column.querySelector("[aria-label='Comment by hubot']")?.textContent).toContain("Looks good")
        // The Markdown parser loads with the first document drawn, which shows as its text until then.
        for (let tries = 0; tries < 100 && column.querySelector("[aria-label='Comment by hubot'] details") == null; tries++)
            await app.act(() => new Promise(resolve => setTimeout(resolve, 20)))
        // A section a comment folds away holds the blocks down to its closing tag, as it does on GitHub.
        let folded = column.querySelector<HTMLDetailsElement>("[aria-label='Comment by hubot'] details")
        expect(folded?.open).toBe(false)
        expect(folded?.querySelector("summary")?.textContent).toBe("Test log")
        expect(folded?.querySelector("strong")?.textContent).toBe("green")

        // Reading the pull request again leaves a section as its reader left it.
        folded!.open = true
        await app.act(() => press(button(document.body, "Refresh pull requests")))
        await settle(app)

        expect(folded!.isConnected && folded!.open).toBe(true)
        expect(button(column, "Comment by hubot on src/file.txt:3").textContent).toContain("Why three?")
    })

    test("code threads share their review's card, even across other comments and when a review has no summary", async () => {
        let { api, details, said } = scenario({ columns: [{ kind: "pull-request", id: "pull-request:7", number: 7, title: "Add gears", width: 380 }] })
        let code = (reviewId: string, line: number, ...comments: ReturnType<typeof said>[]) => ({
            kind: "thread" as const,
            thread: { id: "thread" + line, reviewId, path: "src/file.txt", line, side: "new" as const, resolved: false, outdated: false, comments },
        })
        details.discussion = [
            code("review", 1, said("first", "First line"), said("answer", "Fixed")),
            { kind: "comment", comment: said("aside", "Unrelated") },
            { kind: "comment", comment: { ...said("review", "Check this"), review: "changes-requested" }, replies: [said("reply", "Thanks")] },
            code("silent", 2, said("second", "Second line")),
            code("review", 3, said("third", "Third line")),
            code("silent", 4, said("fourth", "Fourth line")),
        ]
        let app = await startReactApp(api)
        await settle(app)
        let column = pullRequestColumn()!
        await app.act(() => press(button(column, "8 comments")))
        let cards = [...column.querySelectorAll(".pull-request-discussion > li")]
        expect(cards.map(card => [...card.querySelectorAll(".pull-request-thread-text")].map(row => row.textContent))).toEqual([[], [
            "First line",
            "Fixed",
            "Third line",
        ], ["Second line", "Fourth line"]])
        expect(cards[0]!.textContent).toContain("Unrelated")
        expect(cards[1]!.textContent).toContain("Check this")
        expect(cards[1]!.querySelector(".pull-request-replies")?.textContent).toContain("Thanks")
        expect(cards[1]!.querySelectorAll("textarea")).toHaveLength(1)
        expect(cards[1]!.querySelector("textarea")?.placeholder).toBe("Reply to review…")
        expect(cards[2]!.querySelector("textarea") == null).toBe(true)
        await app.act(() => press(button(cards[1]!, "Comment by hubot on src/file.txt:1")))
        await settle(app)
        expect(document.querySelector(".diff-column .review-thread[data-current]")?.textContent).toContain("Fixed")
        expect(document.querySelectorAll(".diff-column .review-thread")).toHaveLength(4)
    })

    test("only clipped code comments show a short plain-text preview and the diff keeps the whole thread", async () => {
        let { api, details, said } = scenario({ columns: [{ kind: "pull-request", id: "pull-request:7", number: 7, title: "Add gears", width: 380 }] })
        let comments = [
            said("first", "**Check the `total` calculation**\n\nMore context.\n\n<details><summary>Steps</summary>Try again.</details>"),
            said("answer", "Thanks."),
            said("more", "Very long reply. ".repeat(100)),
        ]
        details.discussion = [{ kind: "thread", thread: { id: "t", path: "src/file.txt", line: 1, side: "new", resolved: false, outdated: false, comments } }]
        let app = await startReactApp(api)
        await settle(app)
        let column = pullRequestColumn()!
        await app.act(() => press(button(column, "3 comments")))
        let rows = column.querySelectorAll<HTMLElement>(".pull-request-thread-row")
        // Happy DOM has no layout. Only the first comment overflows its row.
        Object.defineProperty(rows[0]!.querySelector(".pull-request-thread-text")!, "scrollWidth", { value: 200 })
        await app.act(() => hover(rows[0]!))
        await settle(app, 1800)
        expect(document.querySelector("[role=tooltip]")?.textContent).toBe("Check the total calculation")
        await app.act(() => hover(rows[1]!, rows[0]!))
        await settle(app, 400)
        expect(document.querySelector("[role=tooltip]") == null).toBe(true)
        let preview = rows[2]!.getAttribute("aria-description")!
        expect(preview.length).toBeLessThanOrEqual(120)
        expect(preview).toEndWith("reply.…")
        await app.act(() => press(rows[0]!.querySelector("button")!))
        await settle(app)
        expect(document.querySelector(".review-thread-comments")?.textContent).toContain("More context.")
        expect(document.querySelector(".review-thread-comments summary")?.textContent).toBe("Steps")
    })

    test("a comment on the diff is one line that opens its line in the diff column, or only its file once the diff has moved on from the line", async () => {
        let { api, details, said } = scenario()
        let thread = (id: string, path: string, place: { line: number; side?: "old" | "new" }, ...comments: ReturnType<typeof said>[]) => ({
            kind: "thread" as const,
            thread: { id, path, ...place, resolved: false, outdated: !place.side, comments },
        })
        details.discussion = [
            thread(
                "current",
                "src/file.txt",
                { line: 1, side: "old" },
                said("ask", "Why **three** `gears`?\n\nSee [the spec](https://example.com/spec)."),
                said("answer", "One each."),
            ),
            thread("past-the-end", "src/file.txt", { line: 30, side: "new" }, said("beyond", "And this?")),
            thread("moved-on", "other.txt", { line: 9 }, said("stale", "Rename this.")),
        ]
        let app = await startReactApp(api)
        await settle(app)
        await app.act(() => press(button(document.body, "Show Pull Requests")))
        await settle(app)
        await app.act(() => doubleClick(rows()[0]!.querySelector<HTMLElement>(".pull-request-row-title")!))
        await settle(app)
        let column = pullRequestColumn()!
        await app.act(() => press(button(column, "4 comments")))
        let diffColumn = () => app.controller.inspection.snapshot().auxiliary["pull-request:7"]?.find(view => view.kind == "diff")

        let ask = button(column, "Comment by hubot on src/file.txt:1")
        let inspection = app.controller.inspection
        let filter = () => inspection.snapshot().columns["pull-request:7"]?.filter
        await app.act(() => inspection.setFilter("pull-request:7", { text: "src", status: "all" }))
        // The author's initial stands in for a picture that hasn't been downloaded.
        expect(ask.textContent).toBe("HhubotWhy three gears? See the spec.file.txt:1")
        await app.act(() => press(ask))
        await settle(app)

        expect(diffColumn()?.focus).toMatchObject({ path: "src/file.txt", line: 1, side: "deletions" })
        expect(filter()?.text).toBe("src")
        let marked = () => document.querySelector(".diff-column .pierre-diff")?.shadowRoot?.querySelector("[data-line='1'][data-revealed]")
        for (let attempt = 0; attempt < 200 && !marked(); attempt++)
            await app.act(() => new Promise(resolve => setTimeout(resolve, 10)))
        expect(marked()?.getAttribute("data-line-type")).toBe("change-deletion")

        // A line the file's diff doesn't have gives way to the file.
        await app.act(() => press(button(column, "Comment by hubot on src/file.txt:30")))
        for (let attempt = 0; attempt < 200 && diffColumn()?.focus?.line != undefined; attempt++)
            await app.act(() => new Promise(resolve => setTimeout(resolve, 10)))
        expect(diffColumn()?.focus).toMatchObject({ path: "src/file.txt" })
        expect(diffColumn()?.focus?.line).toBeUndefined()

        await app.act(() => press(button(column, "Comment by hubot on other.txt:9")))
        await settle(app)

        expect(diffColumn()?.focus?.path).toBe("other.txt")
        expect(filter()).toBeUndefined()
        expect(document.querySelector("[data-diff-path='other.txt'] .review-reply textarea")).not.toBeNull()
        expect(diffColumn()?.focus?.line).toBeUndefined()
    })

    test("an unchanged file opens for replies on demand even while the changed files are still loading", async () => {
        let { api } = scenario({
            columns: [{ kind: "pull-request", id: "pull-request:7", number: 7, title: "Add gears", width: 380 }],
            paths: Array.from({ length: 9 }, (_, i) => `file-${i}.txt`),
        })
        let sent: PullRequestPost["post"][] = []
        api.postPullRequest = async (_id, { post }) => {
            sent.push(post)
            return { ok: true, value: undefined }
        }
        let read = api.readFileDiff
        let delayed = Promise.withResolvers<void>()
        api.readFileDiff = async (id, requestId, request) => {
            if (!request.unchanged) {
                await delayed.promise
                return read(id, requestId, request)
            }
            return {
                ok: true,
                page: {
                    file: unchangedFile(request.path),
                    source: request.source,
                    view: "combined",
                    version: "unchanged",
                    lines: [{ id: 0, kind: "context", text: "Still here", oldLine: 3, newLine: 3, hunk: 0 }],
                    selectable: false,
                    summary: [],
                },
            }
        }
        let app = await startReactApp(api)
        await settle(app)
        let column = pullRequestColumn()!
        await app.act(() => press(button(column, "Open diff column")))
        await app.act(() => press(button(column, "2 comments")))
        let file = () => document.querySelector("[data-diff-path='src/file.txt']")
        expect(file() == null).toBe(true)
        await app.act(() => press(button(column, "Comment by hubot on src/file.txt:3")))
        await settle(app)
        expect(column.querySelector(".pull-request-files-heading")?.textContent).toBe("9 files")
        expect(file()?.querySelector(".diff-toolbar")?.textContent).toContain("Unchanged")
        await app.act(() => delayed.resolve())
        let root = () => file()?.querySelector(".pierre-diff")?.shadowRoot
        for (let i = 0; i < 150 && !root()?.querySelector("[data-line]"); i++)
            await settle(app, 10)
        expect(root()?.querySelector("[data-line]")?.textContent).toContain("Still here")
        expect(root()?.querySelector(".add-note") == null).toBe(true)
        let field = file()!.querySelector<HTMLTextAreaElement>(".diff-notes[data-apart] .review-reply textarea")!
        await app.act(() => type(field, "Restored"))
        await app.act(() => press(button(file()!, "Send reply (Ctrl+Enter)")))
        await settle(app)
        expect(sent).toEqual([{ kind: "reply", threadId: "thread", body: "Restored" }])
    })

    test("a pull request's diff column shows its comments on the diff folded under their lines, and whole once pressed or gone to", async () => {
        let { api, details, said } = scenario()
        let thread = (
            id: string,
            path: string,
            place: { line?: number; side?: "old" | "new"; resolved?: boolean },
            ...comments: ReturnType<typeof said>[]
        ) => ({
            kind: "thread" as const,
            thread: {
                id,
                path,
                line: place.line,
                side: place.side,
                resolved: place.resolved ?? false,
                outdated: !place.side && place.line != undefined,
                comments,
            },
        })
        details.discussion = [
            thread("removed", "src/file.txt", { line: 1, side: "old" }, said("ask", "Why **three** gears?"), said("answer", "One each.")),
            thread("added", "src/file.txt", { line: 1, side: "new", resolved: true }, said("settled", "Settled.")),
            thread("removed-too", "src/file.txt", { line: 1, side: "old" }, said("also", "And why old?")),
            thread("past-the-end", "src/file.txt", { line: 30, side: "new" }, said("beyond", "And this?")),
            thread("moved-on", "other.txt", { line: 9 }, said("stale", "Rename this.")),
            thread("whole-file", "other.txt", {}, said("file", "Is this file needed?")),
            thread("gone", "gone.txt", { line: 1, side: "new" }, said("lost", "Why delete it?")),
        ]
        let app = await startReactApp(api)
        await settle(app)
        await app.act(() => press(button(document.body, "Show Pull Requests")))
        await settle(app)
        await app.act(() => doubleClick(rows()[0]!.querySelector<HTMLElement>(".pull-request-row-title")!))
        await settle(app)
        await app.act(() => press(button(pullRequestColumn()!, "8 comments")))

        // Going to a comment from the Pull Request Column arrives with it whole.
        await app.act(() => press(button(pullRequestColumn()!, "Comment by hubot on src/file.txt:1")))
        await settle(app)

        let diffColumn = document.querySelector<HTMLElement>(".diff-column")!
        let file = (path: string) => diffColumn.querySelector<HTMLElement>(`[data-diff-path='${path}']`)!
        let threads = (within: Element) =>
            [...within.querySelectorAll<HTMLElement>(".review-thread-summary")].map(summary =>
                `${summary.getAttribute("aria-expanded") == "true" ? "whole" : "folded"}: ${summary.textContent}`
            )
        let under = (slot: string) => file("src/file.txt").querySelector(`.pierre-diff > [slot='${slot}']`)!
        // Comments on one line share the row under it, and one about a line the diff doesn't draw sits above the lines.
        expect(threads(under("annotation-additions-1"))).toEqual(["folded: HhubotSettled.Resolved"])
        expect(threads(under("annotation-deletions-1"))).toEqual(["whole: 2 comments", "folded: HhubotAnd why old?"])
        expect(under("annotation-deletions-1").querySelector(".review-thread[data-current]")?.textContent).toContain("One each.")
        expect(threads(file("src/file.txt").querySelector(".diff-notes[data-apart]")!)).toEqual(["folded: HhubotAnd this?Line 30"])
        // A comment the diff has moved on from names no line of this diff's, and shows above its file's lines with one about the file.
        expect(threads(file("other.txt").querySelector(".diff-notes[data-apart]")!)).toEqual([
            "folded: HhubotRename this.Outdated",
            "folded: HhubotIs this file needed?",
        ])
        expect(file("other.txt").querySelector(".pierre-diff > [slot]") == null).toBe(true)
        // The pull request no longer changes the last one's file.
        expect(diffColumn.textContent).not.toContain("Why delete it?")

        await app.act(() => press(button(diffColumn, "Comment by hubot on line 30")))

        expect(threads(file("src/file.txt").querySelector(".diff-notes[data-apart]")!)).toEqual(["whole: 1 commentLine 30"])
        expect(file("src/file.txt").querySelector(".diff-notes[data-apart] [aria-label='Comment by hubot']")?.textContent).toContain("And this?")

        // N and P step through them as the column shows them: down each file's rows, a removed line's before the added
        // line's under it, and on into the next file, around from the last to the first.
        let current = () => diffColumn.querySelector(".review-thread[data-current] .review-thread-comments")?.textContent
        let key = (key: string) =>
            app.act(() => {
                file("other.txt").querySelector(".pierre-diff")!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
            })
        let stepped: (string | undefined)[] = []
        for (let step of ["n", "n", "n", "n", "n", "p", "p"]) {
            await key(step)
            await settle(app)
            stepped.push(current()?.replace("HhubotJan 2", ""))
        }
        expect(stepped).toEqual(["And why old?", "Settled.", "Rename this.", "Is this file needed?", "And this?", "Is this file needed?", "Rename this."])

        // Stepping through them all has left each whole, until it is pressed again.
        expect(threads(diffColumn).filter(thread => thread.startsWith("whole"))).toHaveLength(6)
        await app.act(() => press(button(file("src/file.txt"), "Comment by hubot on line 30")))
        expect(threads(file("src/file.txt").querySelector(".diff-notes[data-apart]")!)).toEqual(["folded: HhubotAnd this?Line 30"])

        // Reading the pull request again leaves them as their reader left them.
        await app.act(() => press(button(document.body, "Refresh pull requests")))
        await settle(app)

        expect(threads(diffColumn).filter(thread => thread.startsWith("whole"))).toHaveLength(5)
        expect(current()).toContain("Rename this.")
    })

    test("a comment's answers show under it in its card", async () => {
        let { api, details, said } = scenario()
        details.discussion = [{
            kind: "comment",
            comment: { ...said("review", "Needs spacing."), review: "changes-requested" },
            replies: [{ ...said("fixed", "@hubot fixed"), author: { login: "monalisa" } }, said("kept", "Keep the headings.\n\n<!-- linear:replyTo:20 -->")],
        }, { kind: "comment", comment: said("other", "Unrelated.") }]
        let app = await startReactApp(api)
        await settle(app)
        await app.act(() => press(button(document.body, "Show Pull Requests")))
        await settle(app)
        await app.act(() => doubleClick(rows()[0]!.querySelector<HTMLElement>(".pull-request-row-title")!))
        await settle(app)
        let column = pullRequestColumn()!

        await app.act(() => press(button(column, "4 comments")))

        let cards = [...column.querySelectorAll(".pull-request-comment")].map(card =>
            [...card.querySelectorAll("[aria-label^='Comment by']")].map(comment =>
                `${comment.closest(".pull-request-replies") ? "reply" : "comment"} by ${comment.getAttribute("aria-label")!.slice(11)}`
            )
        )
        expect(cards).toEqual([["comment by hubot", "reply by monalisa", "reply by hubot"], ["comment by hubot"]])
        expect(column.querySelector(".pull-request-comment")!.querySelectorAll("textarea")).toHaveLength(1)
        // The mark Linear leaves to say what a reply answers isn't part of what it says.
        expect(column.textContent).toContain("Keep the headings.")
        expect(column.textContent).not.toContain("linear:replyTo")
    })

    test("the left and right arrow keys step an enlarged picture through the pictures of the description and the comments, folded away or not, going round at the ends", async () => {
        let { api, details, said } = scenario()
        details.body = "Adds gears.\n\n![Before](https://example.test/before.png)"
        details.discussion = [{
            kind: "comment",
            comment: said("first", "![After](https://example.test/after.png)"),
            replies: [said("reply", "![Fixed](https://example.test/fixed.png)")],
        }, { kind: "comment", comment: said("second", "No picture here.") }]
        api.readRemoteImage = async () => ({ ok: true, bytes: new Uint8Array([137, 80, 78, 71]), mimeType: "image/png" })
        let app = await startReactApp(api)
        await settle(app)
        await app.act(() => press(button(document.body, "Show Pull Requests")))
        await settle(app)
        await app.act(() => doubleClick(rows()[0]!.querySelector<HTMLElement>(".pull-request-row-title")!))
        await settle(app)
        let column = pullRequestColumn()!
        // The Markdown parser loads with the first document drawn, and each picture is downloaded.
        for (let tries = 0; tries < 100 && column.querySelectorAll(".markdown-picture-button").length < 3; tries++)
            await app.act(() => new Promise(resolve => setTimeout(resolve, 20)))
        expect(button(column, "3 comments").getAttribute("aria-expanded")).toBe("false")
        let lightbox = () => document.querySelector<HTMLElement>(".picture-lightbox")
        let enlarged = () => [lightbox()!.getAttribute("aria-label"), lightbox()!.querySelector("img")!.getAttribute("src")]
        let inPage = (label: string) => [`${label} enlarged`, button(column, `Enlarge ${label}`).querySelector("img")!.getAttribute("src")]
        let key = (name: string) => app.act(() => void lightbox()!.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })))

        await app.act(() => press(button(column, "Enlarge Before")))
        expect(enlarged()).toEqual(inPage("Before"))

        await key("ArrowRight")
        expect(enlarged()).toEqual(inPage("After"))
        await key("ArrowRight")
        expect(enlarged()).toEqual(inPage("Fixed"))
        await key("ArrowRight")
        expect(enlarged()).toEqual(inPage("Before"))
        await key("ArrowLeft")
        expect(enlarged()).toEqual(inPage("Fixed"))
        // The buttons at the window's sides do the same.
        await app.act(() => press(button(lightbox()!, "Previous picture")))
        expect(enlarged()).toEqual(inPage("After"))
        await app.act(() => press(button(lightbox()!, "Next picture")))
        expect(enlarged()).toEqual(inPage("Fixed"))
        expect(new Set(["Before", "After", "Fixed"].map(label => inPage(label)[1])).size).toBe(3)

        await app.act(() => press(button(lightbox()!, "Close")))
        expect(lightbox() == null).toBe(true)
    })

    test("authors show their pictures beside their names, downloaded once each, and their initial where there is none", async () => {
        let { api, details, said } = scenario()
        let hubot = { login: "hubot", avatarUrl: "https://avatars.example/hubot?s=64" }
        details.author = hubot
        details.discussion = [{ kind: "comment", comment: { ...said("first", "Thanks."), author: hubot } }, {
            kind: "comment",
            comment: { ...said("second", "Welcome."), author: { login: "monalisa" } },
        }, {
            kind: "thread",
            thread: {
                id: "thread",
                path: "src/file.txt",
                line: 1,
                side: "new",
                resolved: false,
                outdated: false,
                comments: [{ ...said("line", "Why?"), author: hubot }],
            },
        }]
        let downloaded: string[] = []
        api.readRemoteImage = async url => {
            downloaded.push(url)
            return { ok: true, bytes: new Uint8Array([137, 80, 78, 71]), mimeType: "image/png" }
        }
        let app = await startReactApp(api)
        await settle(app)
        await app.act(() => press(button(document.body, "Show Pull Requests")))
        await settle(app)
        await app.act(() => doubleClick(rows()[0]!.querySelector<HTMLElement>(".pull-request-row-title")!))
        await settle(app)
        let column = pullRequestColumn()!
        await app.act(() => press(button(column, "3 comments")))
        await settle(app)

        let pictures = (within: Element) =>
            [...within.querySelectorAll<HTMLElement>(".avatar")].map(avatar => avatar.querySelector("img")?.src.slice(0, 5) ?? avatar.textContent)
        expect(pictures(column.querySelector(".pull-request-summary")!)).toEqual(["blob:"])
        expect(pictures(column.querySelector(".pull-request-discussion")!)).toEqual(["blob:", "M", "blob:"])
        expect(downloaded).toEqual(["https://avatars.example/hubot?s=64"])
    })

    test("a commit by someone GitHub knows shows their picture, as do their commits that were never pushed", async () => {
        let { api, graph } = scenario()
        graph.authorIdentities = { primary: "developer@example.test", secondary: [] }
        let commit = (digit: string, subject: string, authorName: string, authorEmail: string, remote: boolean) => ({
            objectId: digit.repeat(40),
            parentIds: ["1".repeat(40)],
            subject,
            authorName,
            authorEmail,
            authoredAt: 1788566400,
            remote,
        })
        api.readBranchHistory = async (_repositoryId, request) => ({
            ok: true,
            page: {
                branchRef: request.branchRef,
                tip: request.tip,
                baseTips: request.baseTips,
                commits: [
                    commit("4", "Not pushed", "Alex Rivera", "alex@example.test", false),
                    commit("5", "Pushed", "Alex Rivera", "alex@example.test", true),
                    commit("6", "A stranger's", "Sam Doe", "sam@example.test", true),
                    commit("7", "Mine", "Developer", "developer@example.test", true),
                ],
            },
        })
        let asked: string[][] = []
        api.commitAuthors = async (_repositoryId, { objectIds }) => {
            asked.push(objectIds)
            return { ok: true, value: { ["5".repeat(40)]: { login: "arivera", avatarUrl: "https://avatars.example/arivera?s=64" }, ["6".repeat(40)]: null } }
        }
        api.readRemoteImage = async () => ({ ok: true, bytes: new Uint8Array([137, 80, 78, 71]), mimeType: "image/png" })
        let app = await startReactApp(api)
        await settle(app)

        let badges = [...document.querySelectorAll<HTMLElement>(".commit-trail .trail-commit")].map(row => {
            let badge = row.querySelector<HTMLElement>(".commit-author")
            return [
                row.querySelector(".commit-subject")?.textContent,
                badge?.querySelector("img")?.src.slice(0, 5) ?? badge?.textContent,
                badge?.getAttribute("aria-description"),
            ]
        })
        expect(badges).toEqual([
            ["Not pushed", "blob:", "Alex Rivera <alex@example.test>\narivera on GitHub"],
            ["Pushed", "blob:", "Alex Rivera <alex@example.test>\narivera on GitHub"],
            ["A stranger's", "SD", "Sam Doe <sam@example.test>"],
            ["Mine", undefined, undefined],
        ])
        // One pushed commit of each author's says who they are; the developer's own aren't asked about.
        expect(asked).toEqual([["5".repeat(40), "6".repeat(40)]])
    })

    test("a branch with a pull request shows its marker on the Branch Graph and a button in its column's header, which open its column", async () => {
        let { api, graph } = scenario()
        Object.assign(graph.branches[1]!, { ahead: 2, behind: 1, upstreamTip: "4".repeat(40) })
        let app = await startReactApp(api)
        await settle(app)
        let branchColumn = document.querySelector<HTMLElement>("article.column")!

        await app.act(() => press(button(branchColumn, "Open pull request #7")))
        await settle(app)

        expect(pullRequestColumn() != null).toBe(true)

        await app.act(() => press(button(pullRequestColumn()!, "Close column")))
        await app.act(() => press(button(document.body, "Show Branch Graph")))
        let marker = button(document.querySelector("[aria-label='Branch Graph']")!, "Pull request #7")
        let label = marker.closest(".graph-label")
        expect(label?.querySelector(".graph-name")?.textContent).toBe("feature/laneway")
        expect(label?.querySelector(".worktree")?.textContent).toBe("inspection")
        expect(label?.querySelector(".divergence")?.textContent).toBe("↑2 ↓1")
        await app.act(() => press(marker))
        await settle(app)

        expect(pullRequestColumn() != null).toBe(true)
    })

    test("a pull request column's GitHub button opens the pull request's page", async () => {
        let { api, opened } = scenario({ columns: [{ kind: "pull-request", id: "pull-request:7", number: 7, title: "Add gears", width: 380 }] })
        let app = await startReactApp(api)
        await settle(app)

        await app.act(() => press(button(pullRequestColumn()!, "Open on GitHub")))

        expect(opened).toEqual(["https://github.com/octo/widgets/pull/7"])
    })

    test("a pull request that can't be read says why, and reads again on Retry", async () => {
        let attempts = 0
        let { api, details } = scenario({ columns: [{ kind: "pull-request", id: "pull-request:7", number: 7, title: "Add gears", width: 380 }] })
        api.readPullRequest = async () =>
            attempts++ == 0 ? { ok: false, error: { code: "failed", message: "Couldn't reach GitHub." } } : { ok: true, value: details }
        let app = await startReactApp(api)
        await settle(app)
        expect(pullRequestColumn()!.querySelector("[role=alert]")?.textContent).toContain("Couldn't reach GitHub.")

        await app.act(() => press(button(pullRequestColumn()!, "Retry")))
        await settle(app)

        expect(pullRequestColumn()!.querySelector("[role=alert]") == null).toBe(true)
        expect(pullRequestColumn()!.textContent).toContain("Adds gears to the widget.")
    })

    test("a repository on GitHub offers to sign in while signed out, and Don't ask again saves that", async () => {
        let { api, dismissed } = scenario({ github: signedOut })
        let app = await startReactApp(api)
        await settle(app)
        let offer = document.querySelector("[aria-label='Sign in to GitHub']")!
        expect(offer.textContent).toContain("This repository is on GitHub")
        expect([...document.querySelectorAll("button")].some(element => element.getAttribute("aria-label") == "Show Pull Requests")).toBe(false)

        await app.act(() => press(button(offer, "Don't ask again")))

        expect(document.querySelector("[aria-label='Sign in to GitHub']") == null).toBe(true)
        expect(dismissed()).toBe(1)
    })

    test("the offer doesn't show once it was turned down for good", async () => {
        let { api } = scenario({ github: signedOut, offerDismissed: true })
        let app = await startReactApp(api)
        await settle(app)

        expect(document.querySelector("[aria-label='Sign in to GitHub']") == null).toBe(true)
    })

    test("signing in from the offer shows GitHub's code in Settings, and lists pull requests once it is entered", async () => {
        let enter!: (result: GitHubSignInResult) => void
        let { api, opened, copied } = scenario({ github: signedOut })
        api.beginGitHubSignIn = async () => ({ ok: true, code: "ABCD-1234", page: "https://github.com/login/device", expiresAt: Date.now() + 900_000 })
        api.finishGitHubSignIn = () => new Promise(resolve => enter = resolve)
        let app = await startReactApp(api)
        await settle(app)

        await app.act(() => press(button(document.querySelector("[aria-label='Sign in to GitHub']")!, "Sign in")))
        await settle(app)
        let dialog = button(document.body, "Copy code and open GitHub").closest("[role=dialog]")!
        expect(dialog.textContent).toContain("ABCD-1234")

        await app.act(() => press(button(dialog, "Copy code and open GitHub")))
        await settle(app)
        expect(copied).toEqual(["ABCD-1234"])
        expect(opened).toEqual(["https://github.com/login/device"])

        await app.act(() => enter({ ok: true, state: signedIn }))
        await settle(app)

        expect(dialog.textContent).toContain("The Octocat (octocat)")
        expect(button(document.body, "Show Pull Requests") != null).toBe(true)
    })

    test("signing out hides the panel and leaves an open pull request column asking to sign in", async () => {
        let { api } = scenario({ columns: [{ kind: "pull-request", id: "pull-request:7", number: 7, title: "Add gears", width: 380 }] })
        let app = await startReactApp(api)
        await settle(app)
        await app.act(() => press(button(document.body, "Show Pull Requests")))
        await settle(app)

        await app.act(() => app.controller.github.signOut())
        await settle(app)

        expect(panel() == null).toBe(true)
        expect(pullRequestColumn()!.textContent).toContain("Sign in to GitHub to read this pull request.")
    })
})

function panel() {
    return document.querySelector<HTMLElement>("[aria-label='Pull Requests']")
}

function rows() {
    return [...panel()!.querySelectorAll<HTMLElement>("[aria-label='Pull requests'] [role=row]")]
}

function pullRequestColumn() {
    return document.querySelector<HTMLElement>("article.column[data-column-id='pull-request:7']")
}

/** Lets the reads an interaction started, and those they start in turn, settle; `pause` waits out a typing pause too. */
async function settle(app: { act(action: () => unknown): Promise<void> }, pause = 0) {
    for (let turn = 0; turn < 4; turn++)
        await app.act(() => new Promise(resolve => setTimeout(resolve, turn == 0 ? pause : 0)))
}

/**
 * A repository on GitHub whose `feature/laneway` branch, open in a column, is published and has pull request #7.
 * Signed in unless `github` says otherwise.
 */
function scenario(options: { github?: GitHubState; offerDismissed?: boolean; next?: string; columns?: WorkspaceColumn[]; paths?: string[] } = {}) {
    let inspected = inspectionScenario(options.paths)
    let { graph } = inspected
    let [main, feature] = graph.branches
    let upstream = "refs/remotes/origin/feature/laneway"
    Object.assign(feature!, { upstreamRef: upstream, upstreamTip: feature!.tip, remoteRefs: [upstream], refs: [...feature!.refs, upstream] })
    let repository = inspected.saved().repositories[0]!
    if (repository.status == "available")
        repository.columns.push(...options.columns ?? [])

    let summary: PullRequestSummary = {
        number: 7,
        title: "Add gears",
        url: "https://github.com/octo/widgets/pull/7",
        state: "open",
        draft: false,
        author: { login: "hubot" },
        headRef: "feature/laneway",
        headObjectId: feature!.tip,
        crossRepository: false,
        baseRef: "main",
        baseObjectId: main!.tip,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-02T00:00:00Z",
        comments: 2,
    }
    let said = (id: string, body: string) => ({ id, author: { login: "hubot" }, body, createdAt: "2026-01-02T00:00:00Z", url: `${summary.url}#${id}` })
    let details: PullRequestDetails = {
        ...summary,
        id: "PR_7",
        body: "Adds gears to the widget.",
        discussion: [{
            kind: "comment",
            comment: {
                ...said("review", "Looks good\n\n<details>\n<summary>Test log</summary>\n\nAll **green**.\n\n</details>\n"),
                databaseId: "20",
                review: "approved",
            },
        }, {
            kind: "thread",
            thread: { id: "thread", path: "src/file.txt", line: 3, side: "new", resolved: false, outdated: false, comments: [said("line", "Why three?")] },
        }],
        discussionTruncated: false,
    }

    let listed: PullRequestListRequest[] = []
    let sources: unknown[] = []
    let opened: string[] = []
    let copied: string[] = []
    let dismissals = 0
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => void copied.push(text) } })
    let api = fakeLaneway({
        ...inspected.api,
        getState: async () => {
            let state = await inspected.api.getState()
            return {
                ...state,
                github: options.github ?? signedIn,
                settings: { ...state.settings, ...options.offerDismissed ? { github: { signInPromptDismissed: true } } : {} },
            }
        },
        readChanges: async (id, requestId, request) => {
            let { source } = request
            sources.push(source)
            // Git resolves the refs for the inventory and the diffs subsequently read from it.
            if (source.kind == "refs" && source.from.kind == "commit" && source.to.kind == "commit") {
                let result = await inspected.api.readChanges(id, requestId, {
                    ...request,
                    source: { kind: "comparison", fromObjectId: source.from.objectId, toObjectId: source.to.objectId },
                })
                if (result.ok)
                    result.inventory.version = JSON.stringify(result.inventory.source)
                return result
            }
            return inspected.api.readChanges(id, requestId, request)
        },
        readFileDiff: async (id, requestId, request) => {
            let result = await inspected.api.readFileDiff(id, requestId, request)
            if (result.ok)
                result.page.version = JSON.stringify(request.source)
            return result
        },
        openLink: async url => void opened.push(url),
        signOutOfGitHub: async () => signedOut,
        dismissGitHubSignInPrompt: async () => {
            dismissals++
            return { ...(await inspected.api.getState()).settings, github: { signInPromptDismissed: true } }
        },
        providerRepository: async () => ({ provider: "github", owner: "octo", name: "widgets", url: "https://github.com/octo/widgets" }),
        listPullRequests: async (_repositoryId, request) => {
            listed.push(request)
            return {
                ok: true,
                value: { pullRequests: [summary], total: options.next ? 60 : 1, ...options.next && !request.after ? { next: options.next } : {} },
            }
        },
        // Each read answers with a copy, as GitHub does.
        readPullRequest: async () => ({ ok: true, value: structuredClone(details) }),
        branchPullRequests: async () => ({ ok: true, value: { "feature/laneway": summary } }),
        pullRequestCommits: async (_id, request) => ({ ok: true, value: { fromObjectId: main!.tip, toObjectId: request.headObjectId } }),
    })
    return { api, page: inspected.page, graph, saved: inspected.saved, listed, sources, opened, copied, details, said, dismissed: () => dismissals }
}
