// Bundles the tour command line tool into one file that runs on Node with Git alone, beside the authoring skill that
// ships it: bun run build:tour. The bundle is committed, so installing the skill installs the tool; a test fails when
// the committed bundle isn't what this source builds.
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"

let tour = resolve(import.meta.dir, "..")
export let skillTool = resolve(tour, "../skills/laneway-tour/laneway-tour.mjs")

/** The bundle's text: the tool, and the licence of the library it carries. */
export async function buildTool() {
    let zod = readFileSync(resolve(dirname(Bun.resolveSync("zod/package.json", tour)), "LICENSE"), "utf8").trim()
    // Bun writes the paths in its comments from the working directory, so the bundle is built from the repository's
    // root, wherever this runs.
    let working = process.cwd()
    process.chdir(resolve(tour, ".."))
    let built: Awaited<ReturnType<typeof Bun.build>>
    try {
        built = await Bun.build({
            entrypoints: [resolve(tour, "src/main.ts")],
            target: "node",
            format: "esm",
            banner: `#!/usr/bin/env node\n// laneway-tour, from Laneway's tour workspace. It carries zod, under this licence:\n/*\n${zod}\n*/`,
        })
    } finally {
        process.chdir(working)
    }
    if (!built.success)
        throw new AggregateError(built.logs, "The tour tool didn't build")
    return (await built.outputs[0]!.text()).replace(/\r\n/g, "\n")
}

if (import.meta.main) {
    writeFileSync(skillTool, await buildTool())
    console.log(`Wrote ${skillTool}`)
}
