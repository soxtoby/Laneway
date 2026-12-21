import type { GitHubState } from "@laneway/shared"
import { errorMessage } from "../state/notice"
import { createStore, type Store } from "../state/store"
import { copyText } from "../ui/file-paths"

type Api = Pick<
    Window["laneway"],
    "beginGitHubSignIn" | "finishGitHubSignIn" | "cancelGitHubSignIn" | "signOutOfGitHub" | "readGitHubState" | "dismissGitHubSignInPrompt" | "openLink"
>

export interface GitHubSnapshot {
    state: GitHubState
    /** The sign-in under way: its code and GitHub's page for it, once GitHub has given them. */
    signIn?: { code?: string; page?: string }
    /** Why the last sign-in or sign-out failed. */
    error?: string
    /** Offering to sign in, as a repository on GitHub shows while signed out. */
    offering: boolean
}

/** Laneway's sign-in to GitHub, which the main process holds; here is only who it is for. */
export interface GitHub extends Store<GitHubSnapshot> {
    /** Shows the sign-in read at startup, and whether offering to sign in was turned down for good. */
    load(state: GitHubState, offerDismissed: boolean): void
    /** Asks GitHub for a code, then waits for it to be entered on GitHub's page. */
    signIn(): Promise<void>
    /** Copies the code and opens GitHub's page for it in the browser. */
    enterCode(): Promise<void>
    cancelSignIn(): void
    signOut(): Promise<void>
    /** Reads the sign-in again, after GitHub turned it down. */
    refresh(): Promise<void>
    /** Offers to sign in, the first time each run that a repository on GitHub shows while signed out. */
    offerSignIn(): void
    /** Stops offering to sign in for this run, or for good. */
    dismissOffer(forever?: boolean): void
}

interface GitHubOptions {
    api: Api
    copy?(text: string): Promise<void>
    /** Takes the settings once offering to sign in is turned down for good. */
    settingsChanged?(settings: Awaited<ReturnType<Api["dismissGitHubSignInPrompt"]>>): void
}

export function createGitHub({ api, copy = copyText, settingsChanged }: GitHubOptions): GitHub {
    let store = createStore<GitHubSnapshot>({ state: { status: "signed-out" }, offering: false })
    let update = (change: Partial<GitHubSnapshot>) => store.publish({ ...store.snapshot(), ...change })
    // Offered at most once each run, however many repositories on GitHub show.
    let offered = false
    let offerDismissed = false

    return {
        subscribe: store.subscribe,
        snapshot: store.snapshot,

        load(state, dismissed) {
            offerDismissed = dismissed
            update({ state })
        },

        async signIn() {
            if (store.snapshot().signIn)
                return
            offered = true
            update({ signIn: {}, error: undefined, offering: false })
            try {
                let start = await api.beginGitHubSignIn()
                if (!start.ok)
                    return update({ signIn: undefined, error: start.message })
                // Cancelled while GitHub was asked for the code.
                if (!store.snapshot().signIn)
                    return void api.cancelGitHubSignIn()
                update({ signIn: { code: start.code, page: start.page } })
                let result = await api.finishGitHubSignIn()
                if (result.ok)
                    update({ state: result.state, signIn: undefined })
                else
                    update({ signIn: undefined, error: result.cancelled ? undefined : result.message })
            } catch (error) {
                update({ signIn: undefined, error: errorMessage(error) })
            }
        },

        async enterCode() {
            let { code, page } = store.snapshot().signIn ?? {}
            if (!code || !page)
                return
            // The page opens even when the clipboard is unavailable, as the code still shows to type in.
            await copy(code).catch(() => undefined)
            await api.openLink(page)
        },

        cancelSignIn() {
            if (!store.snapshot().signIn)
                return
            update({ signIn: undefined })
            void api.cancelGitHubSignIn()
        },

        async signOut() {
            try {
                update({ state: await api.signOutOfGitHub(), error: undefined })
            } catch (error) {
                update({ error: errorMessage(error) })
            }
        },

        async refresh() {
            let state = await api.readGitHubState().catch(() => undefined)
            if (state && JSON.stringify(state) != JSON.stringify(store.snapshot().state))
                update({ state })
        },

        offerSignIn() {
            let { state, signIn } = store.snapshot()
            if (offered || offerDismissed || signIn || state.status != "signed-out")
                return
            offered = true
            update({ offering: true })
        },

        dismissOffer(forever = false) {
            if (store.snapshot().offering)
                update({ offering: false })
            if (!forever)
                return
            offerDismissed = true
            void api.dismissGitHubSignInPrompt().then(settingsChanged).catch(() => undefined)
        },
    }
}
