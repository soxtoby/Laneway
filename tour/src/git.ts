import { execFileSync } from "node:child_process"

// Git, read-only: a tour reads commits the repository already has with `show`, `diff`, and `merge-base`, and may read
// a remote's URL. Every output a tour keeps is pinned against the user's configuration, so the same commits give the
// same tour anywhere.

let pinned = [
    "-c",
    "core.quotePath=false",
    "-c",
    "diff.noprefix=false",
    "-c",
    "diff.mnemonicPrefix=false",
    "-c",
    "diff.relative=false",
    "-c",
    "diff.suppressBlankEmpty=false",
    "-c",
    "diff.indentHeuristic=true",
    "-c",
    "log.showSignature=false",
    "-c",
    "color.ui=never",
]
let diffOptions = [
    "--no-ext-diff",
    "--no-textconv",
    "--no-color",
    "--no-renames",
    "--src-prefix=a/",
    "--dst-prefix=b/",
    "--inter-hunk-context=0",
    "--diff-algorithm=myers",
]

export class GitError extends Error {}

export interface Git {
    /** The commit a ref names. */
    commit(ref: string): string
    mergeBase(one: string, other: string): string
    /** A file's text in a commit. */
    show(commit: string, path: string): string
    /** Each changed path's status, A, D, M, or T, between two commits. */
    changes(from: string, to: string): Map<string, string>
    /** Each changed path's added and removed lines; a binary file has none. */
    numstat(from: string, to: string): Map<string, { added: number; removed: number } | undefined>
    /** One file's patch between two commits, with `context` lines around each change. */
    diff(from: string, to: string, path: string, context: number): string
    /** A remote's URL, if the repository has that remote. */
    remoteUrl(name: string): string | undefined
}

export function openGit(repository: string): Git {
    let run = (args: string[]) => {
        try {
            return execFileSync("git", ["-C", repository, ...pinned, ...args], {
                encoding: "utf8",
                maxBuffer: 512 * 1024 * 1024,
                stdio: ["ignore", "pipe", "pipe"],
                // Paths are paths, never pathspec magic such as `:(glob)`.
                env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_LITERAL_PATHSPECS: "1" },
                windowsHide: true,
            })
        } catch (error) {
            let stderr = (error as { stderr?: string }).stderr?.trim()
            throw new GitError(stderr || (error instanceof Error ? error.message : String(error)))
        }
    }
    let revision = (ref: string) => {
        if (ref.startsWith("-") || /\s/.test(ref))
            throw new GitError(`Not a ref: ${ref}`)
        return ref
    }
    return {
        commit: ref => run(["show", "-s", "--no-patch", "--format=%H", `${revision(ref)}^{commit}`]).trim(),
        mergeBase: (one, other) => run(["merge-base", revision(one), revision(other)]).trim(),
        show: (commit, path) => run(["show", "--no-textconv", `${revision(commit)}:${path}`]),
        changes(from, to) {
            let fields = run(["diff", ...diffOptions, "--name-status", "-z", revision(from), revision(to)]).split("\0")
            let changes = new Map<string, string>()
            for (let index = 0; index + 1 < fields.length; index += 2)
                changes.set(fields[index + 1]!, fields[index]!)
            return changes
        },
        numstat(from, to) {
            let stats = new Map<string, { added: number; removed: number } | undefined>()
            for (let entry of run(["diff", ...diffOptions, "--numstat", "-z", revision(from), revision(to)]).split("\0")) {
                let [added, removed, path] = entry.split("\t")
                if (path != undefined)
                    stats.set(path, added == "-" ? undefined : { added: Number(added), removed: Number(removed) })
            }
            return stats
        },
        diff: (from, to, path, context) => run(["diff", ...diffOptions, `-U${context}`, revision(from), revision(to), "--", path]),
        remoteUrl(name) {
            try {
                return run(["remote", "get-url", revision(name)]).trim() || undefined
            } catch {
                return undefined
            }
        },
    }
}
