import { randomUUID } from "node:crypto"
import { chmodSync, constants, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { basename, dirname, extname, join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { checkTour } from "./check"
import { jsonSchema, parseSource, parseTour, type Tour, tourVersion } from "./format"
import { localCommits } from "./local-commits"
import { type Resolved, resolveTour } from "./resolve"

// tour-tool builds tour.json against the repository it describes. It runs on Node with Git alone, beside the agent
// Laneway has write a tour.

let usage = `Usage:
  tour-tool build <tour.json> [--repo <dir>] [--out <dir>] [--web <url> | --no-web]
  tour-tool check <tour.json> [--repo <dir>] [--web <url> | --no-web]
  tour-tool verify <tour dir> [--repo <dir>]
  tour-tool schema [source | tour]

build      Updates the resolved section of tour.json in place. Screenshots stay in screens/.
           Legacy sources still build into <source>.tour beside the source.
check      Reports what's wrong with the source, writing nothing.
verify     Checks a built tour against its commits in the repository.
schema     Prints the fields to write in tour.json, or with "tour", the schema including resolved.

--repo          The repository the tour describes; the current directory by default.
--out           Exports a version 1 snapshot and its screenshots to a separate folder.
--web           The repository's page, such as https://github.com/owner/name, in place of its remote's.
--no-web        Links to no web pages, and reads no remote.

Builds version ${tourVersion} tours and reads version 1 tours and sources.`

export async function main(args: string[]) {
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
    if (command == "verify" && target && positionals.length == 2)
        return verify(target, values.repo)
    if ((command != "build" && command != "check") || !target || positionals.length > 2) {
        console.error(usage)
        return 2
    }

    let sourcePath = resolve(target)
    let sourceFile: string
    let original: string
    let input: unknown
    try {
        sourceFile = realpathSync(sourcePath)
        original = readFileSync(sourceFile, "utf8")
        input = JSON.parse(original)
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
    if (!resolved.tour || !resolved.document)
        return failed(target, resolved.problems)
    if (!resolved.tour.repository.url && !values["no-web"]) {
        console.error(
            `Note: ${target} links to no web pages, since its remote isn't on GitHub. That's fine; --web https://github.com/<owner>/<name> links them.`,
        )
    }
    if (command == "check") {
        console.log(`${target}: no problems`)
        return 0
    }

    try {
        let path = sourcePath
        let json: string
        if (source.value.version == tourVersion && values.out == undefined) {
            json = JSON.stringify({ ...input as object, resolved: resolved.document.resolved }, undefined, 2) + "\n"
            replaceFile(sourceFile, (temporary, mode) => {
                writeFileSync(temporary, json, { flag: "wx", mode })
                if (realpathSync(path) != sourceFile || readFileSync(sourceFile, "utf8") != original)
                    throw new Error(`${path} changed during the build. Run build again.`)
            })
            if (basename(path) != "tour.json")
                console.error("Note: verify looks for tour.json in the folder you give it.")
        } else {
            let out = resolve(values.out ?? join(dirname(sourcePath), `${basename(sourcePath, extname(sourcePath))}.tour`))
            path = join(out, "tour.json")
            json = JSON.stringify(resolved.tour)
            exportSnapshot(path, json, resolved.screenshots, dirname(sourcePath))
        }
        let count = new Set(resolved.screenshots.map(shot => shot.to)).size
        console.log(`Wrote ${path}: ${Math.round(json.length / 1024)} KB, ${count} ${count == 1 ? "screenshot" : "screenshots"}`)
        return 0
    } catch (error) {
        console.error(error instanceof Error ? error.message : String(error))
        return 1
    }
}

function replaceFile(path: string, write: (temporary: string, mode?: number) => void) {
    let existing = process.platform == "win32" ? undefined : lstatSync(path, { throwIfNoEntry: false })
    let mode = existing?.isFile() ? existing.mode & 0o777 : undefined
    let temporary = join(dirname(path), `${randomUUID()}.tmp`)
    try {
        write(temporary, mode)
        if (mode != undefined)
            chmodSync(temporary, mode)
        renameSync(temporary, path)
    } finally {
        rmSync(temporary, { force: true })
    }
}

function exportSnapshot(path: string, json: string, screenshots: Resolved["screenshots"], sourceDirectory: string) {
    let out = dirname(path)
    let previous = readSnapshot(path)
    if (!previous && existsSync(out) && readdirSync(out).length)
        throw new Error(`${out} holds something other than a tour snapshot. Choose an empty folder or a previous export.`)

    let screens = join(out, "screens")
    let destination = lstatSync(screens, { bigint: true, throwIfNoEntry: false })
    let originals = statSync(join(sourceDirectory, "screens"), { bigint: true, throwIfNoEntry: false })
    if (destination?.isSymbolicLink() || (destination && originals && destination.dev == originals.dev && destination.ino == originals.ino))
        throw new Error(`${screens} must be a separate export folder to avoid replacing or deleting the original screenshots.`)
    mkdirSync(screens, { recursive: true })
    for (let { from, to } of screenshots)
        replaceFile(join(out, to), temporary => copyFileSync(from, temporary, constants.COPYFILE_EXCL))
    replaceFile(path, (temporary, mode) => writeFileSync(temporary, json, { flag: "wx", mode }))

    let kept = new Set(screenshots.map(shot => shot.to))
    let present = new Set(readdirSync(screens))
    for (let { image } of previous?.screens ?? []) {
        if (!kept.has(image) && present.has(basename(image)))
            rmSync(join(out, image), { force: true })
    }
}

function readSnapshot(path: string): Tour | undefined {
    try {
        let input = JSON.parse(readFileSync(path, "utf8"))
        let parsed = input.version == 1 && parseTour(input)
        return parsed && parsed.ok ? parsed.value : undefined
    } catch {
        return undefined
    }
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

async function verify(target: string, repository = ".") {
    let tour: ReturnType<typeof parseTour>
    try {
        tour = parseTour(JSON.parse(readFileSync(join(resolve(target), "tour.json"), "utf8")))
    } catch (error) {
        console.error(`${target}: ${error instanceof Error ? error.message : String(error)}`)
        return 1
    }
    if (!tour.ok)
        return failed(target, tour.problems)
    let result = await checkTour(tour.value, localCommits(resolve(repository)))
    if (result.state == "mismatch")
        return failed(target, result.problems)
    if (result.state == "unchecked") {
        console.error(`${target}: not checked, since the repository doesn't have ${result.missing.join(", ")}`)
        return 3
    }
    console.log(`${target}: matches its commits`)
    return 0
}
