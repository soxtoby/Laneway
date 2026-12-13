import { AgentApp, ClientApp, type SessionConfigOption } from "@agentclientprotocol/sdk/unstable"
import { expect, test } from "bun:test"
import { discoverOptions, promptAgent } from "../src/main/ai-provider"

function select(id: string, category: string, ...values: string[]): SessionConfigOption {
    return { id, name: id, category, type: "select", currentValue: values[0], options: values.map(value => ({ value, name: value.toUpperCase() })) }
}

test("ACP discovery follows the selected model when the thinking selector disappears", async () => {
    let adapter = new AgentApp()
        .onRequest("session/options", () => ({
            configOptions: [select("model", "model", "large", "small"), select("effort", "thought_level", "standard", "deep")],
        }))
        .onRequest("session/new", ({ params }) => ({
            sessionId: "small",
            configOptions: [select("model", "model", String(params.configOptions?.find(option => option.configId == "model")?.value), "large")],
        }))
    await new ClientApp().connectWith(adapter, async agent => {
        let initial = await discoverOptions(agent, "/fixture", { provider: "claude" })
        expect(initial.models).toEqual([{ value: "large", name: "LARGE" }, { value: "small", name: "SMALL" }])
        expect(initial.efforts.map(item => item.value)).toEqual(["standard", "deep"])
        let small = await discoverOptions(agent, "/fixture", { provider: "claude", model: "small" })
        expect(small.efforts).toEqual([])
    })
})

test("Codex receives a read-only ACP session and only the answer chunks form the message", async () => {
    let requested: unknown
    let adapter = new AgentApp()
        .onRequest("session/new", ({ params }) => {
            requested = params.configOptions
            return {
                sessionId: "session",
                configOptions: [select("model", "model", "chosen"), select("mode", "mode", "read-only"), select("reasoning_effort", "thought_level", "deep")],
            }
        })
        .onRequest("session/prompt", async ({ client, params }) => {
            for (let text of ["thought", "Add", " greeting"]) {
                await client.notify("session/update", {
                    sessionId: params.sessionId,
                    update: { sessionUpdate: text == "thought" ? "agent_thought_chunk" : "agent_message_chunk", content: { type: "text", text } },
                })
            }
            return { stopReason: "end_turn" }
        })
    await new ClientApp().connectWith(adapter, async agent => {
        expect(await promptAgent(agent, "/fixture", { provider: "codex", model: "chosen", effort: "deep" }, "prompt")).toBe("Add greeting")
        expect(requested).toEqual([{ configId: "mode", value: "read-only" }, { configId: "model", value: "chosen" }, {
            configId: "reasoning_effort",
            value: "deep",
        }])
    })
})

test("only tour generation accepts a writable Codex session", async () => {
    let modes: unknown[] = []
    let prompts = 0
    let adapter = new AgentApp()
        .onRequest("session/new", ({ params }) => {
            modes.push(params.configOptions?.find(option => option.configId == "mode")?.value)
            return { sessionId: "session-" + modes.length, configOptions: [select("mode", "mode", "workspace-write")] }
        })
        .onRequest("session/prompt", async ({ client, params }) => {
            prompts++
            await client.notify("session/update", {
                sessionId: params.sessionId,
                update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Captured" } },
            })
            return { stopReason: "end_turn" }
        })
    await new ClientApp().connectWith(adapter, async agent => {
        await promptAgent(agent, "/disposable", { provider: "codex" }, "write tour", true)
        expect(modes).toEqual(["workspace-write"])
        expect(prompts).toBe(1)
    })
    await new ClientApp().connectWith(adapter, async agent => {
        await expect(promptAgent(agent, "/empty", { provider: "codex" }, "write commit")).rejects.toThrow("did not accept")
        expect(modes).toEqual(["workspace-write", "read-only"])
        expect(prompts).toBe(1)
    })
})

test("an agent that ignores the selected thinking level never receives the diff", async () => {
    let prompted = false
    let adapter = new AgentApp()
        .onRequest("session/new", () => ({ sessionId: "session", configOptions: [select("effort", "thought_level", "low")] }))
        .onRequest("session/prompt", () => {
            prompted = true
            return { stopReason: "end_turn" }
        })
    await new ClientApp().connectWith(adapter, async agent => {
        await expect(promptAgent(agent, "/fixture", { provider: "claude", effort: "high" }, "diff")).rejects.toThrow("did not accept")
        expect(prompted).toBe(false)
    })
})
