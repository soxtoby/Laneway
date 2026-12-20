import { spawn } from "node:child_process"
import type { TourCommits } from "./check"
import { diffOptions, GitError, parseRawChanges, pinned } from "./git"

// A repository on disk, read for checking a tour: the same Git the tour was resolved with, without waiting on it, and
// the same commands, `show`, `diff`, and `merge-base`. It reads only what the repository holds: a partial clone fetches
// nothing it lacks.

interface Run {
    code: number | null
    stdout: Buffer
    stderr: string
}

/** `executable` is the Git to run, from PATH unless named. */
export function localCommits(repository: string, executable = "git"): TourCommits {
    let git = (args: string[]) =>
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
            child.stdin.end()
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
            let found = await Promise.all(commits.map(async commit => {
                let run = await git(["show", "-s", "--format=%H", `${sha(commit)}^{commit}`])
                if (run.code == 0)
                    return true
                if (/bad object|unknown revision|not a valid object|bad revision/i.test(run.stderr))
                    return false
                return succeeded(run) && true
            }))
            return commits.filter((_, index) => !found[index])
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
            let run = await git(["show", "--no-textconv", `${sha(commit)}:${path}`])
            // A path the commit doesn't have, or a submodule's commit, which isn't in the repository, isn't a file there.
            if (run.code != 0 && /does not exist in|exists on disk, but not in|bad object/i.test(run.stderr))
                return undefined
            return new Uint8Array(succeeded(run))
        },
    }
}
