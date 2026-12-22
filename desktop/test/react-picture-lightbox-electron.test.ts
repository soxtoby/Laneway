import { expect, test } from "bun:test"
import electron from "electron"
import { spawn } from "node:child_process"
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve, sep } from "node:path"

test(
    "a document's picture opens on its own at its size, one larger than the window fitted to it, and pressing that shows the place pressed at every pixel",
    async () => {
        let directory = await mkdtemp(join(tmpdir(), "laneway-react-picture-lightbox-"))
        try {
            let build = await Bun.build({ entrypoints: [join(import.meta.dir, "fixtures/react-picture-lightbox.tsx")], outdir: directory, target: "browser" })
            expect(build.success, build.logs.join("\n")).toBe(true)

            // The React page with its CSP, loading the fixture and the stylesheet its imports bundle into.
            let styles = (await readdir(directory)).filter(name => name.endsWith(".css")).map(name => `<link rel="stylesheet" href="./${name}" />`).join("")
            let html = (await readFile(join(import.meta.dir, "../src/renderer/index.html"), "utf8"))
                .replace('<script type="module" src="./app/main.tsx"></script>', `${styles}<script type="module" src="./react-picture-lightbox.js"></script>`)
            await writeFile(join(directory, "index.html"), html)

            let env = { ...process.env }
            delete env.ELECTRON_RUN_AS_NODE
            let errors = ""
            let code = await new Promise<number | null>((done, reject) => {
                let child = spawn(electron as unknown as string, [join(import.meta.dir, "fixtures/picture-lightbox-electron.cjs"), directory], {
                    env,
                    windowsHide: true,
                    stdio: ["ignore", "ignore", "pipe"],
                    timeout: 30_000,
                })
                child.stderr.on("data", chunk => errors += chunk)
                child.on("error", reject)
                child.on("close", done)
            })
            let result = JSON.parse(await readFile(join(directory, "result.json"), "utf8").catch(() => errors))

            expect(code, errors).toBe(0)
            expect(result.error, result.text).toBeUndefined()
            expect(result.messages.filter((message: string) => /content security policy|refused/i.test(message))).toEqual([])
            let [width, height] = result.window as [number, number]
            let { drawn, small, fit, at, actual, again } = result

            // In its document, a picture's button is its picture, drawn no wider than the document.
            expect(drawn.button).toBe(drawn.picture)
            expect(drawn.picture).toBeLessThanOrEqual(drawn.room)

            // A picture the window has room for shows every pixel, in the middle of the window, and isn't pressed.
            expect(small.picture.slice(2)).toEqual([120, 80])
            expect(small.picture[0] + 60).toBeWithin(width / 2 - 1, width / 2 + 2)
            expect(small).toMatchObject({ zoom: null, cursor: "default" })

            // A larger one is fitted to the window less 24px on each side, keeping its shape.
            let fitted = Math.round((height - 48) * 4 / 3)
            expect(fit.picture).toEqual([Math.round((width - fitted) / 2), 24, fitted, height - 48])
            expect(fit.modal).toEqual(fit.picture)
            expect(fit).toMatchObject({ zoom: "fit", cursor: "zoom-in", scroll: [0, 0] })

            // Pressed, it shows every pixel in a lightbox as large as the window allows, with the place pressed still
            // under the pointer. Its sides leave room for the buttons that step through the set.
            expect(actual.modal).toEqual([64, 24, width - 128, height - 48])
            expect(actual.picture.slice(2)).toEqual([2400, 1800])
            expect(actual).toMatchObject({ zoom: "actual", cursor: "zoom-out" })
            expect(actual.picture[0] + 2400 / 4).toBeWithin(at[0] - 2, at[0] + 3)
            expect(actual.picture[1] + 1800 / 4).toBeWithin(at[1] - 2, at[1] + 3)
            expect(again).toEqual(fit)

            // From every pixel of the large picture, the arrow keys go round the set: the small one at its size, the large
            // one fitted again, and back.
            expect(result.stepped).toEqual([{ ...small, label: "Small enlarged" }, { ...fit, label: "Large enlarged" }, { ...small, label: "Small enlarged" }])

            // The buttons that step sit at the window's sides, halfway down, clear of the largest lightbox, and stay there
            // whatever the picture's size.
            expect(fit.steps).toEqual([[12, height / 2 - 20, 40, 40], [width - 52, height / 2 - 20, 40, 40]])
            expect([small.steps, actual.steps]).toEqual([fit.steps, fit.steps])
            expect(result.pressed).toEqual(["Small enlarged", "Large enlarged", "Small enlarged"])

            // Keys, presses, and the wheel in the lightbox stay in it, so whatever drew the picture doesn't act on them.
            expect(result.heard).toEqual([])
        } finally {
            if (!resolve(directory).startsWith(resolve(tmpdir()) + sep))
                throw new Error("Invalid test path")
            await rm(directory, { recursive: true, force: true })
        }
    },
    45_000,
)
