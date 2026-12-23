import { openRepository } from "@laneway/git"
import { type ProviderRepository, PullRequestPostSchema } from "@laneway/shared"
import { afterAll, afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { GitHub, githubEndpoints, isAttachment, providerRepository } from "../src/main/github"
import { GitHubAccount, type TokenVault } from "../src/main/github-account"
import { GitHubError } from "../src/main/github-api"
import { readRemoteImage } from "../src/main/remote-images"

// A stand-in for GitHub: its device sign-in answers from `grants`, renewing a sign-in answers with `renew`, and its
// GraphQL API answers with `answer`. It sends whoever is signed in on from a picture attached to a comment to where the
// picture is stored, and tells anyone else there's no such picture.
let grants: object[] = []
let renewedWith: string[] = []
let renew: () => Response | Promise<Response> = () => Response.json({})
let device: object = {}
let asked: { authorization: string | null; query: string; variables: Record<string, unknown> }[] = []
let answer: (query: string, variables: Record<string, unknown>) => Response | object = () => ({})
let attachmentsAsked: { path: string; authorization: string | null }[] = []
let picture = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
let stored: { path: string; authorization: string | null }[] = []
let storage = Bun.serve({
    port: 0,
    fetch(request) {
        let { pathname, search } = new URL(request.url)
        stored.push({ path: pathname + search, authorization: request.headers.get("authorization") })
        return new Response(picture, { headers: { "content-type": "image/png" } })
    },
})
let server = Bun.serve({
    port: 0,
    async fetch(request) {
        let path = new URL(request.url).pathname
        if (path.startsWith("/user-attachments/assets/")) {
            attachmentsAsked.push({ path, authorization: request.headers.get("authorization") })
            if (request.headers.get("authorization") != "Bearer secret-token")
                return new Response("Not Found", { status: 404 })
            let sentTo = path.endsWith("/local") ? "file:///C:/Windows/win.ini" : `${storage.url.origin}/stored.png?signature=1`
            return new Response(null, { status: 302, headers: { location: sentTo } })
        }
        if (path == "/login/device/code")
            return Response.json(device)
        if (path == "/login/oauth/access_token") {
            let fields = new URLSearchParams(await request.text())
            if (fields.get("grant_type") != "refresh_token")
                return Response.json(grants.shift() ?? { error: "expired_token" })
            renewedWith.push(fields.get("refresh_token")!)
            return renew()
        }
        if (path == "/graphql") {
            let { query, variables } = await request.json() as { query: string; variables: Record<string, unknown> }
            asked.push({ authorization: request.headers.get("authorization"), query, variables })
            if (query.includes("viewer"))
                return Response.json({ data: { viewer: { login: "octocat", name: "The Octocat", avatarUrl: null } } })
            let result = answer(query, variables)
            return result instanceof Response ? result : Response.json({ data: result })
        }
        return new Response("missing", { status: 404 })
    },
})
let origin = server.url.origin
let endpoints = { web: origin, api: origin, clientId: "client" }

let directories: string[] = []
beforeEach(() => {
    grants = []
    renewedWith = []
    renew = () => Response.json({ access_token: "renewed-token", refresh_token: "renewed-refresh" })
    asked = []
    attachmentsAsked = []
    stored = []
    device = { device_code: "device", user_code: "ABCD-1234", verification_uri: `${origin}/login/device`, expires_in: 900, interval: 5 }
    answer = () => ({})
})
afterEach(async () => {
    let temporaryRoot = await realpath(tmpdir())
    for (let directory of directories.splice(0)) {
        if (dirname(await realpath(directory)) != temporaryRoot)
            throw new Error(`Unexpected test directory: ${directory}`)
        await rm(directory, { recursive: true, force: true })
    }
})
afterAll(() => Promise.all([server.stop(true), storage.stop(true)]))

test("GitHubAccount signs in once its code is entered on GitHub, and keeps the sign-in encrypted for the next run", async () => {
    let path = await accountPath()
    let sut = account(path)
    grants = [{ error: "authorization_pending" }, { error: "slow_down", interval: 10 }, { access_token: "secret-token" }]

    let started = await sut.beginSignIn()
    let result = await sut.finishSignIn()

    expect(started).toMatchObject({ ok: true, code: "ABCD-1234", page: `${origin}/login/device` })
    expect(result).toEqual({ ok: true, state: { status: "signed-in", account: { login: "octocat", name: "The Octocat" }, kept: true } })
    expect(await readFile(path, "utf8")).not.toContain("secret-token")
    let nextRun = account(path)
    expect(await nextRun.state()).toMatchObject({ status: "signed-in", account: { login: "octocat" }, kept: true })
    expect(await nextRun.token()).toBe("secret-token")
})

test("GitHubAccount keeps a sign-in only for the run where the system can't encrypt it", async () => {
    let path = await accountPath()
    let sut = account(path, { ...vault, available: () => false })
    grants = [{ access_token: "secret-token" }]

    await sut.beginSignIn()
    let result = await sut.finishSignIn()

    expect(result).toMatchObject({ ok: true, state: { status: "signed-in", kept: false } })
    expect(await Bun.file(path).exists()).toBe(false)
    expect(await account(path).state()).toEqual({ status: "signed-out" })
})

test("GitHubAccount reports a sign-in turned down on GitHub as cancelled, and stays signed out", async () => {
    let sut = account(await accountPath())
    grants = [{ error: "access_denied" }]

    await sut.beginSignIn()
    let result = await sut.finishSignIn()

    expect(result).toMatchObject({ ok: false, cancelled: true })
    expect(await sut.state()).toEqual({ status: "signed-out" })
})

test("GitHubAccount refuses a code whose page isn't GitHub's own", async () => {
    let sut = account(await accountPath())
    device = { ...device, verification_uri: "https://example.test/login/device" }

    let result = await sut.beginSignIn()

    expect(result).toMatchObject({ ok: false })
})

test("GitHubAccount can't sign in without a client ID", async () => {
    let sut = new GitHubAccount({ path: await accountPath(), endpoints: { ...endpoints, clientId: "" }, fetch, vault, wait: async () => {} })

    expect(await sut.state()).toEqual({ status: "unavailable" })
    expect(await sut.beginSignIn()).toMatchObject({ ok: false })
})

test("GitHubAccount forgets its kept sign-in on signing out", async () => {
    let path = await accountPath()
    let sut = await signedIn(path)

    let result = await sut.signOut()

    expect(result).toEqual({ status: "signed-out" })
    expect(await account(path).token()).toBeUndefined()
})

test("GitHubAccount renews an expired sign-in once for requests made together, and keeps it encrypted for the next run", async () => {
    let path = await accountPath()
    let sut = await signedIn(path, renewableGrant)

    let result = await Promise.all([sut.withToken(expired), sut.withToken(expired)])

    expect(result).toEqual(["renewed-token", "renewed-token"])
    expect(renewedWith).toEqual(["first-refresh"])
    expect(await readFile(path, "utf8")).not.toContain("renewed-")
    let nextRun = account(path)
    expect(await nextRun.token()).toBe("renewed-token")
    await nextRun.withToken(rejected).catch(() => {})
    expect(renewedWith.at(-1)).toBe("renewed-refresh")
})

test("GitHubAccount signs out when GitHub refuses to renew the sign-in", async () => {
    let sut = await signedIn(await accountPath(), renewableGrant)
    renew = () => Response.json({ error: "bad_refresh_token" })

    expect(await sut.withToken(expired).catch((error: unknown) => error)).toMatchObject({ code: "signed-out" })
    expect(await sut.state()).toEqual({ status: "signed-out" })
})

test("GitHubAccount stays signed in when GitHub can't answer to renew the sign-in", async () => {
    let sut = await signedIn(await accountPath(), renewableGrant)
    renew = () => new Response("Unavailable", { status: 503 })

    expect(await sut.withToken(expired).catch((error: unknown) => error)).toMatchObject({ code: "failed" })
    expect(await sut.state()).toMatchObject({ status: "signed-in" })
})

test("GitHubAccount stays signed out when its user signs out while it's being renewed", async () => {
    let path = await accountPath()
    let sut = await signedIn(path, renewableGrant)
    renew = async () => {
        await sut.signOut()
        return Response.json({ access_token: "renewed-token" })
    }

    await sut.withToken(expired).catch(() => {})

    expect(await account(path).state()).toEqual({ status: "signed-out" })
})

test("githubEndpoints names a stand-in for GitHub only outside a packaged Laneway", () => {
    let environment = { LANEWAY_GITHUB_URL: origin, LANEWAY_GITHUB_API_URL: origin, LANEWAY_GITHUB_CLIENT_ID: "client" }

    expect(githubEndpoints(false, environment)).toEqual(endpoints)
    expect(githubEndpoints(true, environment)).toMatchObject({ web: "https://github.com", api: "https://api.github.com" })
})

test("providerRepository names a repository on GitHub from its remote, and nothing for a remote elsewhere", () => {
    let widgets: ProviderRepository = { provider: "github", owner: "octo", name: "widgets", url: "https://github.com/octo/widgets" }

    expect(providerRepository("https://github.com/octo/widgets.git")).toEqual(widgets)
    expect(providerRepository("git@github.com:octo/widgets.git")).toEqual(widgets)
    expect(providerRepository("https://gitlab.com/octo/widgets.git")).toBeUndefined()
    expect(providerRepository(undefined)).toBeUndefined()
})

test("GitHub lists a repository's pull requests as the signed-in user, by the panel's filters", async () => {
    let { sut } = await gitHub("https://github.com/octo/widgets.git")
    answer = () => ({
        search: {
            issueCount: 3,
            pageInfo: { hasNextPage: true, endCursor: "next-page" },
            nodes: [node({ number: 7, title: "Add gears" }), node({ number: 9, repository: { nameWithOwner: "octo/other" } }), {}],
        },
    })

    let result = await sut.listPullRequests("repo", { author: "others", state: "open", query: " gears " })

    expect(result).toMatchObject({
        ok: true,
        value: { total: 3, next: "next-page", pullRequests: [{ number: 7, title: "Add gears", state: "open", headRef: "gears" }] },
    })
    expect(asked.at(-1)).toMatchObject({
        authorization: "Bearer secret-token",
        variables: { search: "repo:octo/widgets is:pr is:open -author:@me sort:updated-desc gears", after: null },
    })
})

test("GitHub reads a pull request's conversation in the order it was started, leaving out reviews that say nothing", async () => {
    let { sut } = await gitHub("https://github.com/octo/widgets.git")
    let said = (id: string, createdAt: string, body = id) => ({
        id,
        body,
        createdAt,
        url: `https://github.com/octo/widgets/pull/7#${id}`,
        author: { login: "hubot" },
    })
    let page = <T>(nodes: T[]) => ({ pageInfo: { hasNextPage: false }, nodes })
    answer = () => ({
        repository: {
            pullRequest: {
                ...node({ number: 7 }),
                body: "Adds **gears**.",
                comments: page([said("comment", "2026-01-03T00:00:00Z")]),
                reviews: page([{ ...said("approval", "2026-01-04T00:00:00Z", ""), state: "APPROVED", submittedAt: "2026-01-04T00:00:00Z" }, {
                    ...said("silent", "2026-01-02T00:00:00Z", ""),
                    state: "COMMENTED",
                    submittedAt: "2026-01-02T00:00:00Z",
                }, { ...said("unsent", "2026-01-02T00:00:00Z"), state: "PENDING" }]),
                reviewThreads: page([{
                    id: "thread",
                    isResolved: true,
                    isOutdated: false,
                    path: "src/gears.ts",
                    line: 12,
                    diffSide: "LEFT",
                    comments: page([{ ...said("first", "2026-01-02T00:00:00Z"), pullRequestReview: { id: "silent" } }, {
                        ...said("reply", "2026-01-05T00:00:00Z"),
                        pullRequestReview: { id: "approval" },
                    }]),
                }, {
                    id: "moved-on",
                    isResolved: false,
                    isOutdated: true,
                    path: "src/gears.ts",
                    line: null,
                    originalLine: 4,
                    diffSide: "RIGHT",
                    comments: page([said("stale", "2026-01-06T00:00:00Z")]),
                }]),
            },
        },
    })

    let result = await sut.readPullRequest("repo", undefined, 7)

    expect(result).toMatchObject({
        ok: true,
        value: {
            number: 7,
            body: "Adds **gears**.",
            discussionTruncated: false,
            discussion: [
                {
                    kind: "thread",
                    thread: { reviewId: "silent", path: "src/gears.ts", line: 12, side: "old", resolved: true, comments: [{ id: "first" }, { id: "reply" }] },
                },
                { kind: "comment", comment: { id: "comment", author: { login: "hubot" } } },
                { kind: "comment", comment: { id: "approval", review: "approved" } },
                { kind: "thread", thread: { path: "src/gears.ts", line: 4, outdated: true, comments: [{ id: "stale" }] } },
            ],
        },
    })
    // The line of a thread the diff has moved on from is in an older commit's file, so it has no side to go to.
    let outdated = result.ok ? result.value.discussion.at(-1) : undefined
    expect(outdated?.kind == "thread" && "side" in outdated.thread).toBe(false)
})

test("GitHub puts a comment that answers another under it: one Linear marked as a reply, or one that opens by mentioning who it answers", async () => {
    let { sut } = await gitHub("https://github.com/octo/widgets.git")
    let said = (id: string, login: string, day: number, body: string, number?: string) => ({
        id,
        body,
        createdAt: `2026-01-0${day}T00:00:00Z`,
        url: `https://github.com/octo/widgets/pull/7#${id}`,
        author: { login },
        fullDatabaseId: number,
    })
    let page = <T>(nodes: T[]) => ({ pageInfo: { hasNextPage: false }, nodes })
    answer = () => ({
        repository: {
            pullRequest: {
                ...node({ number: 7 }),
                body: "",
                comments: page([
                    said("ping", "hubot", 1, "@monalisa could you look?", "10"),
                    said("fixed", "hubot", 3, "@Monalisa fixed the spacing", "30"),
                    said("marked", "monalisa", 4, "Keep the headings.\n\n<!-- linear:replyTo:20 -->", "40"),
                    said("again", "octocat", 5, "Agreed.\n<!-- linear:replyTo:40 -->", "50"),
                    said("aside", "octocat", 6, "@octocat note to self", "60"),
                    said("lost", "octocat", 7, "Where did this go?\n<!-- linear:replyTo:999 -->", "70"),
                ]),
                reviews: page([{ ...said("review", "monalisa", 2, "Needs spacing.", "20"), state: "CHANGES_REQUESTED", submittedAt: "2026-01-02T00:00:00Z" }, {
                    ...said("approval", "monalisa", 8, "@hubot thanks", "80"),
                    state: "APPROVED",
                    submittedAt: "2026-01-08T00:00:00Z",
                }]),
                reviewThreads: page([]),
            },
        },
    })

    let result = await sut.readPullRequest("repo", undefined, 7)

    expect(result.ok && result.value.discussion[1]).toMatchObject({ comment: { id: "review", databaseId: "20" } })
    let conversation = result.ok
        ? result.value.discussion.map(entry => entry.kind == "comment" ? [entry.comment.id, ...entry.replies?.map(reply => reply.id) ?? []] : [])
        : []
    expect(conversation).toEqual([
        // Nobody it mentions had said anything yet.
        ["ping"],
        // An answer to an answer joins the conversation it answers.
        ["review", "fixed", "marked", "again"],
        // Mentioning yourself answers nobody, and neither does a mark for a comment that wasn't read.
        ["aside"],
        ["lost"],
        // A review starts a conversation, whoever it mentions.
        ["approval"],
    ])
})

let target = { remote: "origin", number: 7, id: "PR_7", login: "octocat" }
let pullRequest = { id: target.id, headRefOid: "b".repeat(40), baseRefOid: "a".repeat(40) }
let review = {
    kind: "review" as const,
    headObjectId: pullRequest.headRefOid,
    baseObjectId: pullRequest.baseRefOid,
    event: "request-changes" as const,
    body: "Please fix both.",
    comments: [{ path: "before.txt", side: "old" as const, line: 17, body: "Keep this." }, { path: "after.txt", side: "new" as const, line: 2, body: "Typo." }],
}

test("GitHub sends the message, decision and both sides of the reviewed diff in one review on the commit that was read", async () => {
    let { sut } = await gitHub("https://github.com/octo/widgets.git")
    answer = query => query.includes("addPullRequestReview") ? { addPullRequestReview: { pullRequestReview: { id: "sent" } } } : { repository: { pullRequest } }
    let request = PullRequestPostSchema.parse({ ...target, post: review })
    expect((await sut.postPullRequest("repo", request)).ok).toBe(true)
    expect(asked.at(-2)?.variables).toEqual({ owner: "octo", name: "widgets", number: 7 })
    expect(asked.filter(item => item.query.startsWith("mutation")).map(item => item.variables.input)).toEqual([{
        pullRequestId: "PR_7",
        commitOID: pullRequest.headRefOid,
        event: "REQUEST_CHANGES",
        body: "Please fix both.",
        threads: [{ path: "before.txt", side: "LEFT", line: 17, body: "Keep this." }, { path: "after.txt", side: "RIGHT", line: 2, body: "Typo." }],
    }])
    expect(PullRequestPostSchema.safeParse({ ...target, post: { ...review, body: "  " } }).success).toBe(false)
    expect(PullRequestPostSchema.safeParse({ ...target, post: { ...review, comments: [{ ...review.comments[0], line: 0 }] } }).success).toBe(false)
})

test("GitHub replies to the chosen conversation comment even if its author has since started another, and to a line by thread ID", async () => {
    let { sut } = await gitHub("https://github.com/octo/widgets.git")
    answer = query =>
        query.includes("addComment")
            ? { addComment: { commentEdge: { node: { id: "sent" } } } }
            : query.includes("addPullRequestReviewThreadReply")
            ? { addPullRequestReviewThreadReply: { comment: { id: "reply" } } }
            : { repository: { pullRequest }, thread: { pullRequest } }
    expect((await sut.postPullRequest("repo", { ...target, post: { kind: "reply", threadId: "thread", body: "Fixed." } })).ok).toBe(true)
    expect(asked.at(-1)?.variables.input).toEqual({ pullRequestReviewThreadId: "thread", body: "Fixed." })
    let replyTo = "9007199254740993"
    let body = "@hubot yes\n\n```\n<!-- linear:replyTo:1 -->"
    let request = PullRequestPostSchema.parse({ ...target, post: { kind: "comment", replyTo, body } })
    expect((await sut.postPullRequest("repo", request)).ok).toBe(true)
    let input = asked.at(-1)!.variables.input as { subjectId: string; body: string }
    expect(input.subjectId).toBe(target.id)
    expect(input.body).toBe(`${body}\n\n<!-- linear:replyTo:9007199254740993 -->`)
    let page = (nodes: object[]) => ({ pageInfo: { hasNextPage: false }, nodes })
    answer = () => ({
        repository: {
            pullRequest: {
                ...node({ number: 7 }),
                body: "",
                reviews: page([]),
                reviewThreads: page([]),
                comments: page(["first", "second", "sent"].map((id, index) => ({
                    id,
                    fullDatabaseId: index == 0 ? replyTo : String(index),
                    createdAt: String(index),
                    author: { login: index == 2 ? "octocat" : "hubot" },
                    body: index == 2 ? input.body : id,
                }))),
            },
        },
    })
    let result = await sut.readPullRequest("repo", "origin", 7)
    expect(result.ok && result.value.discussion).toMatchObject([{
        comment: { id: "first", databaseId: replyTo },
        replies: [{ id: "sent", body }],
    }, {
        comment: { id: "second" },
    }])
})

test("only conversation replies with a numeric parent ID get a Linear marker", async () => {
    let { sut } = await gitHub("https://github.com/octo/widgets.git")
    answer = query => query.includes("addComment") ? { addComment: { commentEdge: { node: { id: "sent" } } } } : { repository: { pullRequest } }
    let post = { kind: "comment" as const, body: "Yes." }
    expect((await sut.postPullRequest("repo", { ...target, post })).ok).toBe(true)
    expect(asked.at(-1)?.variables.input).toEqual({ subjectId: target.id, body: "Yes." })
    expect(PullRequestPostSchema.safeParse({ ...target, post: { ...post, replyTo: "IC_first" } }).success).toBe(false)
})

test("GitHub rejects stale reviews, other accounts, and threads on other pull requests before writing anything", async () => {
    let { sut } = await gitHub("https://github.com/octo/widgets.git")
    answer = () => ({ repository: { pullRequest }, thread: { pullRequest: { id: "another" } } })
    expect((await sut.postPullRequest("repo", { ...target, post: { ...review, headObjectId: "c".repeat(40) } })).ok).toBe(false)
    expect((await sut.postPullRequest("repo", { ...target, post: { ...review, baseObjectId: "d".repeat(40) } })).ok).toBe(false)
    expect((await sut.postPullRequest("repo", { ...target, id: "another", post: review })).ok).toBe(false)
    expect((await sut.postPullRequest("repo", { ...target, login: "different", post: review })).ok).toBe(false)
    expect((await sut.postPullRequest("repo", { ...target, post: { kind: "reply", threadId: "elsewhere", body: "Hi" } })).ok).toBe(false)
    expect(asked.filter(item => item.query.startsWith("mutation"))).toEqual([])
})

test("a mutation with partial data and an error fails even though a read can use partial data", async () => {
    let { sut } = await gitHub("https://github.com/octo/widgets.git")
    answer = query =>
        query.startsWith("mutation")
            ? Response.json({ data: { addPullRequestReview: { pullRequestReview: null } }, errors: [{ message: "Line is outside the diff." }] })
            : { repository: { pullRequest } }
    expect(await sut.postPullRequest("repo", { ...target, post: review })).toMatchObject({ ok: false, error: { message: "Line is outside the diff." } })
})

test("GitHub gives a branch its open pull request, and a merged one only while the branch is still at its head", async () => {
    let { sut } = await gitHub("https://github.com/octo/widgets.git")
    let head = "a".repeat(40)
    answer = () => ({
        repository: {
            b0: { nodes: [node({ number: 3, state: "MERGED", headRefOid: head }), node({ number: 4 })] },
            b1: { nodes: [node({ number: 5, state: "MERGED", headRefOid: head })] },
            b2: { nodes: [node({ number: 6, state: "MERGED", headRefOid: "b".repeat(40) })] },
            b3: { nodes: [node({ number: 8, isCrossRepository: true, headRefOid: "c".repeat(40) })] },
        },
    })

    let result = await sut.branchPullRequests("repo", {
        branches: [{ name: "open", tips: [head] }, { name: "merged", tips: [head] }, { name: "reused", tips: [head] }, { name: "fork", tips: [head] }],
    })

    expect(result).toMatchObject({ ok: true, value: { open: { number: 4 }, merged: { number: 5, state: "merged" } } })
    expect(Object.keys(result.ok ? result.value : {})).toEqual(["open", "merged"])
    expect(asked.at(-1)!.variables).toMatchObject({ owner: "octo", name: "widgets", b0: "open", b3: "fork" })
})

test("GitHub says who wrote the commits it holds: its user for each author, nobody for an author it doesn't know, and nothing for a commit it lacks", async () => {
    let { sut } = await gitHub("https://github.com/octo/widgets.git")
    let [known, unknown, missing, blob] = ["a", "b", "c", "d"].map(digit => digit.repeat(40))
    answer = () => ({
        repository: {
            c0: { author: { user: { login: "hubot", avatarUrl: "https://avatars.example/hubot?s=64" } } },
            c1: { author: { user: null } },
            c2: null,
            // An object that isn't a commit.
            c3: {},
        },
    })

    let result = await sut.commitAuthors("repo", { objectIds: [known!, unknown!, missing!, blob!] })

    expect(result).toEqual({ ok: true, value: { [known!]: { login: "hubot", avatarUrl: "https://avatars.example/hubot?s=64" }, [unknown!]: null } })
    expect(asked.at(-1)!.variables).toEqual({ owner: "octo", name: "widgets", c0: known, c1: unknown, c2: missing, c3: blob })
    // The commits name their authors; no email is sent.
    expect(asked.at(-1)!.query).toContain("author { user { login avatarUrl(size: 64) } }")
})

test("GitHub answers for a commit that was never pushed with one its author did push", async () => {
    let { sut, root } = await gitHub("https://github.com/octo/widgets.git")
    let authored = (name: string, email: string, subject: string) => {
        git(root, "-c", `user.name=${name}`, "-c", `user.email=${email}`, "commit", "-q", "--allow-empty", "-m", subject)
        return git(root, "rev-parse", "HEAD")
    }
    let pushed = authored("Alex Rivera", "Alex@Example.test", "Pushed")
    git(root, "update-ref", "refs/remotes/origin/main", pushed)
    let rewritten = authored("Alex Rivera", "alex@example.test", "Pushed once, then rewritten")
    let local = authored("Alex Rivera", "alex@example.test", "Not pushed")
    let stranger = authored("Sam Doe", "sam@example.test", "A stranger's, not pushed")
    let alex = { login: "arivera", avatarUrl: "https://avatars.example/arivera?s=64" }
    // GitHub holds only what was pushed.
    answer = (_query, variables) => ({
        repository: Object.fromEntries(
            Object.entries(variables).filter(([name]) => /^c\d+$/.test(name)).map((
                [name, objectId],
            ) => [name, objectId == pushed ? { author: { user: alex } } : null]),
        ),
    })
    asked = []

    let result = await sut.commitAuthors("repo", { objectIds: [rewritten], unpushed: [local, stranger] })

    expect(result).toEqual({ ok: true, value: { [rewritten]: alex, [local]: alex } })
    // GitHub is never asked about a commit that wasn't pushed.
    expect(asked.map(request => Object.values(request.variables).slice(2))).toEqual([[rewritten], [pushed]])
})

test("GitHub signs out once GitHub no longer accepts the sign-in", async () => {
    let { sut } = await gitHub("https://github.com/octo/widgets.git")
    answer = () => new Response("{}", { status: 401 })

    let result = await sut.listPullRequests("repo", { author: "everyone", state: "all", query: "" })

    expect(result).toMatchObject({ ok: false, error: { code: "signed-out" } })
    expect(await sut.account.state()).toEqual({ status: "signed-out" })
})

test("GitHub renews a sign-in that has expired, and asks again", async () => {
    let { sut } = await gitHub("https://github.com/octo/widgets.git", renewableGrant)
    answer = () =>
        asked.at(-1)?.authorization == "Bearer renewed-token"
            ? { search: { issueCount: 0, pageInfo: { hasNextPage: false }, nodes: [] } }
            : new Response("{}", { status: 401 })

    let result = await sut.listPullRequests("repo", { author: "everyone", state: "all", query: "" })

    expect(result).toMatchObject({ ok: true, value: { total: 0 } })
})

test("GitHub downloads a picture attached on its site as the signed-in user, and asks for it where GitHub sends it without the token", async () => {
    let { sut } = await gitHub("https://github.com/octo/widgets.git")

    let result = await readRemoteImage(`${origin}/user-attachments/assets/gears`, (url, init) => sut.fetchPicture(url, init))

    expect(result).toEqual({ ok: true, bytes: picture, mimeType: "image/png" })
    expect(attachmentsAsked).toEqual([{ path: "/user-attachments/assets/gears", authorization: "Bearer secret-token" }])
    expect(stored).toEqual([{ path: "/stored.png?signature=1", authorization: null }])
})

test("GitHub asks for any other picture without the token: one elsewhere on GitHub, and one on another site", async () => {
    let { sut } = await gitHub("https://github.com/octo/widgets.git")

    await sut.fetchPicture(`${origin}/octo/widgets/raw/main/user-attachments/assets/gears`, {})
    await sut.fetchPicture(`${storage.url.origin}/user-attachments/assets/gears`, {})

    expect(attachmentsAsked).toEqual([])
    expect(stored).toEqual([{ path: "/user-attachments/assets/gears", authorization: null }])
    expect(isAttachment("https://github.com/user-attachments/assets/gears", "https://github.com")).toBe(true)
    expect(isAttachment("http://github.com/user-attachments/assets/gears", "https://github.com")).toBe(false)
    expect(isAttachment("https://github.com@elsewhere.example/user-attachments/assets/gears", "https://github.com")).toBe(false)
    expect(isAttachment("https://github.com.elsewhere.example/user-attachments/assets/gears", "https://github.com")).toBe(false)
    expect(isAttachment("https://github.com/user-attachments/assets/../../settings", "https://github.com")).toBe(false)
    expect(isAttachment("user-attachments/assets/gears", "https://github.com")).toBe(false)
})

test("GitHub answers for an attached picture as it does for anyone while signed out, or once GitHub sends it nowhere on the web", async () => {
    let signedOut = new GitHub(account(await accountPath()), {
        worktreeRepository: () => {
            throw new Error("Not asked")
        },
    }, fetch)
    let { sut } = await gitHub("https://github.com/octo/widgets.git")

    let anonymous = await signedOut.fetchPicture(`${origin}/user-attachments/assets/gears`, {})
    let local = await sut.fetchPicture(`${origin}/user-attachments/assets/local`, {})

    expect([anonymous.status, local.status]).toEqual([404, 404])
    expect(attachmentsAsked.map(request => request.authorization)).toEqual([null, "Bearer secret-token", null])
    expect(stored).toEqual([])
})

test("GitHub asks nothing about a repository whose remote isn't on GitHub, or while signed out", async () => {
    let { sut: elsewhere } = await gitHub("https://gitlab.com/octo/widgets.git")
    let signedOut = new GitHub(account(await accountPath()), {
        worktreeRepository: () => {
            throw new Error("Unexpected read")
        },
    }, fetch)
    asked = []

    expect(await elsewhere.repository("repo")).toBeUndefined()
    expect(await elsewhere.listPullRequests("repo", { author: "everyone", state: "all", query: "" })).toMatchObject({
        ok: false,
        error: { code: "no-repository" },
    })
    expect(await signedOut.readPullRequest("repo", undefined, 1)).toMatchObject({ ok: false, error: { code: "signed-out" } })
    expect(asked).toEqual([])
})

test("GitHub fetches a pull request's commits without adding refs, and compares from where it left its base", async () => {
    let { remote, base, fork, head } = await remoteWithPullRequest()
    let { sut, root: clone } = await gitHub(remote)
    let refsBefore = git(clone, "for-each-ref")

    let result = await sut.pullRequestCommits("repo", { number: 1, headObjectId: head, baseObjectId: base })

    expect(result).toEqual({ ok: true, value: { fromObjectId: fork, toObjectId: head } })
    expect(git(clone, "for-each-ref")).toBe(refsBefore)
    expect(git(clone, "cat-file", "-t", head)).toBe("commit")
})

test("GitHub fetches only from the repository's own remotes", async () => {
    let { remote, base, head } = await remoteWithPullRequest()
    let { sut } = await gitHub(remote)

    let result = await sut.pullRequestCommits("repo", { remote: remote, number: 1, headObjectId: head, baseObjectId: base })

    expect(result).toMatchObject({ ok: false, error: { code: "no-repository" } })
})

test("GitHub says why a pull request's commits couldn't be fetched", async () => {
    let { remote, base } = await remoteWithPullRequest()
    let { sut } = await gitHub(remote)

    let result = await sut.pullRequestCommits("repo", { number: 2, headObjectId: "d".repeat(40), baseObjectId: base })

    expect(result).toMatchObject({ ok: false, error: { code: "failed", message: expect.stringContaining("pull request #2") } })
})

// Stands in for the system's encryption: what it keeps isn't the token, and only it can read it back.
let vault: TokenVault = {
    available: () => true,
    encrypt: token => new TextEncoder().encode([...token].reverse().join("")),
    decrypt: kept => [...new TextDecoder().decode(kept)].reverse().join(""),
}

let renewableGrant = { access_token: "secret-token", refresh_token: "first-refresh" }

/** Asks GitHub something once the first token has expired. */
async function expired(token: string) {
    return token == "secret-token" ? rejected() : token
}

async function rejected(): Promise<never> {
    throw new GitHubError("signed-out", "GitHub no longer accepts this sign-in.")
}

function account(path: string, keptBy = vault) {
    return new GitHubAccount({ path, endpoints, fetch, vault: keptBy, wait: async () => {} })
}

async function signedIn(path: string, grant: object = { access_token: "secret-token" }) {
    let sut = account(path)
    grants = [grant]
    await sut.beginSignIn()
    await sut.finishSignIn()
    return sut
}

async function accountPath() {
    return join(await temporaryDirectory(), "github.json")
}

async function temporaryDirectory() {
    let directory = await mkdtemp(join(await realpath(tmpdir()), "laneway-github-"))
    directories.push(directory)
    return directory
}

function git(cwd: string, ...args: string[]) {
    let result = Bun.spawnSync(["git", "-c", "user.name=Test", "-c", "user.email=test@example.test", ...args], { cwd })
    if (result.exitCode != 0)
        throw new Error(result.stderr.toString())
    return result.stdout.toString().trim()
}

/** A signed-in GitHub over one repository at `root`, whose `origin` is `remote`. */
async function gitHub(remote: string, grant?: object) {
    let root = await temporaryDirectory()
    git(root, "init", "-q")
    git(root, "remote", "add", "origin", remote)
    let repository = await openRepository(root)
    return { sut: new GitHub(await signedIn(await accountPath(), grant), { worktreeRepository: () => repository }, fetch), root }
}

/**
 * A remote whose `main` moved on after a pull request forked from it. As on GitHub, the pull request's head is at
 * `refs/pull/1/head`, which a clone's fetch leaves out.
 */
async function remoteWithPullRequest() {
    let remote = await temporaryDirectory()
    git(remote, "init", "-q", "-b", "main")
    let commit = async (text: string) => {
        await writeFile(join(remote, "file.txt"), text)
        git(remote, "add", ".")
        git(remote, "commit", "-qm", text)
        return git(remote, "rev-parse", "HEAD")
    }
    let fork = await commit("fork")
    git(remote, "checkout", "-q", "--detach")
    let head = await commit("proposed")
    git(remote, "update-ref", "refs/pull/1/head", head)
    git(remote, "checkout", "-q", "main")
    let base = await commit("moved on")
    git(remote, "config", "uploadpack.allowAnySHA1InWant", "true")
    return { remote, base, fork, head }
}

function node(overrides: object) {
    return {
        number: 1,
        title: "A pull request",
        url: "https://github.com/octo/widgets/pull/1",
        state: "OPEN",
        isDraft: false,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-02T00:00:00Z",
        headRefName: "gears",
        headRefOid: "1".repeat(40),
        baseRefName: "main",
        baseRefOid: "2".repeat(40),
        isCrossRepository: false,
        reviewDecision: null,
        author: { login: "hubot", avatarUrl: null },
        repository: { nameWithOwner: "octo/widgets" },
        totalCommentsCount: 0,
        ...overrides,
    }
}
