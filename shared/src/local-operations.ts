import { z } from "zod"
import { CommitActionRequestSchema, CompositionPreviewSchema, CompositionRequestSchema, isCommitAction, RewordRequestSchema, type RewriteRequest } from "./composition"

let oid = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)

export let LocalRequestSchema = z.discriminatedUnion("action", [
    CompositionRequestSchema,
    RewordRequestSchema,
    CommitActionRequestSchema,
    /** The commit form needs only HEAD until it opens for review. This request never mutates Git. */
    z.object({ action: z.literal("commit-info"), path: z.string(), review: z.boolean() }),
    z.object({
        action: z.literal("commit"),
        path: z.string(),
        title: z.string().trim().min(1),
        message: z.string().default(""),
        /** Replaces the worktree's last commit instead, keeping its parents and author. */
        amend: z.boolean().optional(),
        acceptHooks: z.string().optional(),
    }),
    z.object({ action: z.literal("stage"), path: z.string(), files: z.array(z.string().min(1)).optional(), unstage: z.boolean().default(false) }),
    z.object({ action: z.literal("branch-create"), name: z.string().min(1), commit: oid.optional(), path: z.string().optional() }),
    z.object({ action: z.literal("branch-rename"), name: z.string().min(1), newName: z.string().min(1) }),
    z.object({ action: z.literal("branch-delete"), name: z.string().min(1), confirmed: z.boolean().default(false) }),
    /** Moves the local branch `base` up to `branch`'s tip, so it holds the branch's commits as they are. */
    z.object({ action: z.literal("move-into-base"), branch: z.string().min(1), tip: oid, base: z.string().startsWith("refs/heads/"), baseTip: oid }),
    /**
     * Moves the branch checked out in the worktree at `path` back from `head` to `commit`, an earlier commit in its
     * history, leaving the index and files as they are.
     */
    z.object({ action: z.literal("soft-reset"), path: z.string().min(1), branch: z.string().startsWith("refs/heads/"), head: oid, commit: oid }),
    /** Tags a commit, annotated when the tag has a message, and creates the tag on `remote` too; a refused push leaves no tag. */
    z.object({ action: z.literal("tag-create"), name: z.string().min(1), commit: oid, message: z.string().default(""), remote: z.string().min(1).optional() }),
    z.object({ action: z.literal("stash-create"), path: z.string(), label: z.string().default("") }),
    z.object({ action: z.literal("stash-apply"), path: z.string(), objectId: oid }),
    z.object({ action: z.literal("stash-drop"), objectId: oid }),
    /** Gives a stash to another local branch, or to none; the stash itself, and the commit it was made on, stay as they are. */
    z.object({ action: z.literal("stash-move"), objectId: oid, branch: z.string().min(1).nullable() }),
])
export type LocalRequest = z.infer<typeof LocalRequestSchema>

export function isRewriteRequest(request: LocalRequest): request is RewriteRequest {
    return request.action == "compose" || request.action == "reword" || isCommitAction(request.action)
}

/** These requests already name everything the user chose. The Engine checks and performs them under one lock. */
export function isImmediateLocal(request: LocalRequest) {
    switch (request.action) {
        case "stage":
            return request.files != undefined
        case "branch-create":
            return !request.path && !!request.commit
        case "branch-delete":
            return request.confirmed
        case "branch-rename":
        case "tag-create":
        case "move-into-base":
        case "soft-reset":
        case "stash-apply":
        case "stash-drop":
        case "stash-move":
            return true
        default:
            return false
    }
}

export let LocalPreviewSchema = z.object({
    /** The exact tree reviewed for a commit, including untracked files when nothing is staged. */
    commitTree: oid.optional(),
    composition: CompositionPreviewSchema.optional(),
    token: z.string(),
    affected: z.array(z.string()),
    uniqueCommits: z.boolean(),
    /** The commits a Move into Base adds to its base, or those a soft reset moves its branch back past. */
    commitCount: z.number().int().optional(),
    branch: z.string().optional(),
    unborn: z.boolean(),
    /** The worktree's HEAD commit, which an amend replaces; its message split as the commit form shows it. */
    lastCommit: z.object({ objectId: z.string(), title: z.string(), message: z.string() }).optional(),
    suggestedBranch: z.string(),
    staged: z.boolean(),
    files: z.array(z.string()),
    stashes: z.array(z.object({ objectId: z.string(), label: z.string(), branch: z.string().nullable() })),
    worktrees: z.array(z.object({ path: z.string(), name: z.string(), branch: z.string().optional() })),
})
export type LocalPreview = z.infer<typeof LocalPreviewSchema>

export let LocalResultSchema = z.object({
    type: z.literal("result"),
    command: z.enum(["local", "local-preview"]),
    status: z.enum(["performed", "preview", "hook-review", "failed"]),
    preview: LocalPreviewSchema.optional(),
    /** Valid for a staged commit only. An empty index diff still requires a review of all working files. */
    stagedToken: z.string().optional(),
    indexPaths: z.array(z.string()).optional(),
    operationId: z.string().optional(),
    committed: z.object({
        action: z.literal("commit"),
        branch: z.string(),
        previous: oid,
        objectId: oid,
        subject: z.string(),
        authoredAt: z.number(),
    }).optional(),
    message: z.string().optional(),
    changedFiles: z.array(z.string()).optional(),
    hookToken: z.string().optional(),
    /** A pre-commit hook that failed when it checked an operation's result, and what it printed. */
    hookFailure: z.object({ message: z.string(), output: z.string() }).optional(),
})
export type LocalResult = z.infer<typeof LocalResultSchema>
export type LocalActionResult = { ok: true; result: LocalResult } | { ok: false; error: { message: string; code?: string } }

export interface CommitDraft {
    title: string
    message: string
    branch: string
}

export let CommitDraftSchema = z.object({ title: z.string(), message: z.string(), branch: z.string() })
