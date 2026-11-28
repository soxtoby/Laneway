import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { basename, dirname, extname, join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { jsonSchema, parseSource, sourceVersion, tourVersion } from "./format"
import { resolveTour } from "./resolve"

// laneway-tour: resolves a tour source an agent wrote into a tour, against the repository it describes. It runs on
// Node with Git and nothing else, and reads the repository without changing it.

let usage = `Usage:
  laneway-tour build <source.json> [--repo <dir>] [--out <dir>] [--web <url> | --no-web]
  laneway-tour check <source.json> [--repo <dir>] [--web <url> | --no-web]
  laneway-tour schema [source | tour]

build   Writes the tour to <dir>/tour.json, with its screenshots in <dir>/screens.
        <dir> is <source>.tour beside the source unless --out says otherwise.
check   Reports what's wrong with the source, writing nothing.
schema  Prints the JSON Schema of a tour source, or of a resolved tour.

--repo  The repository the tour describes; the current directory by default.
--web   The repository's page, such as https://github.com/owner/name, in place of its remote's.
--no-web  Links to no web pages, and reads no remote.

Reads tour sources of version ${sourceVersion} and writes tours of version ${tourVersion}.`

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
    if (command == "schema") {
        if (target != undefined && target != "source" && target != "tour") {
            console.error(usage)
            return 2
        }
        console.log(JSON.stringify(jsonSchema(target ?? "source"), undefined, 2))
        return 0
    }
    if ((command != "build" && command != "check") || !target || positionals.length > 2) {
        console.error(usage)
        return 2
    }

    let sourcePath = resolve(target)
    let input: unknown
    try {
        input = JSON.parse(readFileSync(sourcePath, "utf8"))
    } catch (error) {
        console.error(`${target}: ${error instanceof Error ? error.message : String(error)}`)
        return 1
    }
    let source = parseSource(input)
    if (!source.ok)
        return failed(target, source.problems)
    let resolved = resolveTour(source.value, {
        repository: resolve(values.repo ?? "."),
        sourceDirectory: dirname(sourcePath),
        web: values["no-web"] ? null : values.web?.replace(/\/+$/, ""),
    })
    if (!resolved.tour)
        return failed(target, resolved.problems)
    if (command == "check") {
        console.log(`${target}: no problems`)
        return 0
    }

    let out = resolve(values.out ?? join(dirname(sourcePath), `${basename(sourcePath, extname(sourcePath))}.tour`))
    // The screenshots are the tour's own, so a tour written again leaves none of the last one's. A folder that holds
    // something else is left alone.
    if (existsSync(out) && readdirSync(out).length && !existsSync(join(out, "tour.json"))) {
        console.error(`${out} holds something other than a tour; choose an empty folder or a tour's.`)
        return 1
    }
    rmSync(join(out, "screens"), { recursive: true, force: true })
    mkdirSync(join(out, "screens"), { recursive: true })
    for (let { from, to } of resolved.screenshots)
        copyFileSync(from, join(out, to))
    let json = JSON.stringify(resolved.tour)
    writeFileSync(join(out, "tour.json"), json)
    console.log(`Wrote ${join(out, "tour.json")}: ${Math.round(json.length / 1024)} KB, ${resolved.screenshots.length} screenshots`)
    return 0
}

function parse(args: string[]) {
    return parseArgs({
        args,
        allowPositionals: true,
        options: {
            repo: { type: "string" },
            out: { type: "string" },
            web: { type: "string" },
            "no-web": { type: "boolean" },
            help: { type: "boolean", short: "h" },
        },
    })
}

function failed(target: string, problems: string[]) {
    console.error(`${target} has ${problems.length == 1 ? "a problem" : `${problems.length} problems`}:\n  ${problems.join("\n  ")}`)
    return 1
}
