import { $ } from "bun"
import { appendFile } from "node:fs/promises"
import { resolve } from "node:path"
import { desktop } from "./bundles"
import { latestPublishedRelease, nightlyVersion } from "./nightly-release"
import type { PublishedRelease } from "./nightly-release"

let { version } = await Bun.file(resolve(desktop, "package.json")).json()
let nightly = nightlyVersion(version, process.env.GITHUB_RUN_NUMBER!, process.env.GITHUB_RUN_ATTEMPT!)
let output = process.env.GITHUB_OUTPUT
if (!output)
    throw new Error("Run this script from the Nightly release workflow.")

if (!nightly) {
    console.log("Nightlies are enabled only while the checked-in version is an alpha.")
    await appendFile(output, "release=false\n")
} else {
    let commit = (await $`git rev-parse HEAD`.text()).trim()
    let pages: PublishedRelease[][] = await $`gh api --paginate --slurp ${"repos/{owner}/{repo}/releases?per_page=100"}`.json()
    let previous = latestPublishedRelease(pages.flat())
    let previousCommit = previous ? (await $`git rev-parse ${`${previous.tag_name}^{commit}`}`.text()).trim() : undefined

    if (commit == previousCommit) {
        console.log(`${commit} is already published as ${previous!.tag_name}.`)
        await appendFile(output, "release=false\n")
    } else if (previous && Bun.semver.order(nightly, previous.tag_name.slice(1)) <= 0) {
        console.log(`v${nightly} does not advance ${previous.tag_name}; update the default branch's version first.`)
        await appendFile(output, "release=false\n")
    } else {
        console.log(`Preparing v${nightly} from ${commit}.`)
        await appendFile(output, `release=true\nversion=${nightly}\ncommit=${commit}\n`)
    }
}
