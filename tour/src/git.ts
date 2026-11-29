import { execFileSync } from "node:child_process"
import type { CommitChange } from "./check"

// Git, read-only: a tour reads commits the repository already has with `show`, `diff`, and `merge-base`, and may read
// its remotes' names and URLs. Every output a tour keeps is pinned against the user's configuration, so the same
// commits give the same tour anywhere.

export let pinned = [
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
export let diffOptions = [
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
    /** A file's bytes in a commit. */
    blob(commit: string, path: string): Uint8Array
    /** Each path that differs between two commits, and whether it's a submodule's. */
    changes(from: string, to: string): Map<string, CommitChange>
    /** One file's patch between two commits as text, with `context` lines around each change. */
    diff(from: string, to: string, path: string, context: number): string
    /** A remote's URL, if the repository has that remote. */
    remoteUrl(name: string): string | undefined
    /** The names of the repository's remotes. */
    remotes(): string[]
}

export function openGit(repository: string): Git {
    function run(args: string[]): string
    function run(args: string[], encoding: "buffer"): Uint8Array
    function run(args: string[], encoding: "utf8" | "buffer" = "utf8"): string | Uint8Array {
        try {
            return execFileSync("git", ["-C", repository, ...pinned, ...args], {
                encoding,
                maxBuffer: 512 * 1024 * 1024,
                stdio: ["ignore", "pipe", "pipe"],
                // Paths are paths, never pathspec magic such as `:(glob)`.
                env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_LITERAL_PATHSPECS: "1" },
                windowsHide: true,
            })
        } catch (error) {
            let stderr = String((error as { stderr?: unknown }).stderr ?? "").trim()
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
        // A blob's bytes as they're stored: `show` without a text conversion prints nothing else.
        blob: (commit, path) => run(["show", "--no-textconv", `${revision(commit)}:${path}`], "buffer"),
        changes: (from, to) => parseRawChanges(run(["diff", ...diffOptions, "--raw", "--no-abbrev", "-z", revision(from), revision(to)])),
        // As text: whether a file is binary is the tour's to decide, from its commits alone.
        diff: (from, to, path, context) => run(["diff", ...diffOptions, "--text", `-U${context}`, revision(from), revision(to), "--", path]),
        remoteUrl(name) {
            try {
                return run(["remote", "get-url", revision(name)]).trim() || undefined
            } catch {
                return undefined
            }
        },
        remotes: () => run(["remote"]).split("\n").map(remote => remote.trim()).filter(Boolean),
    }
}

/** `git diff --raw -z` as each path's change: a mode of 160000 on either side is a submodule's. */
export function parseRawChanges(output: string) {
    let fields = output.split("\u0000")
    let changes = new Map<string, CommitChange>()
    for (let index = 0; index + 1 < fields.length; index += 2) {
        let [oldMode, newMode, , , status] = fields[index]!.replace(/^:/, "").split(" ")
        let kind = status?.[0]
        changes.set(fields[index + 1]!, {
            status: kind == "A" ? "added" : kind == "D" ? "deleted" : "modified",
            submodule: oldMode == "160000" || newMode == "160000",
        })
    }
    return changes
}
