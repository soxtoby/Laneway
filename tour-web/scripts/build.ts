// Builds tour-web for deploying: its pages into dist/www, the tour viewer and the front page that lists tours and says
// how to set the instance up, compiled by the React Compiler as the desktop app's renderer is; and the Functions app
// into one CommonJS file, dist/main.js, beside host.json and package.json. dist is then the package to zip and deploy,
// with nothing to install.
//   bun tour-web/scripts/build.ts [--page-only]
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"

let root = resolve(import.meta.dir, "..")
let dist = resolve(root, "dist")

/** Builds the pages, or for development unminified, with React's development build and source maps. */
export async function buildPage(outdir = resolve(dist, "www"), development = false) {
    rmSync(outdir, { recursive: true, force: true })
    let built = await Bun.build({
        entrypoints: [resolve(root, "src/client/index.html"), resolve(root, "src/client/manage.html")],
        outdir,
        target: "browser",
        splitting: true,
        minify: !development,
        sourcemap: development ? "inline" : "none",
        publicPath: "/",
        reactCompiler: true,
        define: { "process.env.NODE_ENV": JSON.stringify(development ? "development" : "production") },
    })
    if (!built.success)
        throw new AggregateError(built.logs, "The tour-web page didn't build")
    return outdir
}

async function buildFunctions() {
    let built = await Bun.build({
        entrypoints: [resolve(root, "src/server/functions.ts")],
        outdir: dist,
        naming: "main.js",
        target: "node",
        format: "cjs",
        // The Functions worker provides its own core module to the library that talks to it.
        external: ["@azure/functions-core"],
    })
    if (!built.success)
        throw new AggregateError(built.logs, "The tour-web functions didn't build")
    writeFileSync(
        resolve(dist, "host.json"),
        JSON.stringify(
            {
                version: "2.0",
                extensions: { http: { routePrefix: "" } },
                extensionBundle: { id: "Microsoft.Azure.Functions.ExtensionBundle", version: "[4.*, 5.0.0)" },
                logging: { applicationInsights: { samplingSettings: { isEnabled: true, excludedTypes: "Request" } } },
            },
            undefined,
            2,
        ),
    )
    writeFileSync(resolve(dist, "package.json"), JSON.stringify({ name: "laneway-tour-web", private: true, main: "main.js" }, undefined, 2))
}

if (import.meta.main) {
    let pageOnly = Bun.argv.includes("--page-only")
    if (!pageOnly)
        rmSync(dist, { recursive: true, force: true })
    mkdirSync(dist, { recursive: true })
    await buildPage()
    if (!pageOnly)
        await buildFunctions()
    console.log(`Built ${pageOnly ? "the page in " : ""}${dist}`)
}
