// Builds the desktop app and its ACP adapters into `out/`.
import { rmSync } from "node:fs"
import { buildAdapters, buildMain, buildPreload, buildRenderer, out, reported } from "./bundles"

let started = performance.now()
rmSync(out, { recursive: true, force: true })
let [main, preload, renderer, adapters] = await Promise.all([buildMain(), buildPreload(), buildRenderer(), buildAdapters()])
let built = [reported("main", main), reported("preload", preload), reported("renderer", renderer)].every(Boolean)
if (!built || !adapters)
    process.exit(1)
console.log(`Built the desktop app in ${Math.round(performance.now() - started)} ms`)
