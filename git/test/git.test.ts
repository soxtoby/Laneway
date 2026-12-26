import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { resolve } from "node:path"
import { connectRepository, GitError, inferCloneDirectoryName, initializeRepository, isLikelyCloneSource, openRepository, parseGitVersion, readChangedWorktrees, readRegisteredWorktrees, redactGitText, selectGit, startCloneRepository } from "../src/index"

let temporaryDirectories: string[] = []

afterEach(async () => {
    await Promise.all(temporaryDirectories.splice(0).map(path => rm(path, { recursive: true, force: true })))
})

describe("system Git", () => {
    test("repository checks recognize promisor remotes and the last sparse checkout setting", async () => {
        let path = await temporaryDirectory("laneway git config ")
        expect(runGit(path, "init", "--quiet").exitCode).toBe(0)
        expect(runGit(path, "config", "core.sparseCheckout", "on").exitCode).toBe(0)
        expect((await openRepository(path)).descriptor).toMatchObject({ sparse: true, partial: false })
        expect(runGit(path, "config", "--add", "core.sparseCheckout", "off").exitCode).toBe(0)
        expect(runGit(path, "config", "remote.upstream.promisor", "true").exitCode).toBe(0)
        expect((await openRepository(path)).descriptor).toMatchObject({ sparse: false, partial: true })
    })

    test("parses vendor versions and enforces the V1 floor", () => {
        expect(parseGitVersion("git version 2.51.1.windows.1\n")).toBe("2.51.1")
        expect(() => parseGitVersion("git version 2.40.9")).toThrow(GitError)
        expect(() => parseGitVersion("not git")).toThrow(GitError)
    })

    test("redacts credentials, sensitive query values, headers, and exact secrets", () => {
        expect(redactGitText(
            "fatal: https://user:password@example.test/repo.git?token=secret\nAuthorization: bearer secret",
            ["secret"],
        )).toBe("fatal: https://example.test/repo.git?token=[redacted]\nAuthorization: [redacted]")
    })

    test("resolves the selected executable", async () => {
        let git = await selectGit()
        expect(git.version).toMatch(/^\d+\.\d+\.\d+$/)
        expect(git.path.toLowerCase()).toContain("git")

        let explicit = Bun.which("git")!
        expect((await selectGit(explicit)).path).toBe(resolve(explicit))
    })

    test("requires an exact repository root and accepts a linked worktree", async () => {
        let repository = await temporaryDirectory("laneway git root ")
        expect(runGit(repository, "init", "--quiet").exitCode).toBe(0)
        expect(runGit(repository, "config", "user.name", "Laneway Test").exitCode).toBe(0)
        expect(runGit(repository, "config", "user.email", "laneway@example.invalid").exitCode).toBe(0)
        await writeFile(resolve(repository, "README.md"), "initial\n")
        expect(runGit(repository, "add", "README.md").exitCode).toBe(0)
        expect(runGit(repository, "commit", "--quiet", "-m", "Initial").exitCode).toBe(0)
        let child = resolve(repository, "child")
        await Bun.write(resolve(child, ".keep"), "")

        await expect(openRepository(child)).rejects.toMatchObject({ code: "git.invalid-root" })
        expect((await connectRepository(child)).descriptor.root).toBe(repository)

        let linked = await temporaryDirectory("laneway linked ")
        expect(runGit(repository, "worktree", "add", "--detach", linked).exitCode).toBe(0)
        let opened = await openRepository(linked)

        expect(opened.descriptor.mainWorktree).toBe(repository)
        expect(opened.descriptor.selectedWorktree).toBe(linked)
        expect(opened.descriptor.id).toBe(resolve(repository, ".git"))
    })

    test("readChangedWorktrees with changes in some worktrees counts those worktrees, ignoring ignored files and missing worktrees", async () => {
        let repository = await committedRepository("laneway changed worktrees ")
        let edited = await temporaryDirectory("laneway edited ")
        let untracked = await temporaryDirectory("laneway untracked ")
        let missing = resolve(await temporaryDirectory("laneway missing "), "gone")
        for (let linked of [edited, untracked, missing])
            expect(runGit(repository, "worktree", "add", "--detach", linked).exitCode).toBe(0)
        await mkdir(resolve(repository, "build"))
        await writeFile(resolve(repository, "build", "output.txt"), "ignored\n")
        await writeFile(resolve(edited, "README.md"), "edited\n")
        await mkdir(resolve(untracked, "notes"))
        await writeFile(resolve(untracked, "notes", "todo.txt"), "untracked\n")
        await rm(missing, { recursive: true, force: true })

        let result = await readChangedWorktrees(await openRepository(repository))

        expect(result.count).toBe(2)
    })

    test("repository activity distinguishes checkouts and local commits from background fast-forwards", async () => {
        let path = await committedRepository("laneway activity ")
        let git = await openRepository(path)
        let initial = await readChangedWorktrees(git)
        expect(runGit(path, "switch", "-c", "other").exitCode).toBe(0)
        let checkout = await readChangedWorktrees(git, initial.heads)
        expect(checkout.version).toBe(initial.version)
        expect(checkout.activityVersion).not.toBe(initial.activityVersion)

        let next = runGit(path, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "Incoming").stdout.toString().trim()
        expect(runGit(path, "update-ref", "-m", "laneway: fast-forward to origin/other", "refs/heads/other", next).exitCode).toBe(0)
        let fetched = await readChangedWorktrees(git, checkout.heads)
        expect(fetched.heads).toEqual([next])
        expect(fetched.activityVersion).toBe(checkout.activityVersion)
        expect(fetched.committed).toBe(false)

        expect(runGit(path, "commit", "--allow-empty", "-m", "Local").exitCode).toBe(0)
        let committed = await readChangedWorktrees(git, fetched.heads)
        expect(committed.committed).toBe(true)
        expect((await readChangedWorktrees(git, committed.heads)).committed).toBe(false)
    })

    test("readChangedWorktrees with a changed file edited again gives a new version, and the same one while nothing changes", async () => {
        let repository = await committedRepository("laneway changes version ")
        await writeFile(resolve(repository, "README.md"), "edited\n")
        let git = await openRepository(repository)
        let first = await readChangedWorktrees(git)

        let unchanged = await readChangedWorktrees(git)
        await writeFile(resolve(repository, "README.md"), "edited again\n")
        let editedAgain = await readChangedWorktrees(git)

        expect(unchanged).toEqual(first)
        expect(editedAgain.count).toBe(1)
        expect(editedAgain.version == first.version).toBe(false)
    })

    test("readRegisteredWorktrees with a leftover worktree folder that has no gitdir file lists only the registered worktrees", async () => {
        let repository = await committedRepository("laneway leftover registration ")
        let linked = await temporaryDirectory("laneway linked ")
        expect(runGit(repository, "worktree", "add", "--detach", linked).exitCode).toBe(0)
        // Git LFS can leave its cache behind in a removed worktree's folder, which Git ignores and prunes.
        let leftover = resolve(repository, ".git", "worktrees", "leftover", "lfs", "objects")
        await mkdir(leftover, { recursive: true })
        await writeFile(resolve(leftover, "object"), "cached\n")

        let result = await readRegisteredWorktrees(await openRepository(repository))

        expect(result.map(worktree => worktree.path)).toEqual([repository, linked])
    })

    test.if(process.platform == "win32")("sees untracked files beyond the Windows path limit", async () => {
        let repository = await temporaryDirectory("laneway-long-paths-")
        expect(runGit(repository, "init", "--quiet").exitCode).toBe(0)
        expect(runGit(repository, "config", "user.name", "Laneway Test").exitCode).toBe(0)
        expect(runGit(repository, "config", "user.email", "laneway@example.invalid").exitCode).toBe(0)
        await writeFile(resolve(repository, "README.md"), "initial\n")
        expect(runGit(repository, "add", "README.md").exitCode).toBe(0)
        expect(runGit(repository, "commit", "--quiet", "-m", "Initial").exitCode).toBe(0)
        let deep = resolve(repository, "src")
        while (deep.length < 300)
            deep = resolve(deep, `segment-${"x".repeat(40)}`)
        await mkdir(deep, { recursive: true })
        await writeFile(resolve(deep, "leaf.txt"), "deep\n")

        let state = await (await connectRepository(repository)).readWorktreeState(repository)

        expect(state.untracked.some(file => file.endsWith("/leaf.txt"))).toBe(true)
    })

    test("rejects bare repositories with an explanation", async () => {
        let repository = await temporaryDirectory("laneway-bare-")
        expect(runGit(repository, "init", "--bare", "--quiet").exitCode).toBe(0)

        await expect(openRepository(repository)).rejects.toMatchObject({
            code: "git.bare-repository",
            message: expect.stringContaining("Main Worktree"),
        })
    })

    test("explains a linked worktree whose Main Worktree is missing", async () => {
        let repository = await temporaryDirectory("laneway-missing-main-")
        let linkedParent = await temporaryDirectory("laneway-missing-main-linked-")
        let linked = resolve(linkedParent, "linked")
        expect(runGit(repository, "init", "--quiet").exitCode).toBe(0)
        expect(runGit(repository, "config", "user.name", "Laneway Test").exitCode).toBe(0)
        expect(runGit(repository, "config", "user.email", "laneway@example.invalid").exitCode).toBe(0)
        await writeFile(resolve(repository, "README.md"), "initial\n")
        expect(runGit(repository, "add", "README.md").exitCode).toBe(0)
        expect(runGit(repository, "commit", "--quiet", "-m", "Initial").exitCode).toBe(0)
        expect(runGit(repository, "worktree", "add", "--detach", linked).exitCode).toBe(0)
        await rm(repository, { recursive: true, force: true })

        await expect(openRepository(linked)).rejects.toMatchObject({
            code: "git.missing-main-worktree",
            message: expect.stringContaining("Main Worktree"),
        })
    })

    for (let objectFormat of ["sha1", "sha256"] as const) {
        test(`initializes and mutates a ${objectFormat} repository`, async () => {
            let repository = resolve(await temporaryDirectory(`laneway-${objectFormat}-`), "repository")
            expect(runGit(resolve(repository, ".."), "init", `--object-format=${objectFormat}`, "--quiet", repository).exitCode).toBe(0)
            let git = await openRepository(repository)
            expect(git.descriptor.objectFormat).toBe(objectFormat)

            let objectId = await git.hashObject(`${objectFormat}\n`)
            await git.updateRefs([{ ref: "refs/laneway/test/object-format", before: null, after: objectId }])
            expect(await git.resolveRef("refs/laneway/test/object-format")).toBe(objectId)

            await git.updateRefs([{ ref: "refs/laneway/test/object-format", before: objectId, after: null }])
            expect(await git.resolveRef("refs/laneway/test/object-format")).toBeNull()
        })
    }

    test("initializes populated directories and clones a disposable local remote", async () => {
        let populated = await temporaryDirectory("laneway-init-")
        await writeFile(resolve(populated, "kept.txt"), "keep me")

        let initialized = await initializeRepository({ path: populated, initialBranch: "entry-test" })
        expect(initialized.descriptor.root).toBe(populated)
        expect(await Bun.file(resolve(populated, "kept.txt")).text()).toBe("keep me")

        let destination = resolve(await temporaryDirectory("laneway-clone-parent-"), "cloned repository")
        let clone = await startCloneRepository({ source: populated, destination })
        expect((await clone.result).descriptor.root).toBe(destination)
    })

    test("rejects a non-empty clone destination without changing it", async () => {
        let source = await temporaryDirectory("laneway-clone-source-")
        expect(runGit(source, "init", "--quiet").exitCode).toBe(0)
        let destination = await temporaryDirectory("laneway-clone-conflict-")
        await writeFile(resolve(destination, "keep.txt"), "keep me")

        await expect(startCloneRepository({ source, destination })).rejects.toMatchObject({
            code: "git.destination-conflict",
            details: { destination },
        })
        expect(await Bun.file(resolve(destination, "keep.txt")).text()).toBe("keep me")
    })

    test("cancels clone without deleting a destination Laneway created", async () => {
        let source = await temporaryDirectory("laneway-cancel-source-")
        expect(runGit(source, "init", "--quiet").exitCode).toBe(0)
        expect(runGit(source, "config", "user.name", "Laneway Test").exitCode).toBe(0)
        expect(runGit(source, "config", "user.email", "laneway@example.invalid").exitCode).toBe(0)
        for (let index = 0; index < 250; index += 1)
            await writeFile(resolve(source, `file-${index}.txt`), `${"content ".repeat(500)}${index}\n`)
        expect(runGit(source, "add", ".").exitCode).toBe(0)
        expect(runGit(source, "commit", "--quiet", "-m", "Clone source").exitCode).toBe(0)

        let destination = resolve(await temporaryDirectory("laneway-cancel-parent-"), "partial")
        let clone = await startCloneRepository({ source: `file:///${source.replaceAll("\\", "/")}`, destination })
        clone.cancel()

        await expect(clone.result).rejects.toMatchObject({
            code: "git.cancelled",
            details: { destination, createdDestination: true },
        })
    })

    test("infers ordinary clone directory names", () => {
        expect(inferCloneDirectoryName("https://example.test/org/repo.git")).toBe("repo")
        expect(inferCloneDirectoryName("git@example.test:org/repo.git")).toBe("repo")
        expect(inferCloneDirectoryName("D:\\Source\\repo")).toBe("repo")
        expect(inferCloneDirectoryName("C:\\Users\\developer\\repo.git\\")).toBe("repo")
        expect(inferCloneDirectoryName("D:/Source/repo")).toBe("repo")
    })

    test("recognizes text that could be a clone source", () => {
        expect(isLikelyCloneSource("https://example.test/org/repo.git")).toBe(true)
        expect(isLikelyCloneSource("  ssh://git@example.test/org/repo.git\n")).toBe(true)
        expect(isLikelyCloneSource("git@example.test:org/repo.git")).toBe(true)
        expect(isLikelyCloneSource("example.test:org/repo.git")).toBe(true)
        expect(isLikelyCloneSource("")).toBe(false)
        expect(isLikelyCloneSource("D:\\Source\\repo")).toBe(false)
        expect(isLikelyCloneSource("Clone https://example.test/org/repo.git today")).toBe(false)
        expect(isLikelyCloneSource("fix: tidy the clone dialog")).toBe(false)
    })
})

async function temporaryDirectory(prefix: string) {
    let path = await mkdtemp(resolve(tmpdir(), prefix))
    temporaryDirectories.push(path)
    return path
}

/** A repository with one commit holding README.md, and a .gitignore that ignores build/. */
async function committedRepository(prefix: string) {
    let repository = await temporaryDirectory(prefix)
    expect(runGit(repository, "init", "--quiet").exitCode).toBe(0)
    expect(runGit(repository, "config", "user.name", "Laneway Test").exitCode).toBe(0)
    expect(runGit(repository, "config", "user.email", "laneway@example.invalid").exitCode).toBe(0)
    await writeFile(resolve(repository, ".gitignore"), "build/\n")
    await writeFile(resolve(repository, "README.md"), "initial\n")
    expect(runGit(repository, "add", ".gitignore", "README.md").exitCode).toBe(0)
    expect(runGit(repository, "commit", "--quiet", "-m", "Initial").exitCode).toBe(0)
    return repository
}

function runGit(cwd: string, ...args: string[]) {
    return Bun.spawnSync(["git", ...args], { cwd, stderr: "pipe", stdout: "pipe" })
}
