let { app } = require("electron")
let { writeFileSync } = require("node:fs")
let { join } = require("node:path")
let { pathToFileURL } = require("node:url")

// Opens the diff column on the built app's Working Changes, scrolls until the lower file's toolbar pins over its
// lines, and switches its layout to side by side and back, reporting where the line under the toolbar went each time;
// react-diff-layout-electron.test.ts checks the report.
let [directory, productionMain] = process.argv.slice(2)
app.setPath("userData", join(directory, "profile"))
// The diffs draw on animation frames, which a hidden window would hold.
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows")
app.commandLine.appendSwitch("disable-renderer-backgrounding")
app.on("browser-window-created", (_event, window) => {
    window.hide()
    window.webContents.setBackgroundThrottling(false)
    window.webContents.once("did-finish-load", async () => {
        try {
            let result = await window.webContents.executeJavaScript(`(async () => {
                const wait = async (predicate, what) => {
                    for (let i = 0; i < 300; i++) {
                        const result = predicate();
                        if (result) return result;
                        await new Promise(resolve => setTimeout(resolve, 50));
                    }
                    throw new Error('Timed out waiting for ' + what + ': ' + document.body.innerText.slice(0, 500));
                };
                const frames = async count => {
                    for (let i = 0; i < count; i++)
                        await new Promise(resolve => requestAnimationFrame(resolve));
                };
                const row = name => document.querySelector('[aria-label="Working Changes"] .file-row[aria-label="' + name + '"]');
                const file = name => [...document.querySelectorAll('.diff-column [data-diff-path]')].find(section => section.dataset.diffPath == name);
                const lines = name => [...(file(name)?.querySelector('.pierre-diff')?.shadowRoot?.querySelectorAll('[data-line][data-line-index]') ?? [])];
                // A line's index is its row in the unified layout, then in the side by side one.
                const half = (line, split) => line.dataset.lineIndex.split(',')[split ? 1 : 0];
                const find = (name, index, split) => lines(name).find(line => half(line, split) == index.split(',')[split ? 1 : 0]);

                // The row of above.ts opens the diff column at the top of its files.
                (await wait(() => row('above.ts'), "the row of above.ts")).querySelector('[aria-label="Open above.ts in diff column"]').click();
                const body = await wait(() => document.querySelector('.diff-column-files'), 'the diff column');
                await wait(() => lines('above.ts').length, "the diff of above.ts");
                // Scrolled as the user scrolls it, the column stops holding the chosen file at its top.
                body.dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
                // The column draws only the diffs near the view, so it scrolls until it draws that of below.ts.
                for (let i = 0; i < 100 && !lines('below.ts').length; i++) {
                    body.scrollTop += 1000;
                    await frames(2);
                }
                const header = () => file('below.ts').querySelector('.diff-toolbar').getBoundingClientRect();

                // An addition sharing its side by side row with a deletion goes under the pinned toolbar, so switching back
                // has to return to the addition rather than to its row's deletion. A diff draws its lines once it nears
                // the view, after the column scrolls.
                const additions = await wait(() => {
                    const drawn = lines('below.ts').filter(line => line.dataset.lineType == 'change-addition');
                    return drawn.length > 8 && drawn;
                }, 'the additions of below.ts');
                const index = additions[8].dataset.lineIndex;
                const held = () => wait(() => find('below.ts', index, false), 'the held line');
                for (let i = 0; i < 4; i++) {
                    body.scrollTop += (await held()).getBoundingClientRect().top - header().bottom;
                    await frames(4);
                }
                const top = (await held()).getBoundingClientRect().top;

                // Switches the layout with the Side by side toggle on the toolbar of below.ts, and reports how far the
                // line with this index moved.
                const place = async (split, index, top) => {
                    file('below.ts').querySelector('[aria-label="Side by side"]').click();
                    await frames(30);
                    const line = find('below.ts', index, split);
                    return line ? Math.round(line.getBoundingClientRect().top - top) : 'not drawn';
                };
                const pinned = {
                    under: Math.round(top - header().bottom),
                    split: await place(true, index, top),
                    unified: await place(false, index, top),
                };

                // Partway down the view, under the diff of above.ts, the toolbar stays put with its first line.
                body.scrollTop += file('below.ts').getBoundingClientRect().top - body.getBoundingClientRect().top - 300;
                await frames(4);
                const first = await wait(() => lines('below.ts')[0], 'the first line of below.ts');
                const firstIndex = first.dataset.lineIndex;
                const firstTop = first.getBoundingClientRect().top;
                const partway = {
                    split: await place(true, firstIndex, firstTop),
                    unified: await place(false, firstIndex, firstTop),
                };
                // Both widgets leave the lines in place. Find stays with the column; Go to line follows its file's
                // toolbar, including when that toolbar reaches the top of the view and sticks there.
                const navigation = [];
                for (const key of ['f', 'g']) {
                    const before = body.getBoundingClientRect();
                    const scrollTop = body.scrollTop;
                    const lineTop = find('below.ts', firstIndex, false).getBoundingClientRect().top;
                    file('below.ts').querySelector('.pierre-diff').focus({ preventScroll: true });
                    document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true, cancelable: true }));
                    const widget = await wait(() => document.querySelector('.diff-navigation'), 'navigation widget');
                    await frames(4);
                    const after = body.getBoundingClientRect();
                    const floating = widget.getBoundingClientRect();
                    const stable = before.top == after.top && before.height == after.height && body.scrollTop == scrollTop
                        && find('below.ts', firstIndex, false).getBoundingClientRect().top == lineTop;
                    const inside = floating.left >= after.left && floating.right <= after.right && floating.top >= after.top;
                    const above = widget.contains(document.elementFromPoint(floating.left + 4, floating.top + 4));
                    const offset = floating.top - header().bottom;
                    body.scrollTop -= 100;
                    await frames(4);
                    let pinned = key == 'f' ? widget.getBoundingClientRect().top == floating.top
                        : widget.getBoundingClientRect().top - header().bottom == offset && widget.closest('[data-diff-path]') == file('below.ts');
                    if (key == 'g') {
                        body.scrollTop += 700;
                        await frames(4);
                        pinned = pinned && widget.getBoundingClientRect().top - header().bottom == offset
                            && header().top == body.getBoundingClientRect().top;
                    }
                    widget.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
                    await frames(4);
                    navigation.push({ stable, inside, above, pinned, closed: !document.querySelector('.diff-navigation') });
                }
                file('above.ts').querySelector('.pierre-diff').focus({ preventScroll: true });
                document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }));
                const search = await wait(() => document.querySelector('input[aria-label="Find in diffs"]'), 'search input');
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(search, 'value_');
                search.dispatchEvent(new Event('input', { bubbles: true }));
                await wait(() => /^1 of /.test(document.querySelector('.diff-match-count').textContent), 'first match');
                const widths = [search.getBoundingClientRect().width];
                for (let step = 0; step < 9; step++) {
                    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
                    await frames(2);
                    widths.push(search.getBoundingClientRect().width);
                }
                const stableInput = widths.every(width => width == widths[0]) && /^10 of /.test(document.querySelector('.diff-match-count').textContent);
                search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
                await frames(2);
                body.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true }));
                const input = await wait(() => document.querySelector('input[aria-label="Find in diffs"]'), 'search input');
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'formatted phrase');
                input.dispatchEvent(new Event('input', { bubbles: true }));
                await wait(() => file('guide.md')?.querySelector('mark[data-current]'), 'rendered Markdown match');
                await frames(8);
                const marks = [...file('guide.md').querySelectorAll('mark[data-current]')];
                const match = marks[0].getBoundingClientRect();
                const viewport = body.getBoundingClientRect();
                const markdown = {
                    text: marks.map(mark => mark.textContent).join(''),
                    visible: match.top >= viewport.top && match.bottom <= viewport.bottom,
                    rendered: !!file('guide.md').querySelector('.markdown-diff'),
                };
                // Go to line from a rendered match uses source line numbers, not the rendered block's index.
                input.dispatchEvent(new KeyboardEvent('keydown', { key: 'g', ctrlKey: true, bubbles: true, cancelable: true }));
                const lineInput = await wait(() => document.querySelector('input[aria-label="Line number"]'), 'line input');
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(lineInput, '1');
                lineInput.dispatchEvent(new Event('input', { bubbles: true }));
                await frames(2);
                lineInput.closest('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
                await wait(() => file('guide.md').querySelector('.pierre-diff')?.shadowRoot?.querySelector('[data-line="1"][data-revealed]'), 'source line');
                markdown.sourceLine = true;
                // The outer three headers are outside Git's hunk. Scroll well past the first window of drawn lines,
                // then jump from a deleted line to the unchanged method in unified context.
                const section = file('blocks.ts');
                const code = section.querySelector('.pierre-diff');
                const buttons = () => [...code.shadowRoot.querySelectorAll('.block-headers button')];
                const blockTop = () => section.querySelector('.diff-toolbar').getBoundingClientRect().bottom;
                const pinnedLine = button => button.firstElementChild.shadowRoot.querySelector('[data-line]');
                const appearance = line => {
                    const pane = line.closest('[data-code]');
                    const number = pane.querySelector('[data-column-number="' + line.dataset.line + '"][data-line-type="' + line.dataset.lineType + '"]');
                    const style = element => {
                        const css = getComputedStyle(element);
                        const rect = element.getBoundingClientRect();
                        return [rect.left, rect.top, css.font, css.color, css.backgroundColor, css.paddingLeft];
                    };
                    return JSON.stringify([style(number), style(line), ...[...line.querySelectorAll('span')].map(style)]);
                };
                const scrollInside = async () => {
                    body.scrollTop += code.getBoundingClientRect().top - body.getBoundingClientRect().top + 110 * 24;
                    await frames(8);
                };
                await scrollInside();
                await wait(() => buttons().length == 4, 'sticky class, method and conditions');
                const blocks = {
                    unified: buttons().map(button => pinnedLine(button).textContent.trimEnd()),
                    pinned: buttons().every((button, index) => {
                        const rect = button.getBoundingClientRect();
                        return rect.top == blockTop() + index * 24 && code.shadowRoot.elementFromPoint(rect.left + 40, rect.top + 12) == button;
                    }),
                    folded: !lines('blocks.ts').some(line => line.dataset.line == '2'),
                };
                const toggle = () => section.querySelector('[aria-label="Side by side"]').click();
                toggle();
                await frames(30);
                await scrollInside();
                await wait(() => buttons().length == 8, 'headers on both sides');
                blocks.split = [buttons()[3], buttons()[7]].map(button => pinnedLine(button).textContent.trim());
                const changedTop = buttons()[7].getBoundingClientRect().top;
                const changedStyle = appearance(pinnedLine(buttons()[7]));
                buttons()[7].click();
                await frames(8);
                const added = await wait(() => lines('blocks.ts').find(line => line.textContent.trim() == 'if (after) {'), 'new condition');
                blocks.changed = added.getBoundingClientRect().top == changedTop && !buttons().some(button => button.dataset.blockLine == '16');
                blocks.changedStyle = appearance(added) == changedStyle;
                code.shadowRoot.querySelector('[aria-label="Select addition line 16"]').click();
                await frames(4);
                const selected = appearance(lines('blocks.ts').find(line => line.textContent.trim() == 'if (after) {'));
                const before = body.scrollTop;
                body.scrollTop++;
                await frames(4);
                const selectedHeader = buttons().find(button => button.ariaLabel.includes('new line 16:'));
                blocks.selectedStyle = selected != changedStyle && appearance(pinnedLine(selectedHeader)) == selected;
                selectedHeader.click();
                await frames(4);
                blocks.singlePixel = body.scrollTop == before;
                toggle();
                await frames(30);
                await scrollInside();
                await wait(() => buttons()[1]?.ariaLabel.includes('old line 2'), 'method over deletions');
                const methodTop = buttons()[1].getBoundingClientRect().top;
                const methodStyle = appearance(pinnedLine(buttons()[1]));
                buttons()[1].click();
                await frames(8);
                const method = await wait(() => lines('blocks.ts').find(line => line.dataset.line == '2'), 'expanded method');
                blocks.jumped = method.getBoundingClientRect().top == methodTop && !buttons().some(button => button.dataset.blockLine == '2');
                blocks.methodStyle = appearance(method) == methodStyle;
                return { pinned, partway, navigation, markdown, stableInput, blocks };
            })()`)
            writeFileSync(join(directory, "result.json"), JSON.stringify(result))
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
