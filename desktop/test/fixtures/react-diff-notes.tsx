// Mounts a long diff's lines with rows under two of them, one of which can grow as a folded comment does when it opens;
// react-diff-notes-electron.test.ts reads the result.
import "../../src/renderer/ui/kit/theme.css"
import "../../src/renderer/ui/kit/utilities.css"
import "../../src/renderer/ui/theme.css"
import "../../src/renderer/app/page.css"
import "../../src/renderer/app/laneway.css"
import "../../src/renderer/diffs/diff-view.css"
import type { DiffLayout, DiffLine, FileDiffPage } from "@laneway/shared"
import { createRoot } from "react-dom/client"
import { DiffLines } from "../../src/renderer/diffs/diff-lines"

// 400 lines in one hunk: line 100 is replaced, and line 60 is far wider than the view.
let lines: DiffLine[] = [{ id: 0, kind: "hunk", text: "@@ -1,400 +1,400 @@", hunk: 0 }]
for (let line = 1; line <= 400; line++) {
    let text = line == 60 ? `line 60 ${"is long ".repeat(60)}` : `line ${line}`
    if (line == 100) {
        lines.push({ id: lines.length, kind: "deletion", text: "line 100 as it was", oldLine: line, hunk: 0 })
        lines.push({ id: lines.length, kind: "addition", text, newLine: line, hunk: 0 })
    } else {
        lines.push({ id: lines.length, kind: "context", text, oldLine: line, newLine: line, hunk: 0 })
    }
}
let page: FileDiffPage = {
    source: { kind: "commit", objectId: "a".repeat(40) },
    file: { path: "notes.txt", status: "modified", staged: false, unstaged: false, untracked: false, ignored: false, conflicted: false },
    view: "combined",
    version: "0",
    lines,
    summary: [],
    selectable: false,
}
let root = createRoot(document.getElementById("app")!)
let layout: DiffLayout = "unified"
let noteHeight = 24
// What the browser reports to the window, such as a ResizeObserver loop that couldn't settle.
let errors: string[] = []
window.addEventListener("error", event => errors.push(event.message))
Object.assign(window, { diffNotesChecks: checks })

function render() {
    root.render(
        <div className="fixture-scroller" style={{ height: 500, width: 700, overflowY: "auto" }}>
            <DiffLines
                page={page}
                layout={layout}
                wrap={false}
                showWhitespace={false}
                selected={[]}
                select={() => {}}
                annotations={[{
                    side: "additions",
                    lineNumber: 40,
                    content: <div className="fixture-note" style={{ height: noteHeight }}>A note on line 40</div>,
                }, { side: "deletions", lineNumber: 100, content: <div style={{ height: 24 }}>A note on old line 100</div> }]}
            />
        </div>,
    )
}

let scroller = () => document.querySelector<HTMLElement>(".fixture-scroller")!
let host = () => document.querySelector<HTMLElement>(".pierre-diff")!
let rows = (line: number) => [...host().shadowRoot!.querySelectorAll<HTMLElement>(`[data-line="${line}"][data-line-type]:not([data-line-type*="deletion"])`)]
// How far below the top of the diff each pane draws a line of the new file, and how tall the diff is.
let place = (line: number) => ({
    tops: rows(line).map(row => Math.round(row.getBoundingClientRect().top - host().getBoundingClientRect().top)),
    height: Math.round(host().getBoundingClientRect().height),
})
let note = () => {
    let rect = document.querySelector(".fixture-note")!.getBoundingClientRect()
    return { left: Math.round(rect.left), width: Math.round(rect.width) }
}

// Scrolls a line to the top of the view as a reader would, in steps, so the lines on the way are drawn as it nears.
async function bring(line: number) {
    for (let step = 0; step < 60; step++) {
        let row = rows(line)[0]
        let drawn = [...host().shadowRoot!.querySelectorAll<HTMLElement>("[data-line][data-line-type]")]
        let by = row ? row.getBoundingClientRect().top - scroller().getBoundingClientRect().top : Number(drawn[0]?.dataset.line) > line ? -400 : 400
        if (Math.abs(by) < 1)
            return
        scroller().scrollTop += by
        await settled(3)
    }
    throw new Error(`Line ${line} never reached the top of the view`)
}

// A line below a note keeps its place in the diff whether the lines drawn start above the note or past it, once the
// note has grown, in each layout, and goes back to where it was once the note shrinks again.
async function moves() {
    scroller().scrollTop = 0
    await settled()
    let folded = place(60)
    noteHeight = 300
    render()
    await settled()
    let grown = place(60)
    await bring(200)
    let past = place(200)
    await bring(1)
    let back = place(60)
    noteHeight = 24
    render()
    await settled()
    return { folded, grown, past, back, shrunk: place(60) }
}

// A note that grows while it's out of the drawn lines, as a comment opened from elsewhere does, is found taller than
// it counted once the view scrolls up into it. The lines in view then move by as much as the view scrolled, and no more.
async function scrollInto() {
    await bring(200)
    noteHeight = 300
    render()
    await settled()
    let view = scroller().getBoundingClientRect().top
    let jumps: number[] = []
    let steps = 0
    for (; scroller().scrollTop > 0 && steps < 80; steps++) {
        let line = [...host().shadowRoot!.querySelectorAll<HTMLElement>("[data-line][data-line-type]")].find(row =>
            row.getBoundingClientRect().top - view > 200
        )!
        let key = line.dataset.line!
        let before = line.getBoundingClientRect().top
        scroller().scrollTop -= 100
        await settled(3)
        let moved = (rows(Number(key))[0]?.getBoundingClientRect().top ?? NaN) - before
        if (!(Math.abs(moved - 100) <= 1) && scroller().scrollTop > 0)
            jumps.push(Math.round(moved))
    }
    noteHeight = 24
    render()
    await settled()
    return { steps, jumps }
}

async function checks() {
    render()
    await settled()
    let unified = await moves()
    let into = await scrollInto()

    // Lines scroll sideways, where a note is as wide as the view shows, and stays put as the lines scroll.
    let still = note()
    let bar = document.querySelector<HTMLElement>(".diff-scrollbar")!
    bar.scrollLeft = 300
    await settled()
    let sideways = { scrolled: Math.round(bar.scrollLeft), still, after: note(), view: scroller().clientWidth }

    layout = "split"
    noteHeight = 24
    render()
    await settled()
    let split = await moves()
    let panes = [...host().shadowRoot!.querySelectorAll<HTMLElement>("[data-line-annotation]")].map(row => Math.round(row.getBoundingClientRect().height))
    return { unified, into, sideways, split, panes, errors }
}

async function settled(rounds = 10) {
    for (let round = 0; round < rounds; round++)
        await new Promise(resolve => setTimeout(resolve, 30))
}
