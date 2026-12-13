import { ClientApp, type ClientContext, ndJsonStream, type NewSessionRequest, PROTOCOL_VERSION, type SessionConfigOption, type SessionOptionsResponse } from "@agentclientprotocol/sdk/unstable"
import { type AIOptions, type AISettings, providerNames } from "@laneway/shared"
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { homedir, tmpdir } from "node:os"
import { delimiter, isAbsolute, join } from "node:path"
import { Readable, Writable } from "node:stream"
import { fileURLToPath } from "node:url"

// Use the installed CLI's own authentication. On Windows npm's .cmd shim needs a shell,
// so locate the native Codex executable alongside it instead.
function providerExecutable(provider: AISettings["provider"]) {
    if (process.platform != "win32")
        return provider
    let arch = process.arch == "arm64" ? "aarch64" : "x86_64"
    for (let dir of [...(process.env.PATH ?? "").split(delimiter), join(homedir(), ".local", "bin")]) {
        if (!isAbsolute(dir))
            continue
        let native = join(dir, provider + ".exe")
        if (existsSync(native))
            return native
        if (provider == "codex" && existsSync(join(dir, "codex.cmd"))) {
            let root = join(dir, "node_modules", "@openai", "codex")
            for (let pkg of [root, join(root, "node_modules", "@openai", "codex-win32-" + process.arch)]) {
                let binary = join(pkg, "vendor", arch + "-pc-windows-msvc", "codex", "codex.exe")
                if (existsSync(binary))
                    return binary
            }
        }
    }
    // Codex for Windows also installs its native CLI here, even when it isn't on PATH.
    if (provider == "codex") {
        let installed = join(homedir(), ".codex", ".sandbox-bin", "codex.exe")
        if (existsSync(installed))
            return installed
    }
    throw new Error(`Install ${providerNames[provider]} on PATH and sign in to its CLI.`)
}

type Selection = Pick<AISettings, "provider" | "model">

let agents = new Set<() => Promise<void>>()

export async function closeAgents() {
    await Promise.all([...agents].map(stop => stop()))
}

export type ApproveTour = (title: string, input: unknown) => Promise<boolean>

/** The installed agent owns authentication. Only its ACP adapter talks to it. */
async function withAgent<T>(
    provider: AISettings["provider"],
    run: (agent: ClientContext, cwd: string) => Promise<T>,
    tour?: { directory: string; approve: ApproveTour },
) {
    let executable = providerExecutable(provider)
    let adapter = fileURLToPath(new URL(`./${provider}-acp.mjs`, import.meta.url))
    let cwd = tour?.directory ?? await mkdtemp(join(tmpdir(), "laneway-acp-"))
    let env = provider == "codex"
        ? {
            CODEX_PATH: executable,
            CODEX_CONFIG: JSON.stringify({
                sandbox_mode: sessionMode(provider, !!tour),
                web_search: "disabled",
                features: { shell_tool: !!tour },
                mcp_servers: {},
            }),
        }
        : { CLAUDE_CODE_EXECUTABLE: executable }
    let environment: NodeJS.ProcessEnv = { ...process.env, ...env, ELECTRON_RUN_AS_NODE: "1" }
    if (tour) {
        // A test instance of Laneway must load the snapshot's renderer and its own test data.
        delete environment.ELECTRON_RENDERER_URL
        delete environment.LANEWAY_ENGINE_PATH
        environment.LANEWAY_WORKSPACE_PATH = join(cwd, "workspace.json")
        environment.LANEWAY_SETTINGS_PATH = join(cwd, "settings.json")
    }
    let child = spawn(process.execPath, [adapter], {
        cwd,
        windowsHide: true,
        stdio: ["pipe", "pipe", "ignore"],
        env: environment,
    })
    let closed = new Promise<void>(resolve => child.once("close", () => resolve()))
    let denied = false
    let client = new ClientApp().onRequest("session/request_permission", async ({ params: { options, toolCall } }) => {
        let once = options.find(option => option.kind == "allow_once")
        if (tour && once && await tour.approve(toolCall.title ?? toolCall.name ?? "Tool request", toolCall.rawInput))
            return { outcome: { outcome: "selected", optionId: once.optionId } }
        denied = true
        let reject = options.find(option => option.kind == "reject_once")
        if (tour && reject)
            return { outcome: { outcome: "selected", optionId: reject.optionId } }
        return { outcome: { outcome: "cancelled" } }
    })
    // Node and the DOM declare different overloads for the same web stream's getReader.
    let output = Readable.toWeb(child.stdout) as unknown as ReadableStream<Uint8Array>
    let connection = client.connect(ndJsonStream(Writable.toWeb(child.stdin), output))
    child.once("error", error => connection.close(error))
    let timeout = setTimeout(() => connection.close(new Error("ACP timed out")), tour ? 1_200_000 : 120_000)
    let stopping: Promise<void> | undefined
    function stop() {
        if (stopping)
            return stopping
        clearTimeout(timeout)
        connection.close()
        // Both adapters shut down their agent on EOF. Let them release the directory off the UI path.
        child.stdin.end()
        let kill = setTimeout(() => child.kill(), 3000)
        stopping = closed.then(() => {
            clearTimeout(kill)
            // The caller reads the finished tour before removing its workspace.
            if (!tour)
                return rm(cwd, { recursive: true, force: true, maxRetries: 3 })
        }).catch(() => {}).finally(() => agents.delete(stop))
        return stopping
    }
    agents.add(stop)
    try {
        let { agent } = connection
        await agent.request("initialize", { protocolVersion: PROTOCOL_VERSION, clientCapabilities: {}, clientInfo: { name: "Laneway", version: "1" } })
        return await run(agent, cwd)
    } catch {
        if (tour && denied)
            throw new Error("The agent couldn't generate the tour after a permission request was denied.")
        if (tour)
            throw new Error(`${providerNames[provider]} couldn't generate the tour. Check the agent's tool permissions and model settings.`)
        throw new Error(`Could not complete the ${providerNames[provider]} ACP request. Check your installation, sign-in and model settings.`)
    } finally {
        if (tour)
            await stop()
        else
            void stop()
    }
}

function sessionMode(provider: AISettings["provider"], tour: boolean) {
    if (provider == "claude")
        return "default"
    return tour ? "workspace-write" : "read-only"
}

function sessionRequest(cwd: string, { provider, model, effort }: AISettings, tour = false): NewSessionRequest {
    let codex = provider == "codex"
    let configOptions = [{ configId: "mode", value: sessionMode(provider, tour) }]
    if (model)
        configOptions.push({ configId: "model", value: model })
    if (effort)
        configOptions.push({ configId: codex ? "reasoning_effort" : "effort", value: effort })
    return {
        cwd,
        mcpServers: [],
        configOptions,
        _meta: codex ? undefined : {
            claudeCode: {
                options: {
                    tools: tour ? ["Read", "Glob", "Grep", "Bash", "Write", "Edit"] : [],
                    strictMcpConfig: true,
                    persistSession: false,
                    settingSources: [],
                    allowDangerouslySkipPermissions: false,
                },
            },
        },
    }
}

function select(options: SessionConfigOption[], category: string) {
    let option = options.find(item => item.category == category)
    if (option?.type != "select")
        return undefined
    let choices = option.options.flatMap(entry => "group" in entry ? entry.options : [entry]).map(({ value, name }) => ({ value, name }))
    return { current: option.currentValue, choices }
}

export async function readAIOptions(selection: Selection) {
    return withAgent(selection.provider, (agent, cwd) => discoverOptions(agent, cwd, selection))
}

export async function discoverOptions(agent: ClientContext, cwd: string, selection: Selection): Promise<AIOptions> {
    // session/options previews the defaults. A different model can change or remove the effort selector.
    let response: SessionOptionsResponse = selection.model
        ? await agent.request("session/new", sessionRequest(cwd, selection))
        : await agent.request("session/options", { cwd })
    let options = response.configOptions ?? []
    let model = select(options, "model")
    if (!model?.choices.length || selection.model && selection.model != model.current)
        throw new Error("Model unavailable.")
    return { models: model.choices, efforts: select(options, "thought_level")?.choices ?? [] }
}

export async function askProvider(settings: AISettings, prompt: string) {
    return withAgent(settings.provider, (agent, cwd) => promptAgent(agent, cwd, settings, prompt))
}

/** The tour agent gets tools in a disposable workspace. Commit generation stays read-only. */
export async function runTourAgent(settings: AISettings, directory: string, prompt: string, approve: ApproveTour) {
    return withAgent(settings.provider, (agent, cwd) => promptAgent(agent, cwd, settings, prompt, true), { directory, approve })
}

export async function promptAgent(agent: ClientContext, cwd: string, settings: AISettings, prompt: string, tour = false) {
    let request = sessionRequest(cwd, settings, tour)
    return agent.buildSession(request).withSession(async session => {
        let options = session.newSessionResponse.configOptions ?? []
        if (
            settings.model && settings.model != select(options, "model")?.current
            || settings.effort && settings.effort != select(options, "thought_level")?.current
            || settings.provider == "codex" && select(options, "mode")?.current != sessionMode(settings.provider, tour)
        ) {
            throw new Error("The agent did not accept the requested settings.")
        }
        let result = await session.prompt(prompt)
        if (result.stopReason != "end_turn")
            throw new Error("The agent did not complete the message.")
        return session.readText()
    })
}
