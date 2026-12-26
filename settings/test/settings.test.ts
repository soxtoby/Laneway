import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { resolve } from "node:path"
import { defaultSettingsPath, defaultWorkspacePath, readSettings, readWorkspace, resetWorkspace, SettingsError, WorkspaceStateError, writeSettings, writeWorkspace } from "../src/index"

let temporaryDirectories: string[] = []

afterEach(async () => {
    await Promise.all(temporaryDirectories.splice(0).map(path => rm(path, { recursive: true, force: true })))
})

describe("Workspace State", () => {
    test("uses a separate application-data document", () => {
        expect(defaultWorkspacePath("win32", { APPDATA: "D:\\Profile\\Roaming" })).toBe("D:\\Profile\\Roaming\\Laneway\\workspace.json")
    })

    test("round-trips presentation state and ignores unknown fields", async () => {
        let path = (await temporarySettingsPath()).replace("settings.json", "workspace.json")
        await writeWorkspace({
            version: 1,
            repositories: [{
                id: "repository-1",
                path: "D:\\Source\\project",
                name: "project",
                objectFormat: "sha1",
                anchors: ["1".repeat(40)],
                open: true,
                layoutInitialized: true,
                focusedColumnId: "branch:main",
                columns: [
                    {
                        kind: "branch",
                        id: "branch:main",
                        ref: "refs/heads/main",
                        lastSeenObjectId: "1".repeat(40),
                        width: 420,
                        collapsed: true,
                        diffLayout: "split",
                    },
                    { kind: "stash", id: `stash:${"2".repeat(40)}`, objectId: "2".repeat(40), width: 380 },
                    {
                        kind: "pull-request",
                        id: "pull-request:7",
                        number: 7,
                        title: "Add gears",
                        width: 400,
                    },
                ],
            }],
            activeRepositoryId: "repository-1",
        }, path)

        let value = JSON.parse(await readFile(path, "utf8"))
        value.unknown = true
        await writeFile(path, JSON.stringify(value))

        expect((await readWorkspace(path)).workspace.repositories[0]).toMatchObject({
            id: "repository-1",
            layoutInitialized: true,
            columns: [{ width: 420, diffLayout: "split" }, { kind: "stash", objectId: "2".repeat(40), width: 380 }, {
                kind: "pull-request",
                number: 7,
                title: "Add gears",
                width: 400,
            }],
        })
    })

    test("round-trips the repository label and icon, dropping an icon that no longer parses", async () => {
        let path = (await temporarySettingsPath()).replace("settings.json", "workspace.json")
        let repository = {
            id: "repository-1",
            path: "D:\\Source\\project",
            name: "project",
            anchors: [],
            open: true,
            layoutInitialized: false,
            columns: [],
        }
        await writeWorkspace({
            version: 1,
            repositories: [{ ...repository, label: "Project", icon: { kind: "monogram", text: "PJ", color: "violet" } }, {
                ...repository,
                id: "repository-2",
                icon: { kind: "icon", name: "Not Kebab", color: "violet" },
            }],
        }, path)

        let { workspace } = await readWorkspace(path)
        expect(workspace.repositories[0]).toMatchObject({ label: "Project", icon: { kind: "monogram", text: "PJ", color: "violet" } })
        expect(workspace.repositories[1].icon).toBeUndefined()
        expect("label" in workspace.repositories[1]).toBe(false)
    })

    test("round-trips repository scripts, dropping a script that no longer parses and a last script that names none", async () => {
        let path = (await temporarySettingsPath()).replace("settings.json", "workspace.json")
        let repository = { id: "repository-1", path: "D:\\Source\\project", name: "project", anchors: [], open: true, layoutInitialized: false, columns: [] }
        let build = { id: "build", name: "Build", command: "bun run build", icon: { kind: "emoji" as const, emoji: "🛠️" } }
        let serve = { id: "serve", name: "Serve", command: "bun dev", terminal: true }
        await writeWorkspace({
            version: 1,
            repositories: [{ ...repository, scripts: [build, { id: "broken", name: "", command: "x" }, serve], lastScriptId: "serve" }, {
                ...repository,
                id: "repository-2",
                scripts: [build],
                lastScriptId: "removed",
            }],
        }, path)

        let { workspace } = await readWorkspace(path)

        expect(workspace.repositories[0]).toMatchObject({ scripts: [build, serve], lastScriptId: "serve" })
        expect(workspace.repositories[1].scripts).toEqual([build])
        expect("lastScriptId" in workspace.repositories[1]).toBe(false)
    })

    test("round-trips the scripts saved for every repository, which a repository's last script may name", async () => {
        let path = (await temporarySettingsPath()).replace("settings.json", "workspace.json")
        let repository = { id: "repository-1", path: "D:\\Source\\project", name: "project", anchors: [], open: true, layoutInitialized: false, columns: [] }
        let editor = { id: "editor", name: "Editor", command: "code .", icon: { kind: "emoji" as const, emoji: "📝" } }
        let build = { id: "build", name: "Build", command: "bun run build" }
        await writeWorkspace({
            version: 1,
            scripts: [editor, { id: "broken", name: "", command: "x" }],
            repositories: [{ ...repository, scripts: [build, { ...build, id: "editor" }], lastScriptId: "editor" }, {
                ...repository,
                id: "repository-2",
                lastScriptId: "broken",
            }],
        }, path)

        let { workspace } = await readWorkspace(path)

        expect(workspace.scripts).toEqual([editor])
        // An id names one script, and the one saved for every repository keeps it.
        expect(workspace.repositories[0]).toMatchObject({ scripts: [build], lastScriptId: "editor" })
        expect("lastScriptId" in workspace.repositories[1]).toBe(false)
    })

    test("round-trips File Scripts, which only a repository's last File Script may name", async () => {
        let path = (await temporarySettingsPath()).replace("settings.json", "workspace.json")
        let repository = { id: "repository-1", path: "D:\\Source\\project", name: "project", anchors: [], open: true, layoutInitialized: false, columns: [] }
        let code = { id: "code", name: "Code", command: "code --goto {file}[:{line}]", target: "file" as const }
        let lint = { id: "lint", name: "Lint", command: "eslint {file}", target: "file" as const }
        let build = { id: "build", name: "Build", command: "bun run build" }
        await writeWorkspace({
            version: 1,
            scripts: [code],
            repositories: [{ ...repository, scripts: [build, lint], lastScriptId: "build", lastFileScriptId: "lint" }, {
                ...repository,
                id: "repository-2",
                lastScriptId: "code",
                lastFileScriptId: "copy-path",
            }, { ...repository, id: "repository-3", scripts: [build], lastScriptId: "open-folder", lastFileScriptId: "build" }],
        }, path)

        let { workspace } = await readWorkspace(path)

        expect(workspace.scripts).toEqual([code])
        expect(workspace.repositories[0]).toMatchObject({ scripts: [build, lint], lastScriptId: "build", lastFileScriptId: "lint" })
        expect(workspace.repositories[1]).toMatchObject({ lastFileScriptId: "copy-path" })
        expect("lastScriptId" in workspace.repositories[1]).toBe(false)
        expect(workspace.repositories[2]).toMatchObject({ lastScriptId: "open-folder" })
        expect("lastFileScriptId" in workspace.repositories[2]).toBe(false)
    })

    test("skips malformed repository records", async () => {
        let path = (await temporarySettingsPath()).replace("settings.json", "workspace.json")
        await mkdir(resolve(path, ".."), { recursive: true })
        await writeFile(path, JSON.stringify({ version: 1, repositories: [{ id: "bad" }] }))

        let result = await readWorkspace(path)

        expect(result.workspace.repositories).toEqual([])
        expect(result.skipped).toBe(1)
    })

    test("preserves corrupt state as a best-effort backup on reset", async () => {
        let path = (await temporarySettingsPath()).replace("settings.json", "workspace.json")
        await mkdir(resolve(path, ".."), { recursive: true })
        await writeFile(path, "broken")

        await resetWorkspace(path)

        expect(await readFile(`${path}.bak`, "utf8")).toBe("broken")
        expect((await readWorkspace(path)).workspace).toEqual({ version: 1, repositories: [] })
    })

    test("rejects unknown future versions", async () => {
        let path = (await temporarySettingsPath()).replace("settings.json", "workspace.json")
        await mkdir(resolve(path, ".."), { recursive: true })
        await writeFile(path, JSON.stringify({ version: 2, repositories: [] }))

        await expect(readWorkspace(path)).rejects.toBeInstanceOf(WorkspaceStateError)
        await expect(readWorkspace(path)).rejects.toMatchObject({ code: "workspace.unsupported-version" })
    })
})

describe("Laneway settings", () => {
    test("uses the platform configuration directory", () => {
        expect(defaultSettingsPath("win32", { APPDATA: "D:\\Profile\\Roaming" })).toBe("D:\\Profile\\Roaming\\Laneway\\settings.json")
    })

    test("returns defaults when no file exists", async () => {
        expect(await readSettings(await temporarySettingsPath())).toEqual({ version: 1 })
    })

    test("round-trips the global Git override", async () => {
        let path = await temporarySettingsPath()
        await writeSettings({ version: 1, gitPath: "D:\\Git\\cmd\\git.exe" }, path)
        await writeSettings({ version: 1, gitPath: "D:\\PortableGit\\git.exe" }, path)

        expect(await readSettings(path)).toEqual({ version: 1, gitPath: "D:\\PortableGit\\git.exe" })
        expect(await readFile(path, "utf8")).toEndWith("\n")
    })

    test("round-trips author identities and repository graph settings", async () => {
        let path = await temporarySettingsPath()
        await writeSettings({
            version: 1,
            authorIdentities: { primary: "developer@example.test", secondary: ["old@example.test"] },
            repositories: {
                "D:\\Source\\project\\.git": {
                    selectedRemote: "upstream",
                    remotePatterns: ["upstream/release/*"],
                },
            },
        }, path)

        expect(await readSettings(path)).toEqual({
            version: 1,
            authorIdentities: { primary: "developer@example.test", secondary: ["old@example.test"] },
            repositories: {
                "D:\\Source\\project\\.git": {
                    selectedRemote: "upstream",
                    remotePatterns: ["upstream/release/*"],
                },
            },
        })
    })

    test("round-trips the appearance preference and rejects unknown values", async () => {
        let path = await temporarySettingsPath()
        await writeSettings({ version: 1, appearance: "dark" }, path)

        expect(await readSettings(path)).toEqual({ version: 1, appearance: "dark" })

        await writeFile(path, JSON.stringify({ version: 1, appearance: "sepia" }))

        await expect(readSettings(path)).rejects.toMatchObject({ code: "settings.corrupt", path })
    })

    test("round-trips the file list view and rejects unknown layouts or groupings", async () => {
        let path = await temporarySettingsPath()
        await writeSettings({ version: 1, fileListView: { layout: "tree", grouping: "kind" } }, path)

        expect(await readSettings(path)).toEqual({ version: 1, fileListView: { layout: "tree", grouping: "kind" } })

        await writeFile(path, JSON.stringify({ version: 1, fileListView: { layout: "nested", grouping: "kind" } }))

        await expect(readSettings(path)).rejects.toMatchObject({ code: "settings.corrupt", path })
    })

    test("round-trips the automatic snooze period, including Never, and rejects unknown periods", async () => {
        let path = await temporarySettingsPath()
        for (let autoSnoozeDays of [0, 14]) {
            await writeSettings({ version: 1, autoSnoozeDays }, path)
            expect((await readSettings(path)).autoSnoozeDays).toBe(autoSnoozeDays)
        }
        await writeFile(path, JSON.stringify({ version: 1, autoSnoozeDays: -1 }))
        await expect(readSettings(path)).rejects.toMatchObject({ code: "settings.corrupt", path })
    })

    test("round-trips hidden commit ages and rejects anything but true or false", async () => {
        let path = await temporarySettingsPath()
        await writeSettings({ version: 1, showCommitAges: false }, path)

        expect(await readSettings(path)).toEqual({ version: 1, showCommitAges: false })

        await writeFile(path, JSON.stringify({ version: 1, showCommitAges: "no" }))

        await expect(readSettings(path)).rejects.toMatchObject({ code: "settings.corrupt", path })
    })

    test("round-trips the Branch Graph's width and rejects anything but a positive number", async () => {
        let path = await temporarySettingsPath()
        await writeSettings({ version: 1, graphWidth: 460 }, path)

        expect(await readSettings(path)).toEqual({ version: 1, graphWidth: 460 })

        await writeFile(path, JSON.stringify({ version: 1, graphWidth: 0 }))

        await expect(readSettings(path)).rejects.toMatchObject({ code: "settings.corrupt", path })
    })

    test("round-trips the Pull Requests Panel's width and rejects anything but a positive number", async () => {
        let path = await temporarySettingsPath()
        await writeSettings({ version: 1, pullRequestsWidth: 420 }, path)

        expect(await readSettings(path)).toEqual({ version: 1, pullRequestsWidth: 420 })

        await writeFile(path, JSON.stringify({ version: 1, pullRequestsWidth: -1 }))

        await expect(readSettings(path)).rejects.toMatchObject({ code: "settings.corrupt", path })
    })

    test("round-trips a turned-down offer to sign in to GitHub and rejects anything but true or false", async () => {
        let path = await temporarySettingsPath()
        await writeSettings({ version: 1, github: { signInPromptDismissed: true } }, path)

        expect(await readSettings(path)).toEqual({ version: 1, github: { signInPromptDismissed: true } })

        await writeFile(path, JSON.stringify({ version: 1, github: { signInPromptDismissed: "yes" } }))

        await expect(readSettings(path)).rejects.toMatchObject({ code: "settings.corrupt", path })
    })

    test("reports corrupt settings without falling back", async () => {
        let path = await temporarySettingsPath()
        await mkdir(resolve(path, ".."), { recursive: true })
        await writeFile(path, "not-json")

        await expect(readSettings(path)).rejects.toBeInstanceOf(SettingsError)
        await expect(readSettings(path)).rejects.toMatchObject({ code: "settings.corrupt", path })
    })
})

async function temporarySettingsPath() {
    let directory = await mkdtemp(resolve(tmpdir(), "laneway-settings-"))
    temporaryDirectories.push(directory)
    return resolve(directory, "nested", "settings.json")
}
