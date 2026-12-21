import type { DiffLayout, ObjectFormat, RepositoryIcon, RepositoryScript, Workspace, WorkspaceColumn } from "@laneway/shared"
import { ComparisonRefSchema, copyPathScriptId, openFolderScriptId, RepositoryIconSchema, RepositoryLabelSchema, RepositoryScriptSchema } from "@laneway/shared"
import { copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, resolve } from "node:path"

export interface StoredRepository {
    id: string
    path: string
    name: string
    objectFormat?: ObjectFormat
    /** The user's display name for the repository; the folder name shows when absent. */
    label?: string
    icon?: RepositoryIcon
    scripts?: RepositoryScript[]
    /** The script the repository's worktree columns repeat; see `RepositoryScripts`. */
    lastScriptId?: string
    /** The File Script the repository's file buttons repeat. */
    lastFileScriptId?: string
    anchors: string[]
    open: boolean
    columns: WorkspaceColumn[]
    focusedColumnId?: string
    layoutInitialized: boolean
    /**
     * The version of its Working Changes when it was last left. Only the main process sets it, so a presentation the
     * renderer saves from an older snapshot can't take it back.
     */
    seenChangesVersion?: string
}

export interface StoredWorkspace {
    version: 1
    repositories: StoredRepository[]
    /** The Repository Scripts saved for every repository. */
    scripts?: RepositoryScript[]
    activeRepositoryId?: string
    lastRepositoryParentPath?: string
    /** The folder the last tour was opened from, where choosing the next one starts. */
    lastTourFolder?: string
}

export class WorkspaceStateError extends Error {
    constructor(
        readonly code: "workspace.corrupt" | "workspace.unsupported-version" | "workspace.write-failed",
        message: string,
        readonly path: string,
    ) {
        super(message)
    }
}

export function defaultWorkspacePath(
    platform = process.platform,
    environment: NodeJS.ProcessEnv = process.env,
) {
    if (platform == "win32")
        return resolve(environment.APPDATA ?? resolve(homedir(), "AppData", "Roaming"), "Laneway", "workspace.json")
    else if (platform == "darwin")
        return resolve(homedir(), "Library", "Application Support", "Laneway", "workspace.json")
    else
        return resolve(environment.XDG_CONFIG_HOME ?? resolve(homedir(), ".config"), "laneway", "workspace.json")
}

export function parseWorkspacePresentation(value: unknown) {
    if (!value || typeof value != "object" || Array.isArray(value))
        throw new Error("Workspace State is invalid.")

    let record = value as Partial<Workspace>
    if (!Array.isArray(record.repositories))
        throw new Error("Workspace State is invalid.")

    let scripts = parseScripts(record.scripts, false)
    if (scripts === null)
        throw new Error("Workspace State is invalid.")

    let repositories = Array.from(record.repositories, repository => parsePresentation(repository, false, scripts ?? [])).filter(repository =>
        repository != undefined
    )
    let ids = new Set(repositories.map(repository => repository.id))
    if (
        repositories.length != record.repositories.length || ids.size != repositories.length
        || (record.activeRepositoryId !== undefined && !ids.has(record.activeRepositoryId))
    ) {
        throw new Error("Workspace State is invalid.")
    }

    return { repositories, activeRepositoryId: record.activeRepositoryId, ...(scripts?.length ? { scripts } : {}) }
}

export async function readWorkspace(path = defaultWorkspacePath()): Promise<{ workspace: StoredWorkspace; skipped: number }> {
    let content: string
    try {
        content = await readFile(path, "utf8")
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code == "ENOENT")
            return { workspace: emptyWorkspace(), skipped: 0 }
        throw new WorkspaceStateError("workspace.corrupt", `Laneway could not read Workspace State at ${path}.`, path)
    }

    let value: unknown
    try {
        value = JSON.parse(content)
    } catch {
        throw new WorkspaceStateError("workspace.corrupt", `Workspace State at ${path} is not valid JSON.`, path)
    }

    if (!value || typeof value != "object" || Array.isArray(value))
        throw new WorkspaceStateError("workspace.corrupt", `Workspace State at ${path} must be an object.`, path)

    let record = value as Record<string, unknown>
    if (record.version != 1) {
        let code: WorkspaceStateError["code"] = typeof record.version == "number" && record.version > 1 ? "workspace.unsupported-version" : "workspace.corrupt"
        throw new WorkspaceStateError(code, `Workspace State at ${path} has an unsupported version.`, path)
    }
    if (!Array.isArray(record.repositories))
        throw new WorkspaceStateError("workspace.corrupt", `Workspace State at ${path} has no repository list.`, path)

    // Restoring drops what doesn't parse, so it never refuses the list.
    let scripts = parseScripts(record.scripts, true) ?? undefined
    let seen = new Set<string>()
    let repositories: StoredRepository[] = []
    for (let value of record.repositories) {
        let repository = parseRepository(value, scripts ?? [])
        if (repository && !seen.has(repository.id)) {
            seen.add(repository.id)
            repositories.push(repository)
        }
    }

    let activeRepositoryId = nonEmptyString(record.activeRepositoryId) ? record.activeRepositoryId : undefined
    let lastRepositoryParentPath = nonEmptyString(record.lastRepositoryParentPath) ? record.lastRepositoryParentPath : undefined
    let lastTourFolder = nonEmptyString(record.lastTourFolder) ? record.lastTourFolder : undefined

    return {
        workspace: {
            version: 1,
            repositories,
            ...(scripts?.length ? { scripts } : {}),
            ...(activeRepositoryId ? { activeRepositoryId } : {}),
            ...(lastRepositoryParentPath ? { lastRepositoryParentPath } : {}),
            ...(lastTourFolder ? { lastTourFolder } : {}),
        },
        skipped: record.repositories.length - repositories.length,
    }
}

export async function resetWorkspace(path = defaultWorkspacePath()) {
    await copyFile(path, `${path}.bak`).catch(() => undefined)
    let workspace = emptyWorkspace()
    await writeWorkspace(workspace, path)
    return workspace
}

export async function writeWorkspace(workspace: StoredWorkspace, path = defaultWorkspacePath()) {
    let temporaryPath = `${path}.${crypto.randomUUID()}.tmp`
    try {
        await mkdir(dirname(path), { recursive: true })
        await writeFile(temporaryPath, `${JSON.stringify(workspace, null, 4)}\n`, { encoding: "utf8", flag: "wx" })
        await rename(temporaryPath, path)
    } catch {
        await rm(temporaryPath, { force: true }).catch(() => undefined)
        throw new WorkspaceStateError("workspace.write-failed", `Laneway could not save Workspace State at ${path}.`, path)
    }
}

function emptyWorkspace(): StoredWorkspace {
    return { version: 1, repositories: [] }
}

function parseRepository(value: unknown, global: RepositoryScript[]): StoredRepository | undefined {
    if (!value || typeof value != "object" || Array.isArray(value))
        return undefined

    let record = value as Record<string, unknown>
    if (
        !nonEmptyString(record.path) || !nonEmptyString(record.name)
        || typeof record.open != "boolean" || !Array.isArray(record.anchors) || !record.anchors.every(nonEmptyString)
    ) {
        return undefined
    }

    let presentation = parsePresentation(record, true, global)
    if (!presentation)
        return undefined

    let objectFormat = record.objectFormat == "sha1" || record.objectFormat == "sha256" ? record.objectFormat as ObjectFormat : undefined
    return {
        ...presentation,
        path: record.path,
        name: record.name,
        ...(objectFormat ? { objectFormat } : {}),
        anchors: [...new Set(record.anchors as string[])],
        open: record.open,
        ...(nonEmptyString(record.seenChangesVersion) ? { seenChangesVersion: record.seenChangesVersion } : {}),
    }
}

/** A repository's presentation; `global` holds the scripts saved for every repository. */
function parsePresentation(value: unknown, restoring: boolean, global: RepositoryScript[]) {
    if (!value || typeof value != "object" || Array.isArray(value))
        return undefined

    let record = value as Partial<StoredRepository>
    if (!nonEmptyString(record.id) || !Array.isArray(record.columns))
        return undefined

    let columns = Array.from(record.columns, column => parseColumn(column, restoring)).filter(column => column != undefined)
    if (columns.length != record.columns.length)
        return undefined

    let ids = new Set(columns.map(column => column.id))
    if (
        !restoring && (ids.size != columns.length || typeof record.layoutInitialized != "boolean"
            || (record.focusedColumnId !== undefined && !ids.has(record.focusedColumnId)))
    ) {
        return undefined
    }

    // A saved identity that no longer parses is dropped on restore; a renderer sending one is rejected outright.
    let label = record.label === undefined ? undefined : RepositoryLabelSchema.safeParse(record.label)
    let icon = record.icon === undefined ? undefined : RepositoryIconSchema.safeParse(record.icon)
    if (!restoring && ((label && !label.success) || (icon && !icon.success)))
        return undefined
    let scripts = parseScripts(record.scripts, restoring, new Set(global.map(script => script.id)))
    if (scripts === null)
        return undefined
    // The script repeated may have been removed since; the button then opens the folder, or copies the file's path.
    let repeated = (id: unknown, builtIn: string, target?: "file") =>
        typeof id == "string" && (id == builtIn || [...global, ...scripts ?? []].some(script => script.id == id && script.target == target)) ? id : undefined
    let lastScriptId = repeated(record.lastScriptId, openFolderScriptId)
    let lastFileScriptId = repeated(record.lastFileScriptId, copyPathScriptId, "file")

    return {
        id: record.id,
        columns,
        ...(nonEmptyString(record.focusedColumnId) ? { focusedColumnId: record.focusedColumnId } : {}),
        layoutInitialized: record.layoutInitialized === true,
        ...(label?.success ? { label: label.data } : {}),
        ...(icon?.success ? { icon: icon.data } : {}),
        ...(scripts?.length ? { scripts } : {}),
        ...(lastScriptId ? { lastScriptId } : {}),
        ...(lastFileScriptId ? { lastFileScriptId } : {}),
    }
}

/**
 * A list of scripts, without those that no longer parse on restore; `null` rejects a renderer's invalid list. A
 * repository's script whose id one saved for every repository has, in `taken`, counts as invalid, so an id names one script.
 */
function parseScripts(value: unknown, restoring: boolean, taken?: ReadonlySet<string>): RepositoryScript[] | undefined | null {
    if (value === undefined)
        return undefined
    if (!Array.isArray(value))
        return restoring ? undefined : null
    let scripts = value.map(script => RepositoryScriptSchema.safeParse(script)).filter(script => script.success).map(script => script.data)
    let unique = scripts.filter((script, index) => !taken?.has(script.id) && scripts.findIndex(other => other.id == script.id) == index)
    return !restoring && unique.length != value.length ? null : unique
}

function parseColumn(value: unknown, restoring = false): WorkspaceColumn | undefined {
    if (!value || typeof value != "object" || Array.isArray(value))
        return undefined

    let record = value as Record<string, unknown>
    if (!nonEmptyString(record.id) || typeof record.width != "number" || !Number.isFinite(record.width) || record.width < 310)
        return undefined

    let diffLayout = record.diffLayout == "split" || record.diffLayout == "unified" ? record.diffLayout as DiffLayout : undefined
    let worktreePath = nonEmptyString(record.worktreePath) ? record.worktreePath : undefined
    let worktreeId = nonEmptyString(record.worktreeId) ? record.worktreeId : undefined
    if (
        !restoring && ((record.collapsed !== undefined && typeof record.collapsed != "boolean")
            || (record.diffLayout !== undefined && diffLayout === undefined)
            || (record.worktreePath !== undefined && worktreePath === undefined))
    ) {
        return undefined
    }

    let presentation = {
        id: record.id,
        width: record.width,
        ...(record.collapsed === true ? { collapsed: true } : {}),
        ...(diffLayout ? { diffLayout } : {}),
    }
    if (record.kind == "comparison") {
        let from = savedComparisonRef(record.from), to = savedComparisonRef(record.to)
        return from && to
            ? {
                kind: "comparison",
                ...presentation,
                from,
                to,
                ...(record.includeFromWorking === true ? { includeFromWorking: true } : {}),
                ...(record.includeWorking === true ? { includeWorking: true } : {}),
            }
            : undefined
    } else if (record.kind == "stash") {
        return nonEmptyString(record.objectId) && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(record.objectId)
            ? { kind: "stash", ...presentation, objectId: record.objectId }
            : undefined
    } else if (record.kind == "pull-request") {
        return typeof record.number == "number" && Number.isSafeInteger(record.number) && record.number > 0 && typeof record.title == "string"
            ? { kind: "pull-request", ...presentation, number: record.number, title: record.title }
            : undefined
    } else if (!nonEmptyString(record.lastSeenObjectId))
        return undefined
    else if (record.kind == "branch" && nonEmptyString(record.ref)) {
        return {
            kind: "branch",
            ...presentation,
            ref: record.ref,
            lastSeenObjectId: record.lastSeenObjectId,
            ...(worktreePath ? { worktreePath } : {}),
            ...(worktreeId ? { worktreeId } : {}),
        }
    } else if (record.kind == "virtual" && nonEmptyString(record.worktreePath)) {
        return {
            kind: "virtual",
            ...presentation,
            worktreePath: record.worktreePath,
            ...(worktreeId ? { worktreeId } : {}),
            lastSeenObjectId: record.lastSeenObjectId,
        }
    } else {
        return undefined
    }
}

function savedComparisonRef(value: unknown) {
    // An invalid display label can be discarded while retaining the pinned commit.
    if (value && typeof value == "object" && "tag" in value && !nonEmptyString(value.tag))
        value = { ...value, tag: undefined }
    return ComparisonRefSchema.safeParse(value).data
}

function nonEmptyString(value: unknown): value is string {
    return typeof value == "string" && value.trim() != ""
}
