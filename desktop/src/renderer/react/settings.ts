import { type AIOptions, type AISettings, type SettingsState, TourSettingsSchema } from "@laneway/shared"
import { errorMessage, type Notice } from "./notice"
import { createStore, type Store } from "./store"

type Api = Window["laneway"]

export type SettingsAction = "idle" | "choosing" | "path" | "resetting" | "opening-file" | "saving-identities" | "saving-ai"

export type Purpose = "ai" | "tours"

interface ProviderDraft {
    ai?: AISettings
    options?: AIOptions
    loadingOptions?: boolean
    optionsError?: string
    error?: string
}

export interface SettingsSnapshot {
    isOpen: boolean
    settings: SettingsState
    /** The settings change in flight; the dialog's controls wait for it. */
    action: SettingsAction
    primaryEmail: string
    secondaryEmails: string
    initialTab: "git" | "tours" | "accounts"
    ai: ProviderDraft
    tours: ProviderDraft
    server?: string
}

export interface SettingsController extends Store<SettingsSnapshot> {
    /** Shows the settings read at startup. */
    load(settings: SettingsState): void
    open(): void
    openTours(): void
    /** Opens the settings at the accounts Laneway can sign in to. */
    openAccounts(): void
    setServer(server?: string): void
    close(): void
    chooseExecutable(): Promise<void>
    useGitFromPath(): Promise<void>
    reset(): Promise<void>
    openSettingsFile(): Promise<void>
    setPrimaryEmail(value: string): void
    setSecondaryEmails(value: string): void
    saveIdentities(): Promise<void>
    editAI(ai?: AISettings, purpose?: Purpose): void
    loadOptions(purpose?: Purpose): Promise<void>
    saveAI(purpose?: Purpose): Promise<void>
}

/** Application settings. Edits survive switching tabs until the dialog closes. */
export function createSettings({ api, notify }: { api: Api; notify(notice: Notice): void }): SettingsController {
    let store = createStore<SettingsSnapshot>({
        isOpen: false,
        initialTab: "git",
        ai: {},
        tours: {},
        settings: { path: "", authorIdentities: { secondary: [] } },
        action: "idle",
        primaryEmail: "",
        secondaryEmails: "",
    })
    let state = store.snapshot
    let update = (change: Partial<SettingsSnapshot>) => store.publish({ ...state(), ...change })
    let generation = { ai: 0, tours: 0 }
    function edit(purpose: Purpose, changes: Partial<ProviderDraft>) {
        update({ [purpose]: { ...state()[purpose], ...changes } })
    }

    function open(initialTab: SettingsSnapshot["initialTab"]) {
        let { authorIdentities, ai, tours } = state().settings
        update({
            isOpen: true,
            initialTab,
            primaryEmail: authorIdentities.primary ?? "",
            secondaryEmails: authorIdentities.secondary.join(", "),
            ai: { ai },
            tours: { ai: tours?.ai },
            server: tours?.server,
        })
        if (initialTab == "tours")
            void loadOptions("tours")
    }

    async function loadOptions(purpose: Purpose = "ai") {
        let { ai, options, loadingOptions } = state()[purpose]
        if (!ai || loadingOptions || options)
            return
        let request = ++generation[purpose]
        edit(purpose, { loadingOptions: true, optionsError: undefined })
        try {
            let choices = await api.readAIOptions({ provider: ai.provider, model: ai.model })
            if (request == generation[purpose])
                edit(purpose, { options: choices, loadingOptions: false })
        } catch (error) {
            if (request == generation[purpose])
                edit(purpose, { optionsError: errorMessage(error), loadingOptions: false })
        }
    }

    // One change at a time; a second request while one runs is ignored, as its controls are disabled.
    async function run(action: SettingsAction, change: () => Promise<SettingsState | void>, purpose?: Purpose) {
        if (state().action != "idle")
            return
        update({ action })
        try {
            let settings = await change()
            if (settings)
                update({ settings, ...(action == "resetting" ? { ai: {}, tours: {}, server: undefined } : {}) })
        } catch (error) {
            if (purpose)
                return edit(purpose, { error: errorMessage(error) })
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

        open: () => open("git"),
        openTours: () => open("tours"),
        openAccounts: () => open("accounts"),
        setServer(server) {
            update({ server, tours: { ...state().tours, error: undefined } })
        },

        close() {
            if (state().action == "idle") {
                generation.ai++
                generation.tours++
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
        editAI(ai, purpose = "ai") {
            let previous = state()[purpose].ai
            if (previous?.provider == ai?.provider && previous?.model == ai?.model)
                return edit(purpose, { ai, error: undefined })
            generation[purpose]++
            update({ [purpose]: { ai } })
            void loadOptions(purpose)
        },
        saveAI: (purpose = "ai") =>
            run("saving-ai", async () => {
                let { ai } = state()[purpose]
                if (purpose == "tours") {
                    let parsed = TourSettingsSchema.safeParse({ ai, server: state().server })
                    if (!parsed.success)
                        throw new Error(parsed.error.issues[0].message)
                    let saved = await api.setTourSettings(parsed.data)
                    update({ server: saved.tours?.server })
                    edit(purpose, { ai: saved.tours?.ai, error: undefined })
                    return saved
                }
                let saved = await api.setAISettings(ai && { ...ai, prompt: ai.prompt?.trim() || undefined })
                edit(purpose, { ai: saved.ai, error: undefined })
                return saved
            }, purpose),

        saveIdentities: () =>
            run("saving-identities", () =>
                api.setAuthorIdentities({
                    primary: state().primaryEmail.trim() || undefined,
                    secondary: state().secondaryEmails.split(",").map(email => email.trim()).filter(Boolean),
                })),
    }
}
