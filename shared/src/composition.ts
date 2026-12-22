import { z } from "zod"

let oid = z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
let branch = z.string().min(1)

export let CompositionSourceSchema = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("working"), worktreePath: z.string().min(1) }),
    z.object({ kind: z.literal("commit"), objectId: oid, parentId: oid.optional(), branch: branch.optional() }),
    z.object({ kind: z.literal("branch"), branch, tip: oid }),
])

export let CompositionTargetSchema = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("working"), worktreePath: z.string().min(1) }),
    z.object({ kind: z.literal("commit"), objectId: oid, branch }),
    z.object({ kind: z.literal("seam"), parentId: oid, branch }),
    z.object({ kind: z.literal("branch"), branch, tip: oid }),
])

export let CompositionRequestSchema = z.object({
    action: z.literal("compose"),
    source: CompositionSourceSchema,
    target: CompositionTargetSchema,
    mode: z.enum(["move", "copy"]),
    files: z.array(
        z.object({
            path: z.string().min(1),
            version: z.string().optional(),
            entireFile: z.boolean().optional(),
            lineIds: z.array(z.number().int().nonnegative()).min(1).optional(),
        }),
    )
        .optional(),
    inventoryVersion: z.string().optional(),
    selectedRemote: z.string().optional(),
    view: z.enum(["combined", "staged", "unstaged"]).default("combined"),
    message: z.string().default(""),
    descendants: z.boolean().default(true),
    allowConflicts: z.boolean().default(false),
})

/** Replaces one commit's message in place, restacking everything built on it; its tree and author are preserved. */
export let RewordRequestSchema = z.object({
    action: z.literal("reword"),
    objectId: oid,
    branch,
    title: z.string().trim().min(1),
    message: z.string().default(""),
    selectedRemote: z.string().optional(),
})

export let commitActions = ["drop", "revert", "squash"] as const

export function isCommitAction(value: string): value is typeof commitActions[number] {
    return commitActions.some(action => action == value)
}

export let CommitActionRequestSchema = z.object({
    action: z.enum(commitActions),
    objectId: oid,
    branch,
    tip: oid.optional(),
    /** Whole files whose changes a drop takes out of the commit, or a revert reverses; without them the whole commit goes. */
    files: z.array(z.object({ path: z.string().min(1) })).min(1).optional(),
    selectedRemote: z.string().optional(),
    allowConflicts: z.boolean().default(false),
})

export let CompositionPreviewSchema = z.object({
    branches: z.array(z.string()),
    removed: z.array(z.string()),
    removedSubjects: z.record(z.string(), z.string()).optional(),
    conflicts: z.array(z.object({ subject: z.string(), files: z.array(z.string()) })),
    published: z.array(z.string()),
    skipped: z.array(z.string()),
    noop: z.boolean(),
    /** Commits a branch rebase takes onto its destination, oldest first. */
    commits: z.array(z.object({ objectId: oid, subject: z.string() })).optional(),
})

export type CompositionRequest = z.infer<typeof CompositionRequestSchema>
export type CompositionSource = z.infer<typeof CompositionSourceSchema>
export type CompositionTarget = z.infer<typeof CompositionTargetSchema>
export type CompositionPreview = z.infer<typeof CompositionPreviewSchema>
export type RewordRequest = z.infer<typeof RewordRequestSchema>
export type CommitActionRequest = z.infer<typeof CommitActionRequestSchema>
export type RewriteRequest = CompositionRequest | RewordRequest | CommitActionRequest
