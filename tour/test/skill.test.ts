import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { buildTool, skillTool } from "../scripts/build-tool"

// The authoring skill ships the tool beside it, committed, so installing the skill from a release installs the tool
// that release's source builds.
test("the skill carries the tool this source builds", async () => {
    let committed = readFileSync(skillTool, "utf8")

    let fresh = await buildTool()

    expect(committed == fresh, "skills/laneway-tour/laneway-tour.mjs is stale: run `bun run build:tour` and commit it").toBe(true)
}, 30000)
