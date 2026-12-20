// Bundles the walkthrough tool into one file that runs on Node alone, beside the skill that ships it: bun run build:skill. The
// bundle is committed, so installing the skill installs the tool; a test fails when the committed bundle isn't what
// this source builds.
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"

let desktop = resolve(import.meta.dir, "..")
export let skillTool = resolve(desktop, "../skills/screenshot-walkthrough/screenshot-walkthrough.mjs")

/** The bundle's text: the tool, and the licence of the library it carries. */
export async function buildTool() {
    let zod = readFileSync(resolve(dirname(Bun.resolveSync("zod/package.json", desktop)), "LICENSE"), "utf8").trim()
    // Bun writes the paths in its comments from the working directory, so the bundle is built from the repository's
    // root, wherever this runs.
    let working = process.cwd()
    process.chdir(resolve(desktop, ".."))
    let built: Awaited<ReturnType<typeof Bun.build>>
    try {
        built = await Bun.build({
            entrypoints: [resolve(desktop, "src/tour/walkthrough-main.ts")],
            target: "node",
            format: "esm",
            banner: `#!/usr/bin/env node\n// screenshot-walkthrough, from Laneway's desktop app. It carries zod, under this licence:\n/*\n${zod}\n*/`,
        })
    } finally {
        process.chdir(working)
    }
    if (!built.success)
        throw new AggregateError(built.logs, "The walkthrough tool didn't build")
    return (await built.outputs[0]!.text()).replace(/\r\n/g, "\n")
}

if (import.meta.main) {
    writeFileSync(skillTool, await buildTool())
    console.log(`Wrote ${skillTool}`)
}
