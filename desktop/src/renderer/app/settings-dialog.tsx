import { type AIChoice, autoSnoozePeriods, defaultAutoSnoozeDays, providerNames } from "@laneway/shared"
import { useId } from "react"
import type { GitHub } from "../pull-requests/github"
import { useSnapshot } from "../state/use-snapshot"
import { Hint } from "../ui/controls"
import { DialogHeader } from "../ui/dialog-header"
import { GitHubIcon } from "../ui/icons"
import { Button } from "../ui/kit/Button"
import { Dialog, Heading } from "../ui/kit/Dialog"
import { Modal } from "../ui/kit/Modal"
import { Select, SelectItem } from "../ui/kit/Select"
import { Tab, TabList, TabPanel, TabPanels, Tabs } from "../ui/kit/Tabs"
import { TextArea, TextField } from "../ui/kit/TextField"
import type { Purpose, SettingsController } from "./settings"

export function SettingsDialog({ controller, github }: { controller: SettingsController; github: GitHub }) {
    let { isOpen, action, initialTab, settings } = useSnapshot(controller)
    return (
        <Modal className="react-aria-Modal settings-modal" isOpen={isOpen} onOpenChange={open => open || controller.close()}>
            <Dialog className="react-aria-Dialog settings-dialog">
                <DialogHeader isDismissDisabled={action != "idle"}>
                    <Heading slot="title">Settings</Heading>
                </DialogHeader>
                <Tabs
                    orientation="vertical"
                    defaultSelectedKey={initialTab}
                    onSelectionChange={key => {
                        if (key == "ai" || key == "tours")
                            void controller.loadOptions(key)
                    }}
                >
                    <TabList aria-label="Settings sections">
                        <Tab id="git">Git</Tab>
                        <Tab id="repositories">Repositories</Tab>
                        <Tab id="ai">AI</Tab>
                        <Tab id="tours">Tours</Tab>
                        <Tab id="accounts">Accounts</Tab>
                    </TabList>
                    <TabPanels>
                        <TabPanel id="git" shouldForceMount>
                            <GitPanel controller={controller} />
                        </TabPanel>
                        <TabPanel id="repositories" shouldForceMount>
                            <Select
                                label="Snooze inactive repositories after"
                                value={settings.autoSnoozeDays ?? defaultAutoSnoozeDays}
                                isDisabled={action != "idle"}
                                onChange={days => void controller.setAutoSnoozeDays(Number(days))}
                            >
                                {autoSnoozePeriods.map(days => (
                                    <SelectItem key={days} id={days}>{days == 0 ? "Never" : days == 1 ? "1 day" : `${days} days`}</SelectItem>
                                ))}
                            </Select>
                            <p className="ai-description">
                                Snoozed repositories stay in the Command Lens and under the moon in the sidebar. Browsing leaves them snoozed. Editing files,
                                checking out a branch or committing wakes them.
                            </p>
                            <div className="dialog-actions">
                                <Button variant="quiet" isDisabled={action != "idle"} onPress={controller.close}>Close</Button>
                            </div>
                        </TabPanel>
                        <TabPanel id="ai" shouldForceMount>
                            <AIPanel controller={controller} purpose="ai" />
                        </TabPanel>
                        <TabPanel id="tours" shouldForceMount>
                            <AIPanel controller={controller} purpose="tours" />
                        </TabPanel>
                        <TabPanel id="accounts" shouldForceMount>
                            <AccountsPanel controller={controller} github={github} />
                        </TabPanel>
                    </TabPanels>
                </Tabs>
            </Dialog>
        </Modal>
    )
}

function AIPanel({ controller, purpose }: { controller: SettingsController; purpose: Purpose }) {
    let state = useSnapshot(controller)
    let { action, settings } = state
    let { ai, error: aiError, options, loadingOptions, optionsError } = state[purpose]
    let tours = purpose == "tours"
    let pending = action != "idle"
    let original = tours ? settings.tours?.ai : settings.ai
    let sameProvider = ai?.provider == original?.provider && ai?.model == original?.model && ai?.effort == original?.effort
    let saved = sameProvider && (tours || ai?.prompt == settings.ai?.prompt)
    let invalidEffort = ai?.effort && options && !options.efforts.some(entry => entry.value == ai.effort)
    return (
        <>
            <Select
                label="Provider"
                value={ai?.provider ?? "off"}
                isDisabled={pending}
                onChange={key => {
                    if (key == "off")
                        controller.editAI(undefined, purpose)
                    else if (key == "claude" || key == "codex")
                        controller.editAI({ provider: key, prompt: ai?.prompt }, purpose)
                }}
            >
                <SelectItem id="off">Off</SelectItem>
                <SelectItem id="codex">Codex</SelectItem>
                <SelectItem id="claude">Claude Code</SelectItem>
            </Select>
            <p className="ai-description">
                {tours
                    ? "The agent runs the app in a temporary copy of the selected revision to capture screenshots. Your provider receives the diff, project context and screenshots. The tour stays on this computer."
                    : "Leave both commit fields blank to send the diff and recent commit subjects to the selected provider and commit its message automatically."}
                {ai && ` Uses your current ${providerNames[ai.provider]} sign-in. Switch accounts in the CLI.`}
            </p>
            {ai && (
                <>
                    <div className="ai-model">
                        <OptionPicker
                            label="Model"
                            value={ai.model}
                            choices={options?.models}
                            loading={loadingOptions}
                            disabled={pending}
                            onChange={model => controller.editAI({ ...ai, model, effort: undefined }, purpose)}
                        />
                        <OptionPicker
                            label="Thinking level"
                            value={ai.effort}
                            choices={options?.efforts}
                            loading={loadingOptions}
                            disabled={pending}
                            onChange={effort => controller.editAI({ ...ai, effort }, purpose)}
                        />
                    </div>
                    {optionsError && (
                        <div className="settings-error" role="alert">
                            <p>{optionsError}</p>
                            <Button variant="secondary" onPress={() => void controller.loadOptions(purpose)}>Retry</Button>
                        </div>
                    )}
                    {invalidEffort && <p role="alert">Choose a thinking level available for this model.</p>}
                    {!tours && (
                        <TextArea
                            label="Custom commit message prompt"
                            placeholder="Leave blank to use the built-in prompt"
                            value={ai.prompt ?? ""}
                            isDisabled={pending}
                            onChange={prompt => controller.editAI({ ...ai, prompt })}
                        />
                    )}
                </>
            )}
            {aiError && <p role="alert" tabIndex={-1} ref={element => element?.focus()} className="settings-error">{aiError}</p>}
            <div className="dialog-actions">
                <Button variant="secondary" isDisabled={pending} onPress={controller.close}>Close</Button>
                <Button
                    variant="accent"
                    isDisabled={pending || saved || !sameProvider && !!ai && (!options || !!invalidEffort)}
                    onPress={() => void controller.saveAI(purpose)}
                >
                    {tours ? "Save tour settings" : "Save AI settings"}
                </Button>
            </div>
        </>
    )
}

function OptionPicker({ label, value, choices, loading, disabled, onChange }: {
    label: string
    value?: string
    choices?: AIChoice[]
    loading?: boolean
    disabled: boolean
    onChange(value?: string): void
}) {
    let items = choices?.filter(item => item.value != "default") ?? []
    let unavailable = value && value != "default" && !items.some(item => item.value == value)
    return (
        <Select
            label={label}
            value={value ?? "default"}
            isDisabled={disabled || loading || !items.length && !value}
            onChange={key => onChange(items.find(item => item.value == key)?.value)}
        >
            <SelectItem id="default">{loading ? "Loading…" : choices && !choices.length ? "Unavailable" : "Provider default"}</SelectItem>
            {unavailable && <SelectItem id={value} isDisabled>{loading ? "Loading…" : value}</SelectItem>}
            {items.map(item => <SelectItem key={item.value} id={item.value}>{item.name}</SelectItem>)}
        </Select>
    )
}

function GitPanel({ controller }: { controller: SettingsController }) {
    let { settings, action, primaryEmail, secondaryEmails } = useSnapshot(controller)
    let identityHeadingId = useId()
    let pending = action != "idle"
    return (
        <>
            {settings.error
                ? (
                    <div className="settings-error">
                        <strong>{settings.error.code}</strong>
                        <p>{settings.error.message}</p>
                        <div className="settings-error-actions">
                            <Button variant="secondary" isDisabled={pending} onPress={() => void controller.openSettingsFile()}>Open settings file</Button>
                            <Button variant="secondary" isDisabled={pending} onPress={() => void controller.reset()}>Reset settings</Button>
                        </div>
                    </div>
                )
                : (
                    <dl className="settings-facts">
                        <Fact label="Executable" value={settings.git?.path ?? "Unavailable"} />
                        <Fact label="Version" value={settings.git?.version ?? "Unavailable"} />
                        <Fact label="Selection" value={settings.override ? "Application override" : "PATH"} />
                        <Fact label="Settings file" value={settings.path} />
                    </dl>
                )}
            <section className="identity-settings" aria-labelledby={identityHeadingId}>
                <h3 id={identityHeadingId} className="identity-heading">Author identities</h3>
                <TextField
                    label="Primary email"
                    type="email"
                    value={primaryEmail}
                    onChange={controller.setPrimaryEmail}
                    placeholder="Detected from Git when empty"
                    isDisabled={pending}
                />
                <TextField
                    label="Secondary emails"
                    description="Used with mailmap to decide which branches are involved."
                    value={secondaryEmails}
                    onChange={controller.setSecondaryEmails}
                    placeholder="Comma-separated"
                    isDisabled={pending}
                />
                <Button variant="secondary" isDisabled={pending} onPress={() => void controller.saveIdentities()}>Save identities</Button>
            </section>
            <div className="dialog-actions">
                <Button variant="quiet" isDisabled={pending} onPress={controller.close}>Close</Button>
                <Button variant="secondary" isDisabled={pending} onPress={() => void controller.useGitFromPath()}>Use Git from PATH</Button>
                <Button variant="accent" isDisabled={pending} onPress={() => void controller.chooseExecutable()}>Choose executable</Button>
            </div>
        </>
    )
}

/** The providers Laneway can sign in to, which is GitHub alone for now. Signing in is optional. */
function AccountsPanel({ controller, github }: { controller: SettingsController; github: GitHub }) {
    let { state, signIn, error } = useSnapshot(github)
    let headingId = useId()
    return (
        <>
            <section className="account-settings" aria-labelledby={headingId}>
                <h3 id={headingId} className="identity-heading account-heading">
                    <GitHubIcon />
                    GitHub
                </h3>
                <p className="ai-description">
                    Sign in to list a repository's pull requests, open them in columns, and mark the branches that have one. Everything else works without it.
                </p>
                {state.status == "unavailable" && <p className="ai-description">This build of Laneway can't sign in to GitHub.</p>}
                {state.status == "signed-in" && (
                    <>
                        <dl className="settings-facts">
                            <Fact label="Signed in as" value={state.account.name ? `${state.account.name} (${state.account.login})` : state.account.login} />
                        </dl>
                        {!state.kept && <p className="ai-description">This computer can't encrypt the sign-in, so it lasts until Laneway closes.</p>}
                        <p className="ai-description">
                            Signing out forgets the sign-in on this computer. To withdraw Laneway's access, revoke it in GitHub's settings.
                        </p>
                        <div className="account-actions">
                            <Button variant="secondary" onPress={() => void github.signOut()}>Sign out</Button>
                        </div>
                    </>
                )}
                {state.status == "signed-out" && !signIn && (
                    <>
                        <p className="ai-description">
                            GitHub will ask for access to your repositories, private ones included. Laneway uses it to read pull requests and post the comments
                            and reviews you send.
                        </p>
                        <div className="account-actions">
                            <Button variant="accent" onPress={() => void github.signIn()}>Sign in to GitHub</Button>
                        </div>
                    </>
                )}
                {signIn && !signIn.code && <p className="ai-description" role="status">Asking GitHub for a code…</p>}
                {signIn?.code && (
                    <>
                        <p role="status">
                            Enter <strong className="account-code">{signIn.code}</strong> on GitHub to sign in. Laneway is waiting for GitHub.
                        </p>
                        <div className="account-actions">
                            <Button variant="accent" onPress={() => void github.enterCode()}>Copy code and open GitHub</Button>
                            <Button variant="quiet" onPress={github.cancelSignIn}>Cancel</Button>
                        </div>
                    </>
                )}
                {error && <p role="alert" className="settings-error">{error}</p>}
            </section>
            <div className="dialog-actions">
                <Button variant="secondary" onPress={controller.close}>Close</Button>
            </div>
        </>
    )
}

function Fact({ label, value }: { label: string; value: string }) {
    return (
        <div className="settings-fact">
            <dt>{label}</dt>
            <Hint text={value}>
                <dd>{value}</dd>
            </Hint>
        </div>
    )
}
