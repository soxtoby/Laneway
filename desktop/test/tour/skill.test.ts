import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { buildTool, skillTool } from "../../scripts/build-skill"

// The walkthrough skill ships its tool beside it, committed, so installing the skill from a release installs the tool that
// release's source builds.
test("the skill carries the tool this source builds", async () => {
    let committed = readFileSync(skillTool, "utf8")

    let fresh = await buildTool()

    expect(committed == fresh, "skills/screenshot-walkthrough/screenshot-walkthrough.mjs is stale: run `bun run build:skill` and commit it").toBe(true)
}, 30000)
