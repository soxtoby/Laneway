import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { basename, dirname, extname, join, resolve } from "node:path"
import { createInterface } from "node:readline"
import { parseArgs } from "node:util"
import { checkTour } from "./check"
import { jsonSchema, parseSource, parseTour, sourceVersion, tourVersion } from "./format"
import { localCommits } from "./local-commits"
import { PublishError, type Publishing, publishTour, signIn, unpublishTour } from "./publish"
import { resolveTour } from "./resolve"

// laneway-tour: resolves a tour source an agent wrote into a tour, against the repository it describes. It runs on
// Node with Git and nothing else, and reads the repository without changing it.

let usage = `Usage:
  laneway-tour build <source.json> [--repo <dir>] [--out <dir>] [--web <url> | --no-web]
  laneway-tour check <source.json> [--repo <dir>] [--web <url> | --no-web]
  laneway-tour verify <tour dir> [--repo <dir>]
  laneway-tour sign-in <url> [--github <url>] [--make-default]
  laneway-tour publish <tour dir> [--to <url>] [--github <url>] [--make-default]
  laneway-tour unpublish <tour url>
  laneway-tour schema [source | tour]

build      Writes the tour to <dir>/tour.json, with its screenshots in <dir>/screens.
           <dir> is <source>.tour beside the source unless --out says otherwise.
check      Reports what's wrong with the source, writing nothing.
verify     Checks a built tour against its commits in the repository.
sign-in    Signs in to GitHub for a tour-web instance, such as https://tours.example.com, so
           you can publish to it. Run it yourself, in a terminal: it's how you agree to send
           tours there. It asks whether to make the instance your default; where no one can
           answer, only the first instance you sign in to becomes it.
publish    Publishes a built tour to your default tour-web instance, or --to, prints its
           address, and adds it to published.json in the tour's folder. In a terminal, it signs
           in first to an instance you haven't signed in to, or whose sign-in has lapsed.
unpublish  Deletes a tour you published, by its address.
schema     Prints the JSON Schema of a tour source, or of a resolved tour.

--repo          The repository the tour describes; the current directory by default.
--web           The repository's page, such as https://github.com/owner/name, in place of its remote's.
--no-web        Links to no web pages, and reads no remote.
--to            The tour-web instance to publish to.
--github        The GitHub the instance signs in at, if it isn't https://github.com.
--make-default  Makes the instance your default without asking, when signing in or publishing.

Reads tour sources of version ${sourceVersion} and writes tours of version ${tourVersion}.`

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
    let signing = { githubUrl: values.github, makeDefault: values["make-default"] }
    if (command == "sign-in" && target && positionals.length == 2)
        return reported(() => signIn(target, signing, publishing))
    if (command == "publish" && target && positionals.length == 2) {
        return reported(async () => {
            let { url, standing } = await publishTour(resolve(target), values.to, publishing, signing)
            return standing == "unchecked" ? `${url}\n(Not checked against its commits yet: GitHub doesn't have them all.)` : url
        })
    }
    if (command == "unpublish" && target && positionals.length == 2) {
        return reported(async () => {
            await unpublishTour(target, publishing, signing)
            return `Deleted ${target}`
        })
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
    if (!resolved.tour.repository.url && !values["no-web"]) {
        console.error(
            `Note: ${target} links to no web pages, since its remote isn't on GitHub. That's fine; --web https://github.com/<owner>/<name> links them.`,
        )
    }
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
            to: { type: "string" },
            github: { type: "string" },
            "make-default": { type: "boolean" },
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

// Signing in, publishing, and deleting print what they did, or why they didn't.
async function reported(act: () => Promise<string>) {
    try {
        console.log(await act())
        return 0
    } catch (error) {
        if (error instanceof PublishError && error.problems.length)
            return failed("The tour", [error.message, ...error.problems])
        console.error(error instanceof Error ? error.message : String(error))
        return 1
    }
}

// What to tell someone to run: Node with this file, wherever it's installed, quoted so that a Windows path pastes
// into a POSIX shell, which reads its backslashes as escapes otherwise.
let publishing: Publishing = {
    say: line => console.error(line),
    command: `node "${process.argv[1]}"`,
    // Only a terminal has someone to answer. An agent's commands have none, and nor does Git Bash's own window.
    ask: process.stdin.isTTY ? ask : undefined,
}

/**
 * Asks on stderr, since publishing prints its address on stdout. An empty reply gives the suggested answer, input that
 * ends first, as Ctrl+D ends it, answers no, and Ctrl+C ends the tool.
 */
async function ask(question: string, suggested: boolean) {
    let reader = createInterface({ input: process.stdin, output: process.stderr })
    reader.on("SIGINT", () => process.exit(130))
    let answer = await new Promise<string | undefined>(resolve => {
        reader.once("close", () => resolve(undefined))
        reader.question(`${question} ${suggested ? "[Y/n]" : "[y/N]"} `, resolve)
    })
    reader.close()
    let reply = answer?.trim()
    return reply == "" ? suggested : /^y(es)?$/i.test(reply ?? "")
}
