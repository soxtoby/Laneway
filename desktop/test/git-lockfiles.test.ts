import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { removeGitLockfiles } from "../src/main/git-lockfiles"

let roots: string[] = []

afterEach(async () => {
    await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe("removeGitLockfiles", () => {
    test("in an open repository's Git directory, removes the named lockfiles and leaves the rest", async () => {
        let gitDirectory = await gitDirectoryWith(["index.lock", "refs/heads/topic.lock", "refs/heads/other.lock"])

        await removeGitLockfiles([gitDirectory], gitDirectory, ["index.lock", "refs/heads/topic.lock"])

        expect(await existing(gitDirectory, ["index.lock", "refs/heads/topic.lock", "refs/heads/other.lock"])).toEqual(["refs/heads/other.lock"])
    })

    test("with a path that isn't a lockfile Laneway names, refuses and removes nothing", async () => {
        let gitDirectory = await gitDirectoryWith(["index.lock", "../outside.lock"])

        let result = removeGitLockfiles([gitDirectory], gitDirectory, ["index.lock", "../outside.lock"])

        await expect(result).rejects.toThrow("../outside.lock isn't a Git lockfile Laneway removes.")
        expect(await existing(gitDirectory, ["index.lock", "../outside.lock"])).toEqual(["index.lock", "../outside.lock"])
    })

    test("in a Git directory no open repository has, refuses and removes nothing", async () => {
        let gitDirectory = await gitDirectoryWith(["index.lock"])

        let result = removeGitLockfiles([join(dirname(gitDirectory), "other", ".git")], gitDirectory, ["index.lock"])

        await expect(result).rejects.toThrow("isn't the Git directory of an open repository.")
        expect(await existing(gitDirectory, ["index.lock"])).toEqual(["index.lock"])
    })
})

async function gitDirectoryWith(paths: string[]) {
    let root = await mkdtemp(join(tmpdir(), "laneway-lockfiles-"))
    roots.push(root)
    let gitDirectory = join(root, "repository", ".git")
    for (let path of paths) {
        await mkdir(dirname(join(gitDirectory, path)), { recursive: true })
        await writeFile(join(gitDirectory, path), "")
    }
    return gitDirectory
}

async function existing(gitDirectory: string, paths: string[]) {
    let found = await Promise.all(paths.map(path => Bun.file(join(gitDirectory, path)).exists()))
    return paths.filter((_path, index) => found[index])
}
