import type { AIOptions, SettingsState } from "@laneway/shared"
import { describe, expect, test } from "bun:test"
import { createSettings } from "../src/renderer/app/settings"
import { createRepositoryEntry } from "../src/renderer/repositories/repository-entry"
import { appState, fakeLaneway } from "./renderer-fixtures"

describe("repository entry", () => {
    test("a name suggested for an earlier clone source is dropped", async () => {
        let suggestions = new Map<string, PromiseWithResolver<string>>()
        let entry = createRepositoryEntry({
            api: fakeLaneway({ suggestCloneDirectoryName: source => withResolver(suggestions, source) }),
            notify: () => undefined,
            workspaceOpened: () => undefined,
            openRepository: async () => undefined,
        })
        await entry.openClone()

        entry.setClone({ source: "https://host/team/old.git" })
        entry.setClone({ source: "https://host/team/new.git" })
        suggestions.get("https://host/team/new.git")!.resolve("new")
        suggestions.get("https://host/team/old.git")!.resolve("old")
        await settle()

        expect(entry.snapshot().clone.name).toBe("new")
    })

    test("a typed directory name stays when the source changes", async () => {
        let entry = createRepositoryEntry({
            api: fakeLaneway({ suggestCloneDirectoryName: async () => "suggested" }),
            notify: () => undefined,
            workspaceOpened: () => undefined,
            openRepository: async () => undefined,
        })
        await entry.openClone()

        entry.setClone({ name: "chosen" })
        entry.setClone({ source: "https://host/team/project.git" })
        await settle()

        expect(entry.snapshot().clone.name).toBe("chosen")
    })

    test("the initialize dialog stays open while Git runs", async () => {
        let finish: () => void = () => undefined
        let entry = createRepositoryEntry({
            api: fakeLaneway({
                initializeRepository: () =>
                    new Promise(resolve => finish = () => resolve({ ok: false, error: { code: "git.command-failed", message: "Failed" } })),
            }),
            notify: () => undefined,
            workspaceOpened: () => undefined,
            openRepository: async () => undefined,
        })
        await entry.openInitialize()

        let initializing = entry.submitInitialize()
        await entry.dismiss()
        expect(entry.snapshot()).toMatchObject({ dialog: "initialize", operation: "initializing" })

        finish()
        await initializing
        expect(entry.snapshot()).toMatchObject({ dialog: "initialize", operation: "idle", initialize: { error: { message: "Failed" } } })
    })
})

describe("Settings", () => {
    test("a delayed model list cannot replace the current provider's choices", async () => {
        let responses = new Map<string, PromiseWithResolver<AIOptions>>()
        let controller = createSettings({
            api: fakeLaneway({ readAIOptions: ({ provider }) => withResolver(responses, provider) }),
            notify: () => undefined,
        })
        controller.open()
        controller.editAI({ provider: "codex" })
        controller.editAI({ provider: "claude" })
        let choices = { models: [{ value: "sonnet", name: "Sonnet" }], efforts: [] }
        responses.get("claude")!.resolve(choices)
        responses.get("codex")!.resolve({ models: [], efforts: [] })
        await settle()
        expect(controller.snapshot().ai.options).toEqual(choices)
    })

    test("saving identities sends the trimmed emails and shows the saved settings", async () => {
        let sent: unknown[] = []
        let settingsController = createSettings({
            api: fakeLaneway({
                setAuthorIdentities: async identities => {
                    sent.push(identities)
                    return { ...appState().settings, authorIdentities: identities } satisfies SettingsState
                },
            }),
            notify: () => undefined,
        })
        settingsController.load(appState().settings)
        settingsController.open()

        settingsController.setPrimaryEmail("  me@example.test ")
        settingsController.setSecondaryEmails("work@example.test, , old@example.test ")
        await settingsController.saveIdentities()

        let identities = { primary: "me@example.test", secondary: ["work@example.test", "old@example.test"] }
        expect(sent).toEqual([identities])
        expect(settingsController.snapshot()).toMatchObject({ action: "idle", settings: { authorIdentities: identities } })
    })
})

type PromiseWithResolver<T> = { promise: Promise<T>; resolve(value: T): void }

function withResolver<T>(pending: Map<string, PromiseWithResolver<T>>, key: string) {
    let resolve: (value: T) => void = () => undefined
    let promise = new Promise<T>(done => resolve = done)
    pending.set(key, { promise, resolve })
    return promise
}

// Lets background reads run to their next await.
async function settle() {
    for (let turn = 0; turn < 10; turn++)
        await Promise.resolve()
}
