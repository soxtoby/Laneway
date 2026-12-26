// Mounts the React audio diff under the production CSP; react-audio-diff-electron.test.ts reads the result.
import "../../src/renderer/ui/kit/theme.css"
import "../../src/renderer/ui/kit/utilities.css"
import "../../src/renderer/ui/theme.css"
import "../../src/renderer/app/page.css"
import "../../src/renderer/app/laneway.css"
import "../../src/renderer/diffs/diff-view.css"
import type { FileDiffPage, FileImagePage } from "@laneway/shared"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { AudioDiff } from "../../src/renderer/diffs/audio-diff"

let page: FileDiffPage = {
    source: { kind: "commit", objectId: "a".repeat(40) },
    file: { path: "sounds/chime.wav", status: "modified", staged: false, unstaged: false, untracked: false, ignored: false, conflicted: false },
    view: "combined",
    version: "1",
    lines: [],
    summary: ["Binary content changed."],
    selectable: false,
}
let root = createRoot(document.getElementById("app")!)
Object.assign(window, { audioDiffChecks: checks })

async function checks() {
    let release!: () => void
    let held = new Promise<void>(done => release = done)
    show("changed", async () => {
        await held
        return versions(tone(1), tone(2))
    })
    let reading = diffHeight()
    release()
    await until(() => players().length == 2 && players().every(player => player.readyState >= player.HAVE_METADATA))
    let loaded = diffHeight()
    let captions = [...document.querySelectorAll("figcaption")].map(caption => caption.textContent)

    let shown = players()
    await Promise.all(shown.map(player => player.play()))
    await until(() => shown.every(player => player.currentTime > 0))
    let described = shown.map(player => ({
        label: player.getAttribute("aria-label"),
        controls: player.controls,
        duration: player.duration,
        played: player.currentTime > 0,
    }))
    flushSync(() => root.render(<></>))
    let playingOnceRemoved = shown.some(player => !player.paused)

    show("undecodable", async () => versions(undefined, new TextEncoder().encode("not a sound")))
    await until(() => document.querySelector(".audio-unavailable") != null)
    let undecodable = [...document.querySelectorAll(".audio-unavailable")].map(message => message.textContent)

    return { players: described, captions, height: { reading, loaded }, playingOnceRemoved, undecodable }
}

function show(key: string, read: () => Promise<FileImagePage>) {
    flushSync(() => root.render(<AudioDiff key={key} page={page} read={read} />))
}

function versions(old: Uint8Array | undefined, current: Uint8Array): FileImagePage {
    let content = (bytes: Uint8Array) => ({ state: "ready" as const, bytes, size: bytes.length })
    return { source: page.source, file: page.file, view: page.view, version: page.version, old: old && content(old), new: content(current) }
}

function players() {
    return [...document.querySelectorAll("audio")]
}

function diffHeight() {
    return document.querySelector(".audio-diff")!.getBoundingClientRect().height
}

async function until(condition: () => boolean) {
    for (let attempt = 0; attempt < 200 && !condition(); attempt++)
        await new Promise(done => setTimeout(done, 25))
    if (!condition())
        throw new Error(`Timed out. Rendered: ${document.body.innerHTML}`)
}

/** A WAV file of a 440 Hz tone: 8-bit mono at 8 kHz, after its 44-byte header. */
function tone(seconds: number) {
    let sampleRate = 8000
    let sampleCount = seconds * sampleRate
    let bytes = new Uint8Array(44 + sampleCount)
    let header = new DataView(bytes.buffer)
    let write = (offset: number, text: string) => bytes.set(new TextEncoder().encode(text), offset)
    write(0, "RIFF")
    header.setUint32(4, 36 + sampleCount, true)
    write(8, "WAVEfmt ")
    header.setUint32(16, 16, true)
    header.setUint16(20, 1, true)
    header.setUint16(22, 1, true)
    header.setUint32(24, sampleRate, true)
    header.setUint32(28, sampleRate, true)
    header.setUint16(32, 1, true)
    header.setUint16(34, 8, true)
    write(36, "data")
    header.setUint32(40, sampleCount, true)
    bytes.set(Array.from({ length: sampleCount }, (_, index) => 128 + 60 * Math.sin(2 * Math.PI * 440 * index / sampleRate)), 44)
    return bytes
}
