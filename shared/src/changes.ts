import { z } from "zod"
import { type EntryError } from "./workspace"

export type DiffLayout = "unified" | "split"

/** How a change file list lays out its rows and whether it groups them first. */
export interface FileListView {
    layout: FileListLayout
    grouping: FileListGrouping
}
/** Flat rows show their folders inline; a tree nests rows under collapsible folders. */
export type FileListLayout = "flat" | "tree"
/** `change` groups by added, changed, and removed; `kind` groups docs, implementation, test, and generated files. */
export type FileListGrouping = "none" | "change" | "kind"

export let defaultFileListView: FileListView = { layout: "flat", grouping: "none" }

export interface CommitDetails {
    subject: string
    authorName: string
    authoredAt: number
}

/** One end of a Branch Comparison. Branch identities follow their tips, so a comparison between them stays live. */
export type ComparisonRef =
    | { kind: "commit"; objectId: string; tag?: string; details?: CommitDetails }
    | { kind: "branch"; ref: string }
    /** The merge base of `ref` and `withRef`, so a diff from here to `withRef` shows only `withRef`'s own changes. */
    | { kind: "merge-base"; ref: string; withRef: string }

export type ComparisonRefsResult = { ok: true; refs: ComparisonRef[] } | { ok: false; error: EntryError }
export type ComparisonCommitResult = { ok: true; objectId: string; details: CommitDetails } | { ok: false; error: EntryError }

export type DiffSource =
    | { kind: "working"; worktreePath: string }
    | { kind: "commit"; objectId: string; parentId?: string }
    /**
     * Resolves to immutable trees. The worktree paths include the checked-out files on the left and right respectively.
     */
    | { kind: "refs"; from: ComparisonRef; to: ComparisonRef; fromWorktreePath?: string; worktreePath?: string }
    | { kind: "comparison"; fromObjectId: string; toObjectId: string }
    /** A stash's changes since the commit it was made on, with the untracked files it holds listed among them as added. */
    | { kind: "stash"; objectId: string }

export interface ChangedFile {
    path: string
    oldPath?: string
    status: string
    staged: boolean
    unstaged: boolean
    untracked: boolean
    ignored: boolean
    conflicted: boolean
    submodule?: string
    oldMode?: string
    newMode?: string
}

/** A file opened for context alongside a comparison, outside its list of changes. */
export function unchangedFile(path: string): ChangedFile {
    return { path, status: "unchanged", staged: false, unstaged: false, untracked: false, ignored: false, conflicted: false }
}

export interface ChangesRequest {
    source: DiffSource
    /** Recheck the staged paths against a cached Working Changes list first. */
    refresh?: { version: string; paths: string[] }
    includeIgnored?: boolean
    /** Return the complete comparison instead of one page of changed files. */
    allFiles?: boolean
    offset?: number
}

export interface ChangesInventory {
    source: DiffSource
    workingVersions?: Record<string, string>
    /** Reused other paths. Follow with a full quiet read. */
    partial?: boolean
    version: string
    files: ChangedFile[]
    parents: string[]
    nextOffset?: number
}

export type DiffView = "combined" | "staged" | "unstaged" | "base" | "ours" | "theirs"

export interface FileDiffRequest {
    source: DiffSource
    path: string
    /** Show a path outside a comparison's changes as read-only context. */
    unchanged?: boolean
    view?: DiffView
    entireFile?: boolean
    /** Compares lines without their whitespace, so changes to it alone don't show and its lines can't be chosen. */
    ignoreWhitespace?: boolean
    offset?: number
    inventoryVersion?: string
    // Bypass preview snapshots and validate fresh content before using a selection or extending a page.
    expectedVersion?: string
}

export interface DiffLine {
    id: number
    kind: "context" | "addition" | "deletion" | "hunk" | "notice"
    text: string
    oldLine?: number
    newLine?: number
    hunk: number
}

/** Inclusive line-number ranges on each side of a file's standard `--unified=3` patch. */
export interface PatchLines {
    /** Deleted lines on the old side. */
    old: [number, number][]
    /** Added and context lines on the new side. */
    new: [number, number][]
}

export interface PatchLinesRequest {
    source: DiffSource
    path: string
    oldPath?: string
}

export type PatchLinesResult = { ok: true; patch: PatchLines } | { ok: false; error: EntryError }

export function addPatchRange(ranges: [number, number][], line: number) {
    let last = ranges.at(-1)
    if (last && line >= last[0] && line <= last[1] + 1)
        last[1] = Math.max(last[1], line)
    else
        ranges.push([line, line])
}

/** Whether a line on `side` belongs to `patch`. */
export function hasPatchLine(patch: PatchLines, side: "old" | "new", line: number) {
    return patch[side].some(([start, end]) => line >= start && line <= end)
}

/** Context and additions target the new side. Only a deletion can match an old line number. */
export function patchLinesFromDiff(lines: DiffLine[]): PatchLines {
    let old: [number, number][] = []
    let current: [number, number][] = []
    for (let line of lines) {
        if (line.newLine != undefined)
            addPatchRange(current, line.newLine)
        else if (line.oldLine != undefined)
            addPatchRange(old, line.oldLine)
    }
    return { old, new: current }
}

export interface FileDiffPage {
    source: DiffSource
    file: ChangedFile
    view: DiffView
    entireFile?: boolean
    ignoreWhitespace?: boolean
    version: string
    lines: DiffLine[]
    nextOffset?: number
    summary: string[]
    selectable: boolean
}

export interface ChangeSelection {
    source: DiffSource
    path: string
    version: string
    lineIds: number[]
    rename: boolean
}

export interface FileImageRequest {
    source: DiffSource
    path: string
    view?: DiffView
    inventoryVersion?: string
    /** Download Git LFS objects that are not in the local store instead of reporting them as `lfs`. */
    fetchLfs?: boolean
}

/** One version of a file's bytes. An `lfs` version is a pointer whose object has not been downloaded yet. */
export type FileContent =
    | { state: "ready"; bytes: Uint8Array; size: number }
    | { state: "lfs"; size: number }
    | { state: "unavailable"; reason: string }

/** Both versions of a file compared whole: a picture or an audio file. */
export interface FileImagePage {
    source: DiffSource
    file: ChangedFile
    view: DiffView
    version: string
    /** Absent when the file was added, or when the view shows one conflict stage. */
    old?: FileContent
    /** Absent when the file was deleted. */
    new?: FileContent
}

export type ChangesResult = { ok: true; inventory: ChangesInventory } | { ok: false; error: EntryError }

/** How many of a repository's worktrees have Working Changes, with a version that changes whenever any of them do. */
export interface ChangedWorktrees {
    count: number
    version: string
    /** Also tracks which branches are checked out, independent of background fast-forwards. */
    activityVersion?: string
    heads?: string[]
    committed?: boolean
}

export type ChangedWorktreesResult = { ok: true; changes: ChangedWorktrees } | { ok: false; error: EntryError }

export type FileDiffResult = { ok: true; page: FileDiffPage } | { ok: false; error: EntryError }

export type FileImageResult = { ok: true; page: FileImagePage } | { ok: false; error: EntryError }

/** Any file as one side of a comparison has it, such as a changed Markdown document or a picture it shows. */
export interface FileVersionRequest {
    source: DiffSource
    path: string
    view?: DiffView
    /** The version the comparison starts from, or the one it ends at. */
    side: "old" | "new"
    fetchLfs?: boolean
}

/** A file's content in one version, or `missing` when that version doesn't have the file. */
export type FileVersion = FileContent | { state: "missing" }

export type FileVersionResult = { ok: true; content: FileVersion } | { ok: false; error: EntryError }

/** A picture from the web that a Markdown document shows. */
export type RemoteImageResult = { ok: true; bytes: Uint8Array; mimeType: string } | { ok: false; reason: string }

let objectIdSchema = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/)
let branchRefSchema = z.string().regex(/^refs\/(heads|remotes)\/.+/)

export let ComparisonRefSchema = z.discriminatedUnion("kind", [
    z.object({
        kind: z.literal("commit"),
        objectId: objectIdSchema,
        tag: z.string().min(1).optional(),
        details: z.object({ subject: z.string(), authorName: z.string(), authoredAt: z.number() }).optional(),
    }),
    z.object({ kind: z.literal("branch"), ref: branchRefSchema }),
    z.object({ kind: z.literal("merge-base"), ref: branchRefSchema, withRef: branchRefSchema }),
])

export let DiffSourceSchema = z.discriminatedUnion("kind", [
    z.object({
        kind: z.literal("refs"),
        from: ComparisonRefSchema,
        to: ComparisonRefSchema,
        fromWorktreePath: z.string().min(1).optional(),
        worktreePath: z.string().min(1).optional(),
    }),
    z.object({ kind: z.literal("comparison"), fromObjectId: objectIdSchema, toObjectId: objectIdSchema }),
    z.object({ kind: z.literal("working"), worktreePath: z.string().min(1) }),
    z.object({ kind: z.literal("commit"), objectId: objectIdSchema, parentId: objectIdSchema.optional() }),
    z.object({ kind: z.literal("stash"), objectId: objectIdSchema }),
])

export let FileListViewSchema = z.object({
    layout: z.enum(["flat", "tree"]),
    grouping: z.enum(["none", "change", "kind"]),
})

export let ChangesRequestSchema = z.object({
    source: DiffSourceSchema,
    refresh: z.object({ version: z.string(), paths: z.array(z.string()) }).optional(),
    includeIgnored: z.boolean().optional(),
    allFiles: z.boolean().optional(),
    offset: z.number().int().nonnegative().optional(),
})

export let FileDiffRequestSchema = z.object({
    source: DiffSourceSchema,
    path: z.string().min(1),
    unchanged: z.boolean().optional(),
    view: z.enum(["combined", "staged", "unstaged", "base", "ours", "theirs"]).optional(),
    entireFile: z.boolean().optional(),
    ignoreWhitespace: z.boolean().optional(),
    offset: z.number().int().nonnegative().optional(),
    inventoryVersion: z.string().optional(),
    expectedVersion: z.string().optional(),
})

export let PatchLinesRequestSchema = z.object({
    source: DiffSourceSchema,
    path: z.string().min(1),
    oldPath: z.string().min(1).optional(),
})

export let FileImageRequestSchema = z.object({
    source: DiffSourceSchema,
    path: z.string().min(1),
    view: z.enum(["combined", "staged", "unstaged", "base", "ours", "theirs"]).optional(),
    inventoryVersion: z.string().optional(),
    fetchLfs: z.boolean().optional(),
})

export let FileVersionRequestSchema = z.object({
    source: DiffSourceSchema,
    path: z.string().min(1),
    view: z.enum(["combined", "staged", "unstaged", "base", "ours", "theirs"]).optional(),
    side: z.enum(["old", "new"]),
    fetchLfs: z.boolean().optional(),
})
