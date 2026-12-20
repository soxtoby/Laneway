import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { parseWalkthroughSource, walkthroughSchema, writeWalkthrough } from "./walkthrough"

// screenshot-walkthrough writes a walkthrough of an app's screens for a pull request's description. It ships beside the skill that
// says how to use it, and runs on Node alone.

let usage = `Usage:
  screenshot-walkthrough write <walkthrough.json> [--out <dir>]
  screenshot-walkthrough schema

write   Writes a walkthrough of the file's screens for a pull request's description, into walkthrough/
        beside the file, or --out: walkthrough.md, and each screen's PNG screenshot with a letter drawn
        beside every hotspot, which walkthrough.md's notes go by.
schema  Prints the fields to write in walkthrough.json.`

export function main(args: string[]) {
    let parsed: ReturnType<typeof parse>
    try {
        parsed = parse(args)
    } catch (error) {
        console.error(`${error instanceof Error ? error.message : String(error)}\n\n${usage}`)
        return 2
    }
    let { values, positionals } = parsed
    let [command, target] = positionals
    if (values.help || !command) {
        console.log(usage)
        return command || values.help ? 0 : 2
    }
    if (command == "schema" && positionals.length == 1) {
        console.log(JSON.stringify(walkthroughSchema(), undefined, 2))
        return 0
    }
    if (command == "write" && target && positionals.length == 2)
        return write(target, values.out)
    console.error(usage)
    return 2
}

function parse(args: string[]) {
    return parseArgs({ args, allowPositionals: true, options: { out: { type: "string" }, help: { type: "boolean", short: "h" } } })
}

function write(target: string, out = join(dirname(resolve(target)), "walkthrough")) {
    let source: ReturnType<typeof parseWalkthroughSource>
    try {
        source = parseWalkthroughSource(JSON.parse(readFileSync(resolve(target), "utf8")))
    } catch (error) {
        console.error(`${target}: ${error instanceof Error ? error.message : String(error)}`)
        return 1
    }
    if (!source.ok)
        return failed(target, source.problems)
    let written = writeWalkthrough(source.value, image => readFileSync(resolve(dirname(resolve(target)), image)))
    if (!written.ok)
        return failed(target, written.problems)

    let { markdown, screenshots } = written.value
    mkdirSync(out, { recursive: true })
    screenshots.forEach(({ fileName, bytes }) => writeFileSync(join(out, fileName), bytes))
    writeFileSync(join(out, "walkthrough.md"), markdown)
    console.log(`Wrote ${join(out, "walkthrough.md")} and ${screenshots.length} marked ${screenshots.length == 1 ? "screenshot" : "screenshots"}`)
    return 0
}

function failed(target: string, problems: string[]) {
    console.error(`${target} has ${problems.length == 1 ? "a problem" : `${problems.length} problems`}:\n  ${problems.join("\n  ")}`)
    return 1
}
