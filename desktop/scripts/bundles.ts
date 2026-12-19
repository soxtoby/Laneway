import type { BuildOutput } from "bun"
import { dirname, resolve } from "node:path"

// Bun builds the desktop app, its ACP adapters and its tour tool into `out/`.

export let desktop = resolve(import.meta.dir, "..")
export let out = resolve(desktop, "out")

/** Bundle the ACP servers separately. Each runs under Electron's Node runtime over stdio. */
export async function buildAdapters() {
    let builds = await Promise.all(["codex", "claude"].map(async provider => {
        let packageName = provider == "codex" ? "@agentclientprotocol/codex-acp" : "@agentclientprotocol/claude-agent-acp"
        let entry = resolve(dirname(Bun.resolveSync(packageName, desktop)), "index.js")
        let result = await Bun.build({
            entrypoints: [entry],
            outdir: resolve(out, "main"),
            naming: provider + "-acp.mjs",
            target: "node",
            format: "esm",
        })
        return reported(provider + " ACP", result)
    }))
    return builds.every(Boolean)
}

/** The tool an agent builds and checks a generated tour with, as one file that runs on Node with Git alone. */
export async function buildTourTool(outdir = resolve(out, "main")) {
    let result = await Bun.build({
        entrypoints: [resolve(desktop, "../tour/src/main.ts")],
        outdir,
        naming: "tour-tool.mjs",
        target: "node",
        format: "esm",
    })
    return reported("tour tool", result)
}

/** The main process: an ES module bundling Laneway's own packages, with Electron and Node's modules external. */
export function buildMain() {
    return Bun.build({
        entrypoints: [resolve(desktop, "src/main/index.ts")],
        outdir: resolve(out, "main"),
        naming: "index.js",
        target: "node",
        format: "esm",
        external: ["electron"],
    })
}

/** The preload script, as CommonJS: a sandboxed preload can't load ES modules. */
export function buildPreload() {
    return Bun.build({
        entrypoints: [resolve(desktop, "src/preload/index.ts")],
        outdir: resolve(out, "preload"),
        naming: "index.cjs",
        target: "node",
        format: "cjs",
        external: ["electron"],
    })
}

/** The renderer page, compiled by Bun's React Compiler, with its modules split and linked relatively for `file:`. */
export function buildRenderer() {
    return Bun.build({
        entrypoints: [resolve(desktop, "src/renderer/index.html")],
        outdir: resolve(out, "renderer"),
        target: "browser",
        splitting: true,
        minify: true,
        publicPath: "./",
        reactCompiler: true,
        define: { "process.env.NODE_ENV": JSON.stringify("production") },
    })
}

/** Whether a build succeeded, reporting its errors and warnings. */
export function reported(name: string, result: BuildOutput) {
    for (let log of result.logs)
        console.error(`${name}: ${log}`)
    return result.success
}
