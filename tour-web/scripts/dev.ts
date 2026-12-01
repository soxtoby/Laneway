// Runs tour-web locally against a stand-in for GitHub over a repository on disk, with tours kept in memory, for
// trying it without Azure or a GitHub App:
//   bun tour-web/scripts/dev.ts <repository> [--owner example --name recipe-box] [--port 47400]
// The repository counts as private, with the App installed: "author" can write to it, "reader" can read it, and
// "stranger" can't. Readers sign in as --sign-in-as (reader by default), and the tour tool as --publish-as (author
// by default), with the command it prints. Its pull requests are open at the heads of the stack's branches the
// repository has as `pr/<number>` refs, if any. Its front page lists the repository's tours; the stranger sees how to
// set the instance up instead.
import { execFileSync } from "node:child_process"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { parseArgs } from "node:util"
import { createTourWeb } from "../src/server/app"
import { createSealer } from "../src/server/sessions"
import { memoryStore } from "../src/server/store"
import { buildPage } from "./build"
import { fakeGitHub, type FakePullRequest } from "./fake-github"

let { positionals, values } = parseArgs({
    args: Bun.argv.slice(2),
    allowPositionals: true,
    options: {
        owner: { type: "string" },
        name: { type: "string" },
        port: { type: "string" },
        "sign-in-as": { type: "string" },
        "publish-as": { type: "string" },
    },
})
let [folder] = positionals
if (!folder) {
    console.error("Usage: bun tour-web/scripts/dev.ts <repository> [--owner <owner> --name <name>] [--port <port>] [--sign-in-as <author|reader|stranger>]")
    process.exit(2)
}
let repository = resolve(folder)
let pulls: Record<number, FakePullRequest> = {}
for (
    let line of execFileSync("git", ["-C", repository, "for-each-ref", "--format=%(refname:strip=2) %(objectname)", "refs/pr/"], { encoding: "utf8" }).split(
        "\n",
    )
) {
    let [number, head] = line.split(" ")
    if (number && head)
        pulls[Number(number)] = { state: "open", head }
}

let users = [{ id: 1, login: "author", token: "token-author" }, { id: 2, login: "reader", token: "token-reader" }, {
    id: 3,
    login: "stranger",
    token: "token-stranger",
}]
let github = fakeGitHub({
    clientId: "dev-client",
    clientSecret: "dev-secret",
    users,
    repositories: [{
        id: 41,
        owner: values.owner ?? "example",
        name: values.name ?? "recipe-box",
        root: repository,
        private: true,
        installed: true,
        access: { author: "write", reader: "read" },
        pulls,
    }],
    signInAs: values["sign-in-as"] ?? "reader",
    deviceSignInAs: values["publish-as"] ?? "author",
})
let www = await buildPage(join(mkdtempSync(join(tmpdir(), "tour-web-")), "www"))
let port = Number(values.port ?? 47400)
let web = createTourWeb({
    publicUrl: `http://localhost:${port}`,
    githubUrl: "https://github.com",
    githubApiUrl: github.url,
    githubSignInUrl: github.url,
    appUrl: `${github.url}/apps/laneway-tours`,
    clientId: "dev-client",
    clientSecret: "dev-secret",
    webhookSecret: "dev-notices",
    sealer: await createSealer(btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))),
    toursKey: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))),
    store: memoryStore(),
    www,
    log: (event, fields) => console.log(event, JSON.stringify(fields)),
})
let server = Bun.serve({ port, fetch: web.handle })
console.log(`tour-web at ${server.url}, with GitHub stood in for at ${github.url}, signing readers in as ${values["sign-in-as"] ?? "reader"}`)
console.log(`Sign in to publish to it: node skills/laneway-tour/laneway-tour.mjs sign-in ${server.url.origin} --github ${github.url}`)
console.log("Then publish: node skills/laneway-tour/laneway-tour.mjs publish <tour folder>")
