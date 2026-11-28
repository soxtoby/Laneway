// Builds the tour viewer, compiled by the React Compiler as the desktop app's renderer is, and serves it with a tour
// beside it, for reading one locally: bun tour/scripts/view.ts <tour folder> [--port <port>]
import { resolve, sep } from "node:path"
import { parseArgs } from "node:util"

let { positionals, values } = parseArgs({ args: Bun.argv.slice(2), allowPositionals: true, options: { port: { type: "string" } } })
let [folder] = positionals
if (!folder) {
    console.error("Usage: bun tour/scripts/view.ts <tour folder> [--port <port>]")
    process.exit(2)
}
let tour = resolve(folder)
let out = resolve(import.meta.dir, "../dist/viewer")
let built = await Bun.build({
    entrypoints: [resolve(import.meta.dir, "../src/viewer/index.html")],
    outdir: out,
    target: "browser",
    splitting: true,
    minify: true,
    publicPath: "./",
    reactCompiler: true,
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
})
if (!built.success) {
    for (let log of built.logs)
        console.error(log)
    process.exit(1)
}

// Paths resolve inside their folder only.
let within = (base: string, path: string) => {
    let file = resolve(base, `.${path}`)
    return file == base || file.startsWith(base + sep) ? file : undefined
}
let server = Bun.serve({
    port: Number(values.port ?? 47300),
    async fetch(request) {
        let path = decodeURIComponent(new URL(request.url).pathname)
        let file = path.startsWith("/tour/") ? within(tour, path.slice("/tour".length)) : within(out, path == "/" ? "/index.html" : path)
        let found = file && Bun.file(file)
        return found && await found.exists() ? new Response(found) : new Response("Not found", { status: 404 })
    },
})
console.log(`Serving ${tour} at ${server.url}`)
