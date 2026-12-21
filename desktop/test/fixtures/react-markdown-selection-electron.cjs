let { app } = require("electron")
let { writeFileSync } = require("node:fs")
let { join } = require("node:path")
let { pathToFileURL } = require("node:url")

// Opens guide.md's rendered diff in the built app's diff column and drags across it with the window's own pointer
// input, unified and then side by side, reporting what each drag selected, then clicks the summary of a folded section
// in notes.md; react-markdown-selection-electron.test.ts checks the report.
let [directory, productionMain] = process.argv.slice(2)
app.setPath("userData", join(directory, "profile"))
// The diffs draw, and pointer moves arrive, on animation frames, which a hidden window would hold.
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows")
app.commandLine.appendSwitch("disable-renderer-backgrounding")
app.on("browser-window-created", (_event, window) => {
    window.hide()
    window.webContents.setBackgroundThrottling(false)
    window.webContents.once("did-finish-load", async () => {
        try {
            let page = script => window.webContents.executeJavaScript(script)
            let pause = ms => new Promise(resolve => setTimeout(resolve, ms))
            let failure = await page(`(async () => {
                const wait = async (predicate, what) => {
                    for (let i = 0; i < 300; i++) {
                        const result = predicate();
                        if (result) return result;
                        await new Promise(resolve => setTimeout(resolve, 50));
                    }
                    throw new Error('Timed out waiting for ' + what + ': ' + document.body.innerText.slice(0, 500));
                };
                (await wait(() => document.querySelector('[aria-label="Open guide.md in diff column"]'), 'the row of guide.md')).click();
                await wait(() => document.querySelector('.diff-column .markdown-diff [data-diff]'), 'the rendered diff of guide.md');
                await wait(() => [...document.querySelectorAll('.diff-column .markdown-cell')].some(cell => cell.textContent.includes('Notes paragraph')), 'the rendered diff of notes.md');
                const svg = await wait(() => document.querySelector('.diff-column [aria-label="Mermaid diagram"]'), 'Mermaid diagram');
                const node = svg.querySelector('[data-id="A"]');
                const code = svg.closest('.markdown-cell').querySelector('pre');
                if (svg.querySelector('[data-id="Old"]') || !code?.textContent.includes('A-->Old') || !code.textContent.includes('A-->|new|B-->C'))
                    throw new Error('Expected the new diagram and both versions of the source');
                const edge = svg.querySelector('.edge[data-from="A"]');
                if (getComputedStyle(edge).strokeWidth != '1.6px' || getComputedStyle(svg.querySelector('.edge-label rect')).stroke != 'none')
                    throw new Error('Expected a compact arrow and borderless label');
                node.focus({ preventScroll: true });
                if (!svg.getBoundingClientRect().width || !edge.classList.contains('active') || getComputedStyle(svg.querySelector('[data-id="C"]')).opacity != '0.3')
                    throw new Error('Expected focus to trace A to B and dim C');
                if (matchMedia('(prefers-reduced-motion: no-preference)').matches && !edge.getAnimations().length)
                    throw new Error('Expected animated flow');
                node.blur();
                if (edge.classList.contains('active') || svg.querySelector('style, [style], a, script'))
                    throw new Error('Expected an inactive diagram without embedded styles or links');
                const patches = await wait(() => {
                    const blocks = document.querySelectorAll('.diff-column code.language-diff');
                    return blocks.length == 2 && [...blocks].every(block => block.querySelector('[data-patch="addition"] [style]')) && blocks;
                }, 'syntax highlighting from the patch path and fence hint');
                const patch = patches[0];
                getSelection().selectAllChildren(patch);
                const selected = getSelection().toString();
                getSelection().removeAllRanges();
                if (selected.trimEnd() !== patch.textContent.trimEnd())
                    throw new Error('Patch selection changed: ' + JSON.stringify(selected));
                if (patch.textContent !== '--- a/app.ts\\n+++ b/app.ts\\n@@ -1 +1 @@\\n-const a = 1\\n+const a = 2\\n')
                    throw new Error('Patch text changed during highlighting');
                const background = kind => getComputedStyle(patch.querySelector('[data-patch="' + kind + '"]')).backgroundColor;
                if (patch.querySelectorAll('[data-patch="header"]').length != 2 || background('addition') == background('deletion'))
                    throw new Error('Expected file headers and distinct line colours');
            })().catch(String)`)
            if (failure)
                throw new Error(failure)

            // The point just inside the start or end of the text of the first rendered block on `side` holding `text`.
            let point = (text, edge, side) =>
                page(`(() => {
                    const cell = [...document.querySelectorAll('.diff-column .markdown-cell')]
                        .find(cell => cell.textContent.includes(${JSON.stringify(text)}) && (${JSON.stringify(side ?? "")} == '' || cell.dataset.side == ${JSON.stringify(side ?? "")}));
                    const range = document.createRange();
                    range.selectNodeContents(cell);
                    const rects = [...range.getClientRects()].filter(rect => rect.width > 0);
                    const rect = ${JSON.stringify(edge)} == 'start' ? rects[0] : rects.at(-1);
                    return { x: Math.round(${JSON.stringify(edge)} == 'start' ? rect.left + 2 : rect.right - 2), y: Math.round(rect.top + rect.height / 2) };
                })()`)
            // Presses at one point, moves to the other in steps, releases, and returns what the drag selected.
            let drag = async (from, to) => {
                let send = event => window.webContents.sendInputEvent(event)
                send({ type: "mouseMove", x: from.x, y: from.y })
                send({ type: "mouseDown", x: from.x, y: from.y, button: "left", clickCount: 1 })
                for (let step = 1; step <= 8; step++) {
                    let x = Math.round(from.x + (to.x - from.x) * step / 8)
                    let y = Math.round(from.y + (to.y - from.y) * step / 8)
                    send({ type: "mouseMove", x, y, button: "left", modifiers: ["leftButtonDown"] })
                    await pause(30)
                }
                send({ type: "mouseUp", x: to.x, y: to.y, button: "left", clickCount: 1 })
                await pause(100)
                return page("getSelection().toString()")
            }
            let across = async (start, end) => drag(await point(...start), await point(...end))

            let unified = await across(["First kept", "start"], ["Last kept", "end"])
            // A press inside the last selection would drag it, so this drag starts with none.
            await page("getSelection().removeAllRanges()")
            let intoNextFile = await across(["First kept", "start"], ["Notes paragraph", "end"])
            await page(`(async () => {
                document.querySelector('.diff-column [data-diff-path="guide.md"] [aria-label="Side by side"]').click();
                for (let i = 0; i < 100 && document.querySelector('.diff-column .markdown-diff')?.dataset.layout != 'split'; i++)
                    await new Promise(resolve => setTimeout(resolve, 50));
            })()`)
            let old = await across(["First kept", "start", "deletions"], ["Last kept", "end", "deletions"])
            // Pressed straight after, the new side's blocks sit inside the old side's selection in the page.
            let newAfterOld = await across(["First kept", "start", "additions"], ["Last kept", "end", "additions"])
            let oldIntoNew = await across(["First kept", "start", "deletions"], ["Last kept", "end", "additions"])
            await page("getSelection().removeAllRanges()")
            let folded = "document.querySelector('.diff-column .markdown-cell details')"
            let summary = await page(`(() => {
                const summary = ${folded}.querySelector('summary');
                summary.scrollIntoView({ block: 'center' });
                const rect = summary.getBoundingClientRect();
                return { open: ${folded}.open, x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
            })()`)
            window.webContents.sendInputEvent({ type: "mouseMove", x: summary.x, y: summary.y })
            window.webContents.sendInputEvent({ type: "mouseDown", x: summary.x, y: summary.y, button: "left", clickCount: 1 })
            window.webContents.sendInputEvent({ type: "mouseUp", x: summary.x, y: summary.y, button: "left", clickCount: 1 })
            await pause(100)
            let section = { startsFolded: !summary.open, opensOnClick: await page(`${folded}.open`) }
            writeFileSync(join(directory, "result.json"), JSON.stringify({ unified, intoNextFile, old, newAfterOld, oldIntoNew, section }))
            app.quit()
        } catch (error) {
            writeFileSync(join(directory, "result.json"), JSON.stringify({ error: String(error) }))
            app.exit(1)
        }
    })
})
import(pathToFileURL(productionMain).href).catch(error => {
    console.error(error)
    app.exit(1)
})
