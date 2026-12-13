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

/** The installed agent owns authentication. Only its ACP adapter talks to it. */
async function withAgent<T>(provider: AISettings["provider"], run: (agent: ClientContext, cwd: string) => Promise<T>) {
    let executable = providerExecutable(provider)
    let adapter = fileURLToPath(new URL(`./${provider}-acp.mjs`, import.meta.url))
    let cwd = await mkdtemp(join(tmpdir(), "laneway-acp-"))
    let env = provider == "codex"
        ? {
            CODEX_PATH: executable,
            CODEX_CONFIG: JSON.stringify({ sandbox_mode: "read-only", web_search: "disabled", features: { shell_tool: false }, mcp_servers: {} }),
        }
        : { CLAUDE_CODE_EXECUTABLE: executable }
    let child = spawn(process.execPath, [adapter], {
        cwd,
        windowsHide: true,
        stdio: ["pipe", "pipe", "ignore"],
        env: { ...process.env, ...env, ELECTRON_RUN_AS_NODE: "1" },
    })
    let closed = new Promise<void>(resolve => child.once("close", () => resolve()))
    let client = new ClientApp().onRequest("session/request_permission", () => ({ outcome: { outcome: "cancelled" } }))
    // Node and the DOM declare different overloads for the same web stream's getReader.
    let output = Readable.toWeb(child.stdout) as unknown as ReadableStream<Uint8Array>
    let connection = client.connect(ndJsonStream(Writable.toWeb(child.stdin), output))
    child.once("error", error => connection.close(error))
    let timeout = setTimeout(() => connection.close(new Error("ACP timed out")), 120_000)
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
        throw new Error(`Could not complete the ${providerNames[provider]} ACP request. Check your installation, sign-in and model settings.`)
    } finally {
        void stop()
    }
}

function sessionRequest(cwd: string, { provider, model, effort }: AISettings): NewSessionRequest {
    let codex = provider == "codex"
    let configOptions = [{ configId: "mode", value: codex ? "read-only" : "default" }]
    if (model)
        configOptions.push({ configId: "model", value: model })
    if (effort)
        configOptions.push({ configId: codex ? "reasoning_effort" : "effort", value: effort })
    return {
        cwd,
        mcpServers: [],
        configOptions,
        _meta: codex ? undefined : {
            claudeCode: { options: { tools: [], strictMcpConfig: true, persistSession: false, settingSources: [], allowDangerouslySkipPermissions: false } },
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

export async function promptAgent(agent: ClientContext, cwd: string, settings: AISettings, prompt: string) {
    return agent.buildSession(sessionRequest(cwd, settings)).withSession(async session => {
        let options = session.newSessionResponse.configOptions ?? []
        if (
            settings.model && settings.model != select(options, "model")?.current
            || settings.effort && settings.effort != select(options, "thought_level")?.current
            || settings.provider == "codex" && select(options, "mode")?.current != "read-only"
        ) {
            throw new Error("The agent did not accept the requested settings.")
        }
        let result = await session.prompt(prompt)
        if (result.stopReason != "end_turn")
            throw new Error("The agent did not complete the message.")
        return session.readText()
    })
}
