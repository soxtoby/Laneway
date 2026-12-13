import type { AIOptions, AISettings, SettingsState } from "@laneway/shared"
import { errorMessage, type Notice } from "./notice"
import { createStore, type Store } from "./store"

type Api = Window["laneway"]

export type SettingsAction = "idle" | "choosing" | "path" | "resetting" | "opening-file" | "saving-identities" | "saving-ai"

export interface SettingsSnapshot {
    isOpen: boolean
    settings: SettingsState
    /** The settings change in flight; the dialog's controls wait for it. */
    action: SettingsAction
    primaryEmail: string
    secondaryEmails: string
    ai?: AISettings
    options?: AIOptions
    loadingOptions?: boolean
    optionsError?: string
    aiError?: string
}

export interface SettingsController extends Store<SettingsSnapshot> {
    /** Shows the settings read at startup. */
    load(settings: SettingsState): void
    open(): void
    close(): void
    chooseExecutable(): Promise<void>
    useGitFromPath(): Promise<void>
    reset(): Promise<void>
    openSettingsFile(): Promise<void>
    setPrimaryEmail(value: string): void
    setSecondaryEmails(value: string): void
    saveIdentities(): Promise<void>
    editAI(ai?: AISettings): void
    loadOptions(): Promise<void>
    saveAI(): Promise<void>
}

/** Application settings. Edits survive switching tabs until the dialog closes. */
export function createSettings({ api, notify }: { api: Api; notify(notice: Notice): void }): SettingsController {
    let store = createStore<SettingsSnapshot>({
        isOpen: false,
        settings: { path: "", authorIdentities: { secondary: [] } },
        action: "idle",
        primaryEmail: "",
        secondaryEmails: "",
    })
    let state = store.snapshot
    let update = (change: Partial<SettingsSnapshot>) => store.publish({ ...state(), ...change })
    let generation = 0

    async function loadOptions() {
        let { ai, options, loadingOptions } = state()
        if (!ai || loadingOptions || options)
            return
        let request = ++generation
        update({ loadingOptions: true, optionsError: undefined })
        try {
            let choices = await api.readAIOptions({ provider: ai.provider, model: ai.model })
            if (request == generation)
                update({ options: choices, loadingOptions: false })
        } catch (error) {
            if (request == generation)
                update({ optionsError: errorMessage(error), loadingOptions: false })
        }
    }

    // One change at a time; a second request while one runs is ignored, as its controls are disabled.
    async function run(action: SettingsAction, change: () => Promise<SettingsState | void>) {
        if (state().action != "idle")
            return
        update({ action, aiError: undefined })
        try {
            let settings = await change()
            if (settings)
                update({ settings, ...(action == "resetting" ? { ai: undefined } : {}) })
        } catch (error) {
            if (action == "saving-ai")
                return update({ aiError: errorMessage(error) })
            notify({ code: action == "opening-file" ? "settings.open.failed" : "settings.update.failed", message: errorMessage(error) })
        } finally {
            update({ action: "idle" })
        }
    }

    return {
        subscribe: store.subscribe,
        snapshot: store.snapshot,

        load(settings) {
            update({ settings })
        },

        open() {
            let { authorIdentities, ai } = state().settings
            update({
                isOpen: true,
                primaryEmail: authorIdentities.primary ?? "",
                secondaryEmails: authorIdentities.secondary.join(", "),
                ai,
                options: undefined,
                optionsError: undefined,
                loadingOptions: false,
                aiError: undefined,
            })
        },

        close() {
            if (state().action == "idle") {
                generation++
                update({ isOpen: false })
            }
        },

        chooseExecutable: () => run("choosing", api.chooseGit),
        useGitFromPath: () => run("path", api.useGitFromPath),
        reset: () => run("resetting", api.resetSettings),

        openSettingsFile: () =>
            run("opening-file", async () => {
                let error = await api.openSettingsFile()
                if (error)
                    notify({ code: "settings.open-failed", message: error })
            }),

        setPrimaryEmail(primaryEmail) {
            update({ primaryEmail })
        },

        setSecondaryEmails(secondaryEmails) {
            update({ secondaryEmails })
        },

        loadOptions,
        editAI(ai) {
            let previous = state().ai
            if (previous?.provider == ai?.provider && previous?.model == ai?.model)
                return update({ ai, aiError: undefined })
            generation++
            update({ ai, aiError: undefined, options: undefined, loadingOptions: false, optionsError: undefined })
            void loadOptions()
        },
        saveAI: () =>
            run("saving-ai", async () => {
                let { ai } = state()
                let saved = await api.setAISettings(ai && { ...ai, prompt: ai.prompt?.trim() || undefined })
                update({ ai: saved.ai })
                return saved
            }),

        saveIdentities: () =>
            run("saving-identities", () =>
                api.setAuthorIdentities({
                    primary: state().primaryEmail.trim() || undefined,
                    secondary: state().secondaryEmails.split(",").map(email => email.trim()).filter(Boolean),
                })),
    }
}
