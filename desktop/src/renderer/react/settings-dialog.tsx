import { type AIChoice, providerNames } from "@laneway/shared"
import { Hint } from "@laneway/ui/controls"
import { Button } from "@laneway/ui/kit/Button"
import { Dialog, Heading } from "@laneway/ui/kit/Dialog"
import { Modal } from "@laneway/ui/kit/Modal"
import { Select, SelectItem } from "@laneway/ui/kit/Select"
import { Tab, TabList, TabPanel, TabPanels, Tabs } from "@laneway/ui/kit/Tabs"
import { TextArea, TextField } from "@laneway/ui/kit/TextField"
import { useId } from "react"
import { DialogHeader } from "./dialog-header"
import type { Purpose, SettingsController } from "./settings"
import { useSnapshot } from "./use-snapshot"

export function SettingsDialog({ controller }: { controller: SettingsController }) {
    let { isOpen, action, initialTab } = useSnapshot(controller)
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
                        <Tab id="ai">AI</Tab>
                        <Tab id="tours">Tours</Tab>
                    </TabList>
                    <TabPanels>
                        <TabPanel id="git" shouldForceMount>
                            <GitPanel controller={controller} />
                        </TabPanel>
                        <TabPanel id="ai" shouldForceMount>
                            <AIPanel controller={controller} purpose="ai" />
                        </TabPanel>
                        <TabPanel id="tours" shouldForceMount>
                            <AIPanel controller={controller} purpose="tours" />
                        </TabPanel>
                    </TabPanels>
                </Tabs>
            </Dialog>
        </Modal>
    )
}

function AIPanel({ controller, purpose }: { controller: SettingsController; purpose: Purpose }) {
    let state = useSnapshot(controller)
    let { action, settings, server } = state
    let { ai, error: aiError, options, loadingOptions, optionsError } = state[purpose]
    let tours = purpose == "tours"
    let pending = action != "idle"
    let original = tours ? settings.tours?.ai : settings.ai
    let sameProvider = ai?.provider == original?.provider && ai?.model == original?.model && ai?.effort == original?.effort
    let saved = sameProvider && (tours ? server == settings.tours?.server : ai?.prompt == settings.ai?.prompt)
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
                    ? "The agent runs the app in a temporary copy of the selected revision to capture screenshots. Your provider receives the diff, project context and screenshots. Publishing is separate."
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
            {tours && (
                <>
                    <Select
                        label="Tour server"
                        value={server == undefined ? "hosted" : "custom"}
                        isDisabled={pending}
                        onChange={value => controller.setServer(value == "custom" ? "" : undefined)}
                    >
                        <SelectItem id="hosted">laneway.dev</SelectItem>
                        <SelectItem id="custom">Custom server</SelectItem>
                    </Select>
                    {server == undefined
                        ? (
                            <p className="ai-description">
                                Tours will be hosted securely by laneway.dev. Only people with access to the GitHub repository can view them.
                            </p>
                        )
                        : (
                            <TextField
                                label="Server URL"
                                placeholder="https://tours.example.com"
                                value={server}
                                onChange={controller.setServer}
                                isDisabled={pending}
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
