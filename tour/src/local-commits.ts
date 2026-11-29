import { spawn } from "node:child_process"
import type { TourCommits } from "./check"
import { diffOptions, GitError, parseRawChanges, pinned } from "./git"

// A repository on disk, read for checking a tour: the same Git the tour was resolved with, without waiting on it. It
// reads only what the repository holds: a partial clone fetches nothing it lacks.

interface Run {
    code: number | null
    stdout: Buffer
    stderr: string
}

/** `executable` is the Git to run, from PATH unless named. */
export function localCommits(repository: string, executable = "git"): TourCommits {
    let git = (args: string[], input?: string) =>
        new Promise<Run>((resolve, reject) => {
            let child = spawn(executable, ["-C", repository, ...pinned, ...args], {
                env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_LITERAL_PATHSPECS: "1", GIT_NO_LAZY_FETCH: "1" },
                windowsHide: true,
            })
            let stdout: Buffer[] = []
            let stderr: Buffer[] = []
            child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk))
            child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk))
            child.on("error", reject)
            child.on("close", code => resolve({ code, stdout: Buffer.concat(stdout), stderr: Buffer.concat(stderr).toString("utf8").trim() }))
            child.stdin.end(input ?? "")
        })
    let succeeded = (run: Run) => {
        if (run.code != 0)
            throw new GitError(run.stderr || `git exited with ${run.code}`)
        return run.stdout
    }
    let sha = (value: string) => {
        if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(value))
            throw new GitError(`Not a commit: ${value}`)
        return value
    }
    return {
        async missing(commits) {
            let output = succeeded(await git(["cat-file", "--batch-check=%(objecttype)"], commits.map(commit => `${sha(commit)}^{commit}\n`).join("")))
            let types = output.toString("utf8").split("\n")
            return commits.filter((_, index) => types[index] != "commit")
        },
        async mergeBase(one, other) {
            let run = await git(["merge-base", sha(one), sha(other)])
            // Git exits with 1 when the commits share no history.
            return run.code == 1 && !run.stderr ? undefined : succeeded(run).toString("utf8").trim()
        },
        async changes(from, to) {
            return parseRawChanges(succeeded(await git(["diff", ...diffOptions, "--raw", "--no-abbrev", "-z", sha(from), sha(to)])).toString("utf8"))
        },
        async read(commit, path) {
            if (path.includes("\n"))
                throw new GitError(`A path with a line break can't be read: ${JSON.stringify(path)}`)
            let output = succeeded(await git(["cat-file", "--batch"], `${sha(commit)}:${path}\n`))
            let end = output.indexOf(0x0a)
            let [, type, size] = output.subarray(0, end).toString("utf8").split(" ")
            // A path the commit doesn't have, or a submodule's commit, isn't a file there.
            if (type != "blob")
                return undefined
            return new Uint8Array(output.subarray(end + 1, end + 1 + Number(size)))
        },
    }
}
