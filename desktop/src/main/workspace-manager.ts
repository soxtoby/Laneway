import { pathExists } from "@laneway/git"
import { parseWorkspacePresentation, readWorkspace, resetWorkspace, type StoredRepository, type StoredWorkspace, WorkspaceStateError, writeWorkspace } from "@laneway/settings"
import type { EntryError, OpenRepository, RepositoryInfo, Workspace } from "@laneway/shared"
import { homedir } from "node:os"
import { basename, dirname, join } from "node:path"
import { entryError, type OpenRepositories } from "./repositories"
import { inferFavicon } from "./repository-icons"

export class WorkspaceManager {
    private stored: StoredWorkspace = { version: 1, repositories: [] }
    private available = new Map<string, RepositoryInfo>()
    private favicons = new Map<string, string>()
    private persistenceError: EntryError | undefined
    private writesBlocked = false
    private writes: Promise<void> = Promise.resolve()

    constructor(
        private readonly openRepositories: OpenRepositories,
        private readonly path: string,
    ) {}

    async load() {
        let saved: Awaited<ReturnType<typeof readWorkspace>> | undefined
        try {
            saved = await readWorkspace(this.path)
        } catch (error) {
            this.persistenceError = workspaceError(error)
            this.writesBlocked = true
        }

        if (saved) {
            this.stored = saved.workspace
            if (saved.skipped > 0)
                this.persistenceError = { code: "workspace.partial", message: `${saved.skipped} invalid saved repositories were skipped.` }

            await this.restoreOpenRepositories()
        }

        return this.snapshot()
    }

    snapshot(): Workspace {
        let repositories: OpenRepository[] = this.stored.repositories.filter(repository => repository.open).map(repository => {
            let info = this.available.get(repository.id)
            let favicon = this.favicons.get(repository.id)
            let common = {
                id: repository.id,
                path: repository.path,
                columns: repository.columns.map(column => ({ ...column })),
                focusedColumnId: repository.focusedColumnId,
                layoutInitialized: repository.layoutInitialized,
                ...(repository.label ? { label: repository.label } : {}),
                ...(repository.icon ? { icon: structuredClone(repository.icon) } : {}),
                ...(repository.scripts ? { scripts: structuredClone(repository.scripts) } : {}),
                ...(repository.lastScriptId ? { lastScriptId: repository.lastScriptId } : {}),
                ...(repository.lastFileScriptId ? { lastFileScriptId: repository.lastFileScriptId } : {}),
                ...(repository.seenChangesVersion ? { seenChangesVersion: repository.seenChangesVersion } : {}),
            }
            return info
                ? { ...common, status: "available" as const, info, ...(favicon ? { favicon } : {}) }
                : {
                    ...common,
                    status: "missing" as const,
                    name: repository.name,
                    error: { code: "git.invalid-root" as const, message: `Repository unavailable at ${repository.path}.` },
                }
        })

        let activeRepositoryId = this.stored.activeRepositoryId && repositories.some(repository => repository.id == this.stored.activeRepositoryId)
            ? this.stored.activeRepositoryId
            : repositories[0]?.id

        return {
            repositories,
            ...(activeRepositoryId ? { activeRepositoryId } : {}),
            ...(this.stored.scripts?.length ? { scripts: structuredClone(this.stored.scripts) } : {}),
            ...(this.persistenceError ? { persistenceError: this.persistenceError } : {}),
        }
    }

    /**
     * A saved Repository Script a repository has, one saved for every repository or its own, as the main process runs
     * only what Workspace State holds.
     */
    script(repositoryId: string, scriptId: string) {
        let repository = this.stored.repositories.find(repository => repository.id == repositoryId)
        return repository && [...this.stored.scripts ?? [], ...repository.scripts ?? []].find(script => script.id == scriptId)
    }

    repositoryOpenDefaultPath() {
        return this.stored.lastRepositoryParentPath
    }

    /**
     * Where choosing a tour starts: the folder the last one was opened from, or the nearest of its parents still there,
     * or else the folder the authoring skill writes tours in, if it has.
     */
    async tourOpenDefaultPath(written = join(homedir(), "laneway-tours")) {
        let folder = this.stored.lastTourFolder
        while (folder && !await pathExists(folder)) {
            let parent = dirname(folder)
            folder = parent == folder ? undefined : parent
        }
        return folder ?? (await pathExists(written) ? written : undefined)
    }

    async rememberTourFolder(folder: string) {
        if (this.stored.lastTourFolder == folder)
            return
        this.stored.lastTourFolder = folder
        await this.save()
    }

    async refreshAvailability() {
        for (let [id, info] of this.available) {
            if (!await pathExists(info.mainWorktree)) {
                this.available.delete(id)
                this.favicons.delete(id)
                this.openRepositories.close(id)
            }
        }

        return this.snapshot()
    }

    async open(path: string) {
        let retained = this.stored.repositories.find(repository => !repository.open && samePath(repository.path, path))
        let info = await this.openRepositories.open(path, retained?.id)

        let record = this.stored.repositories.find(repository => repository.id == info.id)
        if (!record) {
            record = storedRepository(info)
            this.stored.repositories.push(record)
        }

        record.open = true
        record.path = info.mainWorktree
        record.name = basename(info.mainWorktree)
        record.objectFormat = info.objectFormat
        this.stored.lastRepositoryParentPath = dirname(info.mainWorktree)
        this.available.set(record.id, info)
        await this.inferFavicon(record.id, info)
        this.stored.activeRepositoryId = record.id

        await this.save()
        return this.snapshot()
    }

    async add(info: RepositoryInfo) {
        let record = this.stored.repositories.find(repository => repository.id == info.id) ?? storedRepository(info)
        if (!this.stored.repositories.includes(record))
            this.stored.repositories.push(record)

        record.open = true
        this.stored.lastRepositoryParentPath = dirname(info.mainWorktree)
        this.available.set(info.id, info)
        await this.inferFavicon(info.id, info)
        this.stored.activeRepositoryId = info.id

        await this.save()
        return this.snapshot()
    }

    async locate(id: string, path: string, useAnyway = false) {
        let record = this.requireStored(id)
        let info = await this.openRepositories.open(path, id)

        let anchors = new Set(record.anchors)
        let matchingAnchor = anchors.size == 0
            || (await Promise.all([...anchors].map(anchor => this.openRepositories.containsObject(id, anchor)))).some(Boolean)
        let plausible = (!record.objectFormat || record.objectFormat == info.objectFormat) && matchingAnchor
        if (!plausible && !useAnyway) {
            this.openRepositories.close(id)
            throw new Error("The selected repository does not match saved Workspace State.")
        }

        record.path = info.mainWorktree
        record.name = basename(info.mainWorktree)
        record.objectFormat = info.objectFormat
        this.stored.lastRepositoryParentPath = dirname(info.mainWorktree)
        this.available.set(id, info)
        await this.inferFavicon(id, info)

        await this.save()
        return this.snapshot()
    }

    async select(id: string) {
        this.requireStored(id)
        this.stored.activeRepositoryId = id
        await this.save()
        return this.snapshot()
    }

    async close(id: string) {
        let open = this.stored.repositories.filter(repository => repository.open)
        let index = open.findIndex(repository => repository.id == id)
        let record = this.requireStored(id)
        record.open = false
        this.available.delete(id)
        this.favicons.delete(id)
        this.openRepositories.close(id)
        if (this.stored.activeRepositoryId == id)
            this.stored.activeRepositoryId = open[index + 1]?.id ?? open[index - 1]?.id

        await this.save()
        return this.snapshot()
    }

    async update(value: unknown) {
        let workspace = parseWorkspacePresentation(value)
        let previous = JSON.stringify(this.stored)
        let openIds = new Set(workspace.repositories.map(repository => repository.id))

        let ordered: StoredRepository[] = workspace.repositories.map(repository => ({
            ...this.requireStored(repository.id),
            ...repository,
            focusedColumnId: repository.focusedColumnId,
            // The identity and scripts are part of each snapshot, so leaving them out clears them.
            label: repository.label,
            icon: repository.icon,
            scripts: repository.scripts,
            lastScriptId: repository.lastScriptId,
            lastFileScriptId: repository.lastFileScriptId,
            open: true,
            anchors: [...new Set(repository.columns.flatMap(column => column.kind == "branch" || column.kind == "virtual" ? [column.lastSeenObjectId] : []))],
        }))
        for (let stored of this.stored.repositories.filter(repository => !openIds.has(repository.id)))
            ordered.push({ ...stored, open: false })

        this.stored.repositories = ordered
        // As a repository's are, the scripts for every repository are part of each snapshot.
        this.stored.scripts = workspace.scripts
        this.stored.activeRepositoryId = workspace.activeRepositoryId
        if (JSON.stringify(this.stored) != previous)
            await this.save()

        return this.snapshot()
    }

    /** Keeps the version of a repository's Working Changes when it was left, so a restart still shows them as seen. */
    async markChangesSeen(id: string, version: string) {
        let record = this.requireStored(id)
        if (record.seenChangesVersion == version)
            return
        record.seenChangesVersion = version
        await this.save()
    }

    async reset() {
        await resetWorkspace(this.path)
        for (let repository of this.available.keys())
            this.openRepositories.close(repository)

        this.available.clear()
        this.favicons.clear()
        this.stored = { version: 1, repositories: [] }
        this.persistenceError = undefined
        this.writesBlocked = false

        return this.snapshot()
    }

    flush() {
        return this.writes
    }

    private async restoreOpenRepositories() {
        for (let repository of this.stored.repositories.filter(repository => repository.open)) {
            try {
                let info = await this.openRepositories.open(repository.path, repository.id)
                if (repository.objectFormat && repository.objectFormat != info.objectFormat)
                    throw new Error("The repository object format no longer matches saved Workspace State.")

                this.available.set(repository.id, info)
                await this.inferFavicon(repository.id, info)
            } catch {
                // The persisted record remains visible as missing.
                this.openRepositories.close(repository.id)
            }
        }
    }

    // A favicon is a convenience, so failing to look for one never makes a repository unavailable.
    private async inferFavicon(id: string, info: RepositoryInfo) {
        let favicon = await inferFavicon(info.mainWorktree).catch(() => undefined)
        if (favicon)
            this.favicons.set(id, favicon)
        else
            this.favicons.delete(id)
    }

    private requireStored(id: string) {
        let record = this.stored.repositories.find(repository => repository.id == id)
        if (!record)
            throw new Error("The repository is not part of this Workspace.")
        return record
    }

    private async save() {
        if (this.writesBlocked)
            throw new WorkspaceStateError("workspace.write-failed", "Reset Workspace State before saving changes.", this.path)

        let write = () => writeWorkspace(this.stored, this.path)
        this.writes = this.writes.then(write, write)
        try {
            await this.writes
            if (this.persistenceError?.code == "workspace.write-failed" || this.persistenceError?.code == "workspace.partial")
                this.persistenceError = undefined
        } catch (error) {
            this.persistenceError = workspaceError(error)
        }
    }
}

function storedRepository(info: RepositoryInfo): StoredRepository {
    return {
        id: info.id,
        path: info.mainWorktree,
        name: basename(info.mainWorktree),
        objectFormat: info.objectFormat,
        anchors: [],
        open: true,
        columns: [],
        layoutInitialized: false,
    }
}

function workspaceError(error: unknown): EntryError {
    if (error instanceof WorkspaceStateError)
        return { code: error.code, message: error.message }
    return entryError(error)
}

function samePath(left: string, right: string) {
    return process.platform == "win32" ? left.toLocaleLowerCase() == right.toLocaleLowerCase() : left == right
}
