import { openRepository } from "@laneway/git"
import type { DiffSource, TourDiff } from "@laneway/shared"
import { checkTour } from "@laneway/tour/check"
import { parseTour, type TourSource } from "@laneway/tour/format"
import { localCommits } from "@laneway/tour/local-commits"
import { readWalkthrough, screenshotAreas } from "@laneway/tour/walkthrough"
import { afterAll, afterEach, beforeAll, expect, test } from "bun:test"
import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { paintedPng, removeDirectories, temporaryDirectory } from "../../tour/test/fixtures"
import { buildTourTool } from "../scripts/bundles"
import { generateTour, resolveTourRange } from "../src/main/generate-tour"
import { TourCache } from "../src/main/tour-cache"
import { OpenedTours } from "../src/main/tours"

afterEach(removeDirectories)

// The agent's workspace gets the walkthrough skill as it ships, and the tour tool as the desktop app bundles it.
let bundles = mkdtempSync(join(tmpdir(), "laneway-tour-tool-"))
let tools = { skill: join(import.meta.dir, "../../skills/screenshot-walkthrough"), tool: join(bundles, "tour-tool.mjs") }

beforeAll(async () => {
    if (!await buildTourTool(bundles))
        throw new Error("The tour tool didn't build")
})

afterAll(() => rmSync(bundles, { recursive: true, force: true }))

async function fixture(parent?: string) {
    let root = temporaryDirectory("generate", parent)
    let git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true }).trim()
    let write = (text: string, path = "file.txt") => writeFileSync(join(root, path), text + "\n")
    git("init", "-q", "-b", "main")
    git("config", "user.name", "Test")
    git("config", "user.email", "test@example.invalid")
    git("config", "commit.gpgsign", "false")
    git("remote", "add", "origin", "https://github.com/example/bakery.git")
    write("original")
    git("add", ".")
    git("commit", "-qm", "First")
    let repo = await openRepository(root)
    let diffs: string[] = []
    let request = async (source: DiffSource, view: TourDiff["view"] = "combined"): Promise<TourDiff> => {
        let inventory = await repo.startReadChanges({ source }).result
        return { source: inventory.source, version: inventory.version, includeIgnored: false, provider: "claude", view }
    }
    let generate = async (input: TourDiff) => {
        let range = await resolveTourRange(repo, input)
        return generateTour(repo, range, { provider: "claude", model: "sonnet", effort: "low" }, tools, { approve: deny }, async (settings, cwd, prompt) => {
            expect(settings).toEqual({ provider: "claude", model: "sonnet", effort: "low" })
            expect(prompt).toContain("writing-a-tour.md")
            expect(readFileSync(join(cwd, "writing-a-tour.md"), "utf8")).toContain("skills/screenshot-walkthrough/SKILL.md")
            expect(readFileSync(join(cwd, "skills/screenshot-walkthrough/SKILL.md"), "utf8")).toBe(readFileSync(join(tools.skill, "SKILL.md"), "utf8"))
            let run = (...args: string[]) => execFileSync("git", args, { cwd: join(cwd, "project"), encoding: "utf8", windowsHide: true }).trim()
            let head = run("branch", "--show-current")
            expect(run("remote")).toBe("")
            expect(run("rev-list", "--count", "--all")).toBe("2")
            expect(existsSync(join(cwd, "project/.git/objects/info/alternates"))).toBe(false)
            expect(run("status", "--porcelain")).toBe("")
            diffs.push(run("diff", "tour-base..." + head))
            let paths = run("diff", "--no-renames", "--name-only", "tour-base..." + head).split("\n")
            build(cwd, head, paths)
            return "Done. The tour is ready."
        }).then(result => result.tour)
    }
    return { root, repo, git, write, diffs, request, generate }
}

let deny = async () => false

// Stand in for the agent's writing, then run the actual tools the agent sees in its workspace.
function build(cwd: string, head: string, paths: string[], noScreens?: string) {
    let source: TourSource = {
        format: "laneway-tour",
        version: 2,
        base: "tour-base",
        title: "Review",
        stack: [{ head, title: "Review" }],
        overview: { goal: "Greet people", risk: "Check punctuation", ...noScreens ? { noScreens } : { walkStart: "hello" } },
        lanes: [{ id: "ui", label: "Greeting" }],
        nodes: [{ id: "greeting", label: paths[0], path: paths[0], pr: head, lane: "ui", row: 0, summary: "Welcome users", focus: ["changes"] }],
        stops: [{ id: "stop", title: "Greeting", why: "Welcome users", tier: "core", pr: head, nodes: ["greeting"], key: ["greeting"] }],
        otherFiles: paths.slice(1).map(path => ({ path, pr: head, note: "Supporting change" })),
        screens: noScreens ? [] : [{
            id: "hello",
            title: "Home",
            short: "Home",
            image: "screens/home.png",
            row: 0,
            col: 0,
            path: ["greeting"],
            hotspots: [{ x: 20, y: 30, w: 80, h: 24, label: "Say hello" }],
        }],
    }
    writeFileSync(join(cwd, "tour/tour.json"), JSON.stringify(source))
    if (!noScreens) {
        writeFileSync(join(cwd, "tour/screens/home.png"), paintedPng(600, 300))
        execFileSync("node", ["skills/screenshot-walkthrough/screenshot-walkthrough.mjs", "write", "tour/tour.json"], { cwd, windowsHide: true })
    }
    execFileSync("node", ["tools/tour-tool.mjs", "build", "tour/tour.json", "--repo", "project", "--no-web"], { cwd, windowsHide: true })
}

test("a tour can copy a repository on the checkout drive to the system temp drive and outlive its workspace", async () => {
    // These drives can differ on Windows. Two repositories under tmpdir() hide cross-volume renames.
    let parent = join(import.meta.dir, "../../tmp")
    mkdirSync(parent, { recursive: true })
    let { root, repo, git, write, request } = await fixture(parent)
    let original = git("rev-parse", "HEAD")
    write("changed")
    let input = await request({ kind: "working", worktreePath: root })
    let calls: string[] = []
    let { tour, images, walkthrough } = await generateTour(
        repo,
        await resolveTourRange(repo, input),
        { provider: "claude" },
        tools,
        { approve: deny },
        async (_, cwd) => {
            calls.push(cwd)
            expect(() => execFileSync("git", ["-C", "project", "cat-file", "-e", original], { cwd, stdio: "pipe", windowsHide: true })).toThrow()
            expect(readFileSync(join(cwd, "project/file.txt"), "utf8").trim()).toBe("changed")
            writeFileSync(join(cwd, "project/file.txt"), "isolated")
            build(cwd, "working-changes", ["file.txt"])
            execFileSync("node", ["tools/tour-tool.mjs", "verify", "tour", "--repo", "project"], { cwd, windowsHide: true })
            return "Some ACP progress. No JSON here."
        },
    )
    expect(calls).toHaveLength(1)
    expect(existsSync(calls[0])).toBe(false)
    expect(readFileSync(join(root, "file.txt"), "utf8").trim()).toBe("changed")
    expect(tour.nodes[0].view.focus?.patch).toContain("+changed")
    expect(tour.overview.walkStart).toBe("hello")
    expect(readWalkthrough(walkthrough!.markdown)).toMatchObject([{
        number: "1",
        title: "Home",
        image: "./hello.png",
        hotspots: [{ letter: "A", label: "Say hello" }],
    }])
    expect(screenshotAreas(walkthrough!.screenshots.get("hello.png")!)).toEqual({ A: { x: 20, y: 30, w: 80, h: 24 } })
    let opened = new OpenedTours()
    let result = opened.show(tour, images)
    if (!result.ok)
        throw new Error("Tour failed to open")
    expect(await opened.image(result.tourId, "screens/home.png")).toEqual({ ok: true, bytes: paintedPng(600, 300), mimeType: "image/png" })
    opened.close(result.tourId)
    expect((await opened.image(result.tourId, "screens/home.png")).ok).toBe(false)
}, 30000)

let hasLfs = spawnSync("git", ["lfs", "version"], { windowsHide: true }).status == 0

test.skipIf(!hasLfs)("the isolated checkout uses local LFS files and leaves missing ones as pointers", async () => {
    let { root, repo, git, write, request } = await fixture()
    git("config", "filter.lfs.process", "git-lfs filter-process")
    git("config", "lfs.storage", join(root, ".git", "local LFS"))
    write("*.dll filter=lfs diff=lfs merge=lfs -text", ".gitattributes")
    let missing = `version https://git-lfs.github.com/spec/v1\noid sha256:${"a".repeat(64)}\nsize 123`
    write(missing, "missing.dll")
    let binary = Buffer.from([0, 1, 2, 255])
    writeFileSync(join(root, "available.dll"), binary)
    git("add", ".")
    git("commit", "-qm", "Track dependencies with LFS")
    expect(git("show", "HEAD:available.dll")).toContain("oid sha256:")
    write("changed")
    let input = await request({ kind: "working", worktreePath: root })
    let range = await resolveTourRange(repo, input)
    await generateTour(repo, range, { provider: "claude" }, tools, { approve: deny }, async (_, cwd) => {
        let project = join(cwd, "project")
        expect(readFileSync(join(project, "available.dll"))).toEqual(binary)
        expect(readFileSync(join(project, "missing.dll"), "utf8").trim()).toBe(missing)
        let config = execFileSync("git", ["config", "--local", "--list"], { cwd: project, encoding: "utf8", windowsHide: true })
        expect(config).not.toContain("lfs.storage=")
        expect(config).not.toContain("remote.origin.url=")
        build(cwd, range.label, ["file.txt"])
        return "Ready."
    })
}, 30000)

test("the same diff shares one generation and reopens with its screenshots after restart", async () => {
    let { root, repo, write, request } = await fixture()
    let directory = temporaryDirectory("saved-tours")
    let cache = new TourCache(directory)
    let working = async () => resolveTourRange(repo, await request({ kind: "working", worktreePath: root }))
    write("changed")
    let range = await working()
    let calls = 0
    let generate = () =>
        generateTour(repo, range, { provider: "claude" }, tools, { approve: deny }, async (_, cwd) => {
            calls++
            build(cwd, range.label, ["file.txt"])
            return "Ready."
        })
    let [first, second] = await Promise.all([cache.open(range, false, generate), cache.open(range, false, generate)])
    expect(calls).toBe(1)
    expect(first).toEqual(second)
    let reopened = new TourCache(directory)
    let miss = async () => undefined
    let saved = await reopened.open(await working(), false, miss)
    expect(saved?.tour).toEqual(first!.tour)
    expect(saved?.images.get("screens/home.png")).toEqual(Buffer.from(paintedPng(600, 300)))
    expect(saved?.walkthrough).toEqual({
        markdown: first!.walkthrough!.markdown,
        screenshots: new Map([["hello.png", Buffer.from(first!.walkthrough!.screenshots.get("hello.png")!)]]),
    })
    write("a different diff")
    expect(await reopened.open(await working(), false, miss)).toBeUndefined()
    expect(await reopened.open({ ...range, commonDirectory: "other" }, false, miss)).toBeUndefined()
    expect(await reopened.open({ ...range, base: range.head }, false, miss)).toBeUndefined()

    let opened = new OpenedTours()
    let result = opened.show(saved!.tour, saved!.images, range)
    if (!result.ok)
        throw new Error("Tour failed to open")
    let original = opened.rangeOf(result.tourId, repo.descriptor.commonDirectory)
    expect(original).toEqual(range)
    expect(() => opened.rangeOf(result.tourId, "other")).toThrow()
    await expect(reopened.open(original, true, async () => {
        throw new Error("Capture failed")
    })).rejects.toThrow("Capture failed")
    expect((await reopened.open(original, false, miss))?.tour.title).toBe("Review")
    await reopened.open(original, true, async () => ({ ...saved!, tour: { ...saved!.tour, title: "Replacement" } }))
    expect((await reopened.open(original, false, miss))?.tour.title).toBe("Replacement")
    opened.close(result.tourId)
    expect(() => opened.rangeOf(result.tourId, repo.descriptor.commonDirectory)).toThrow()

    let file = join(directory, readdirSync(directory)[0]!)
    writeFileSync(file, JSON.stringify({ tour: first!.tour, screens: {} }))
    expect(await reopened.open(original, false, miss)).toBeUndefined()
}, 30000)

test("a tour whose screens have no walkthrough, or another's, is refused with the agent's answer", async () => {
    let { root, repo, write, request } = await fixture()
    write("changed")
    let range = await resolveTourRange(repo, await request({ kind: "working", worktreePath: root }))
    let generate = (spoil: (walkthrough: string) => void) =>
        generateTour(repo, range, { provider: "claude" }, tools, { approve: deny }, async (_, cwd) => {
            build(cwd, range.label, ["file.txt"])
            spoil(join(cwd, "tour/walkthrough"))
            return "Ready."
        })
    let refused = { message: expect.stringContaining("without the walkthrough"), answer: "Ready." }

    await expect(generate(walkthrough => rmSync(walkthrough, { recursive: true }))).rejects.toMatchObject(refused)
    await expect(generate(walkthrough => writeFileSync(join(walkthrough, "hello.png"), paintedPng(600, 300)))).rejects.toMatchObject(refused)
    await expect(generate(walkthrough => writeFileSync(join(walkthrough, "walkthrough.md"), "Nothing to see."))).rejects.toMatchObject(refused)
}, 60000)

test("an agent blocked on screenshots hands off a tour that says why, and reopens it after restart", async () => {
    let { root, repo, write, request } = await fixture()
    write("changed")
    let directory = temporaryDirectory("saved-tours")
    let range = await resolveTourRange(repo, await request({ kind: "working", worktreePath: root }))
    let generate = () =>
        generateTour(repo, range, { provider: "claude" }, tools, { approve: deny }, async (_, cwd) => {
            build(cwd, range.label, ["file.txt"], "There's no app to run.")
            return "Ready."
        })

    let result = await new TourCache(directory).open(range, false, generate)

    expect(result).toMatchObject({ tour: { overview: { noScreens: "There's no app to run." }, screens: [] }, images: new Map() })
    expect((await new TourCache(directory).open(range, false, async () => undefined))?.tour.overview.noScreens).toBe("There's no app to run.")
}, 30000)

test("a tour with neither screenshots nor a reason for leaving them out is refused with the agent's answer", async () => {
    let { root, repo, write, request } = await fixture()
    write("changed")
    let input = await request({ kind: "working", worktreePath: root })
    await expect(generateTour(repo, await resolveTourRange(repo, input), { provider: "claude" }, tools, { approve: deny }, async (_, cwd) => {
        build(cwd, "working-changes", ["file.txt"], "Removed below")
        let file = join(cwd, "tour/tour.json")
        let built = parseTour(JSON.parse(readFileSync(file, "utf8")))
        if (!built.ok)
            throw new Error(built.problems.join("\n"))
        delete built.value.overview.noScreens
        writeFileSync(file, JSON.stringify(built.value))
        return "No app to run."
    })).rejects.toMatchObject({ message: expect.stringContaining("without screenshots"), answer: "No app to run." })
}, 30000)

test("a tour uses just its staged or unstaged side, retaining every file and refusing a stale column", async () => {
    let { root, git, write, request, generate, diffs } = await fixture()
    write("staged version")
    git("add", ".")
    write("local version")
    write("extra", "extra.txt")
    let source = { kind: "working" as const, worktreePath: root }
    let staged = await request(source, "staged")
    let index = git("write-tree")
    let first = await generate(staged)
    expect(first.nodes).toHaveLength(1)
    expect(first.repository.url).toBe("https://github.com/example/bakery")
    expect(diffs[0]).toContain("+staged version")
    expect(diffs[0]).not.toContain("local version")
    expect(diffs[0]).not.toContain("extra.txt")
    let second = await generate(await request(source, "unstaged"))
    expect(diffs[1]).toContain("-staged version")
    expect(diffs[1]).toContain("+local version")
    expect(Object.values(second.files).map(file => file.path).sort()).toEqual(["extra.txt", "file.txt"])
    expect(git("write-tree")).toBe(index)
    write("something later")
    await expect(generate(staged)).rejects.toThrow("diff has changed")
    expect(diffs).toHaveLength(2)
}, 30000)

test("commit tours check against Git, and direct comparisons preserve their chosen start even in reverse", async () => {
    let { root, git, write, request, generate } = await fixture()
    let base = git("rev-parse", "HEAD")
    write("next")
    git("commit", "-qam", "Next")
    let head = git("rev-parse", "HEAD")
    let commit = await generate(await request({ kind: "commit", objectId: head }))
    expect(await checkTour(commit, localCommits(root))).toEqual({ state: "checked" })
    let reverse = await generate(await request({ kind: "comparison", fromObjectId: head, toObjectId: base }))
    expect(Object.values(reverse.files)[0].patch).toContain("-next\n+original")
    let initial = await generate(await request({ kind: "commit", objectId: base }))
    expect(Object.values(initial.files)[0].status).toBe("added")
}, 30000)

test("permission-only changes and submodule pointers can each be the only stop", async () => {
    let { git, request, generate } = await fixture()
    let first = git("rev-parse", "HEAD")
    git("update-index", "--chmod=+x", "file.txt")
    git("commit", "-qm", "Make executable")
    let changed = git("rev-parse", "HEAD")
    let permissions = await generate(await request({ kind: "commit", objectId: changed }))
    expect(Object.values(permissions.files)[0].patch).toContain("new mode 100755")

    git("update-index", "--add", "--cacheinfo", "160000," + first + ",file.txt")
    git("commit", "-qm", "Track module")
    git("update-index", "--cacheinfo", "160000," + changed + ",file.txt")
    git("commit", "-qm", "Update module")
    let index = git("write-tree")
    let module = await generate(await request({ kind: "commit", objectId: git("rev-parse", "HEAD") }))
    expect(Object.values(module.files)[0].patch).toContain("+Subproject commit " + changed)
    expect(git("write-tree")).toBe(index)
}, 30000)

test("a stash tour includes untracked files without restoring the stash", async () => {
    let { git, write, request, generate } = await fixture()
    write("saved")
    write("untracked", "note.txt")
    git("stash", "push", "-qu")
    let tour = await generate(await request({ kind: "stash", objectId: git("rev-parse", "stash") }))
    expect(Object.values(tour.files).map(file => file.path).sort()).toEqual(["file.txt", "note.txt"])
    expect(git("status", "--porcelain")).toBe("")
}, 30000)
