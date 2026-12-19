// Builds the desktop app, its ACP adapters and its tour tool into `out/`.
import { rmSync } from "node:fs"
import { buildAdapters, buildMain, buildPreload, buildRenderer, buildTourTool, out, reported } from "./bundles"

let started = performance.now()
rmSync(out, { recursive: true, force: true })
let [main, preload, renderer, adapters, tourTool] = await Promise.all([buildMain(), buildPreload(), buildRenderer(), buildAdapters(), buildTourTool()])
let built = [reported("main", main), reported("preload", preload), reported("renderer", renderer)].every(Boolean)
if (!built || !adapters || !tourTool)
    process.exit(1)
console.log(`Built the desktop app in ${Math.round(performance.now() - started)} ms`)
