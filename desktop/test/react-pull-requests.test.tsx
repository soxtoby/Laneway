import type { GitHubSignInResult, GitHubState, PullRequestDetails, PullRequestListRequest, PullRequestSummary, WorkspaceColumn } from "@laneway/shared"
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test"
import type { Window as HappyWindow } from "happy-dom"
import { button, doubleClick, installReactDom, press, startReactApp, stopReactApps, type } from "./react-dom"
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
            thread("gone", "gone.txt", { line: 1, side: "new" }, said("lost", "Why delete it?")),
        ]
        let app = await startReactApp(api)
        await settle(app)
        await app.act(() => press(button(document.body, "Show Pull Requests")))
        await settle(app)
        await app.act(() => doubleClick(rows()[0]!.querySelector<HTMLElement>(".pull-request-row-title")!))
        await settle(app)
        let column = pullRequestColumn()!
        await app.act(() => press(button(column, "5 comments")))
        let diffColumn = () => app.controller.inspection.snapshot().auxiliary["pull-request:7"]?.find(view => view.kind == "diff")

        let ask = button(column, "Comment by hubot on src/file.txt:1")
        // The author's initial stands in for a picture that hasn't been downloaded.
        expect(ask.textContent).toBe("HhubotWhy three gears? See the spec.file.txt:1")
        await app.act(() => press(ask))
        await settle(app)

        expect(diffColumn()?.focus).toMatchObject({ path: "src/file.txt", line: 1, side: "deletions" })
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
        expect(diffColumn()?.focus?.line).toBeUndefined()
        // The pull request no longer changes this file, so its comment has nowhere to go.
        expect(button(column, "Comment by hubot on gone.txt:1").hasAttribute("disabled")).toBe(true)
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
        let { api } = scenario()
        let app = await startReactApp(api)
        await settle(app)
        let branchColumn = document.querySelector<HTMLElement>("article.column")!

        await app.act(() => press(button(branchColumn, "Open pull request #7")))
        await settle(app)

        expect(pullRequestColumn() != null).toBe(true)

        await app.act(() => press(button(pullRequestColumn()!, "Close column")))
        await app.act(() => press(button(document.body, "Show Branch Graph")))
        await app.act(() => press(button(document.querySelector("[aria-label='Branch Graph']")!, "Pull request #7")))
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
function scenario(options: { github?: GitHubState; offerDismissed?: boolean; next?: string; columns?: WorkspaceColumn[] } = {}) {
    let inspected = inspectionScenario()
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
        body: "Adds gears to the widget.",
        discussion: [{
            kind: "comment",
            comment: { ...said("review", "Looks good\n\n<details>\n<summary>Test log</summary>\n\nAll **green**.\n\n</details>\n"), review: "approved" },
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
            sources.push(request.source)
            return inspected.api.readChanges(id, requestId, request)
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
        pullRequestCommits: async () => ({ ok: true, value: { fromObjectId: main!.tip, toObjectId: feature!.tip } }),
    })
    return { api, graph, saved: inspected.saved, listed, sources, opened, copied, details, said, dismissed: () => dismissals }
}
