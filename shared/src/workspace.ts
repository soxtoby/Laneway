import { z } from "zod"
import type { AISettings } from "./ai"
import { type ComparisonRef, type DiffLayout } from "./changes"
import type { RepositoryIdentity } from "./repository-icon"
import type { RepositoryScript, RepositoryScripts } from "./repository-script"
import type { TourSettings } from "./tours"

export type ObjectFormat = "sha1" | "sha256"

export interface GitInstallationInfo {
    path: string
    version: string
}

export interface RepositoryInfo {
    id: string
    root: string
    mainWorktree: string
    selectedWorktree: string
    commonDirectory: string
    gitDirectory: string
    objectFormat: ObjectFormat
    shallow: boolean
    partial: boolean
    sparse: boolean
    git: GitInstallationInfo
}

export interface BranchWorkspaceColumn {
    worktreeId?: string
    collapsed?: boolean
    diffLayout?: DiffLayout
    kind: "branch"
    id: string
    ref: string
    lastSeenObjectId: string
    width: number
    worktreePath?: string
}

export interface VirtualBranchWorkspaceColumn {
    worktreeId?: string
    collapsed?: boolean
    diffLayout?: DiffLayout
    kind: "virtual"
    id: string
    worktreePath: string
    lastSeenObjectId: string
    width: number
}

/** A Branch Comparison Column. Its refs are identities, so the comparison stays live across restarts. */
export interface ComparisonWorkspaceColumn {
    collapsed?: boolean
    diffLayout?: DiffLayout
    kind: "comparison"
    id: string
    from: ComparisonRef
    to: ComparisonRef
    /** Ends at the worktree's files, its Working Changes included, while `to` is a branch checked out in one. */
    includeWorking?: boolean
    includeFromWorking?: boolean
    width: number
}

/** A Stash Column. A stash's object ID stays its own while its place in Git's stash list shifts. */
export interface StashWorkspaceColumn {
    collapsed?: boolean
    diffLayout?: DiffLayout
    kind: "stash"
    id: string
    objectId: string
    width: number
}

/** A Pull Request Column. Its number names it on the repository's provider; its title shows until it's read again. */
export interface PullRequestWorkspaceColumn {
    collapsed?: boolean
    diffLayout?: DiffLayout
    kind: "pull-request"
    id: string
    number: number
    title: string
    width: number
}

export type WorkspaceColumn =
    | BranchWorkspaceColumn
    | VirtualBranchWorkspaceColumn
    | ComparisonWorkspaceColumn
    | StashWorkspaceColumn
    | PullRequestWorkspaceColumn

export const RepositoryActivitySchema = z.object({
    lastActiveAt: z.number().int().nonnegative(),
    /** Only an explicit snooze persists independently of the inactivity period. */
    snoozed: z.boolean().optional(),
    version: z.string().min(1).optional(),
    heads: z.array(z.string()).optional(),
})

export type RepositoryActivity = z.infer<typeof RepositoryActivitySchema>

export interface AvailableOpenRepository extends RepositoryIdentity, RepositoryScripts {
    activity?: RepositoryActivity
    status: "available"
    id: string
    path: string
    info: RepositoryInfo
    /** The repository's one unambiguous favicon, shown when the user has not chosen an icon. */
    favicon?: string
    columns: WorkspaceColumn[]
    focusedColumnId?: string
    layoutInitialized: boolean
    /** The version of its Working Changes when it was last left, which show as seen until it changes. */
    seenChangesVersion?: string
}

export interface MissingOpenRepository extends RepositoryIdentity, RepositoryScripts {
    activity?: RepositoryActivity
    status: "missing"
    id: string
    path: string
    name: string
    columns: WorkspaceColumn[]
    focusedColumnId?: string
    layoutInitialized: boolean
    seenChangesVersion?: string
    error: EntryError
}

export type OpenRepository = AvailableOpenRepository | MissingOpenRepository

export interface Workspace {
    repositories: OpenRepository[]
    activeRepositoryId?: string
    /** The Repository Scripts saved for every repository, which each lists before its own. */
    scripts?: RepositoryScript[]
    persistenceError?: EntryError
}

export type EntryErrorCode =
    | "git.unavailable"
    | "git.too-old"
    | "git.invalid-root"
    | "git.bare-repository"
    | "git.missing-main-worktree"
    | "git.unsupported-format"
    | "git.authentication-required"
    | "git.destination-conflict"
    | "git.cancelled"
    | "git.command-failed"
    | "settings.corrupt"
    | "settings.write-failed"
    | "workspace.corrupt"
    | "workspace.unsupported-version"
    | "workspace.write-failed"
    | "workspace.partial"

export interface EntryError {
    code: EntryErrorCode
    message: string
    destination?: string
}

export type EntryResult =
    | { ok: true; workspace: Workspace }
    | { ok: false; error: EntryError }

export interface EntryProgress {
    message: string
}

export interface EntryDefaults {
    parent: string
    source?: string
}

export type Appearance = "light" | "dark"

/** Zero disables automatic snoozing. */
export const autoSnoozePeriods = [0, 1, 3, 7, 14, 30, 60, 90] as const
export const AutoSnoozeDaysSchema = z.literal(autoSnoozePeriods)
export const defaultAutoSnoozeDays = 7

export interface SettingsState {
    autoSnoozeDays?: number
    ai?: AISettings
    tours?: TourSettings
    github?: GitHubSettings
    path: string
    override?: string
    git?: GitInstallationInfo
    authorIdentities: AuthorIdentitySettings
    error?: EntryError
}

/** What the user chose about GitHub, apart from the sign-in itself, which main keeps to itself. */
export interface GitHubSettings {
    /** Never offer to sign in when a repository's remote is on GitHub. */
    signInPromptDismissed?: boolean
}

export interface AuthorIdentitySettings {
    primary?: string
    secondary: string[]
}

export interface RepositoryGraphSettings {
    selectedRemote?: string
    remotePatterns: string[]
}
