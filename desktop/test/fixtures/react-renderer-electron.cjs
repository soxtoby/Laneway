let { app } = require("electron")
let { writeFileSync } = require("node:fs")
let { join } = require("node:path")
let { pathToFileURL } = require("node:url")

// Loads the built app's React page and measures it in light and dark; react-renderer-styles.test.ts
// checks the measurements.
let [directory, productionMain] = process.argv.slice(2)
let problems = []
app.setPath("userData", join(directory, "profile"))
app.on("browser-window-created", (_event, window) => {
    window.hide()
    // React Aria opens popovers and restores focus on animation frames, which a hidden window would hold.
    window.webContents.setBackgroundThrottling(false)
    window.webContents.on("console-message", event => {
        if (event.level == "warning" || event.level == "error")
            problems.push(event.message)
    })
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
                const hex = color => {
                    const canvas = document.createElement('canvas');
                    canvas.width = canvas.height = 1;
                    const context = canvas.getContext('2d');
                    context.fillStyle = color;
                    context.fillRect(0, 0, 1, 1);
                    return '#' + [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)].map(value => value.toString(16).padStart(2, '0')).join('');
                };
                const background = selector => hex(getComputedStyle(document.querySelector(selector)).backgroundColor);
                const height = selector => document.querySelector(selector).getBoundingClientRect().height;
                const fileRow = '[aria-label="Working Changes"] [role=row]';
                const commitRow = '.commit-trail .commit-row';
                const repositoryRow = '[aria-label="Open repositories"] [role=row]';
                const colors = () => ({
                    body: background('body'),
                    header: background('header'),
                    panel: background('.repository-panel'),
                    // Disabled accent buttons keep the kit's grey.
                    accent: background('.button-base[data-variant="accent"]:not([data-disabled])'),
                });

                await wait(() => document.querySelector(fileRow) && document.querySelector(commitRow), 'the column');
                await wait(() => document.querySelector('.button-base[data-variant="accent"]:not([data-disabled])'), 'an enabled accent button');
                await wait(() => document.getAnimations().length == 0, 'the enabled button to settle');
                const light = colors();
                const geometry = { header: height('header'), fileRow: height(fileRow), commitRow: height(commitRow), collapsedRepositoryRow: height(repositoryRow) };
                // Long commit subjects and stash messages ellipsize instead of widening the column's content.
                const columnBody = document.querySelector('.column-body');
                await wait(() => document.querySelector('.branch-stash'), 'the stash');
                const fits = { column: columnBody.scrollWidth <= columnBody.clientWidth };
                // A long folder gives way, leaving the file's name whole.
                const deep = [...document.querySelectorAll(fileRow)].find(row => row.textContent.includes('named-file.txt'));
                const name = deep.querySelector('.file-name'), folder = deep.querySelector('.file-directory');
                fits.fileName = name.scrollWidth <= name.clientWidth && folder.scrollWidth > folder.clientWidth;
                // Opening the panel leaves its rows where they were.
                const rowTop = document.querySelector(repositoryRow).getBoundingClientRect().top;
                const countFits = () => {
                    const toggle = document.querySelector('button[aria-label="Show 1 snoozed repository"]');
                    const badge = toggle.querySelector('.snoozed-count');
                    const box = toggle.getBoundingClientRect();
                    const icon = toggle.querySelector('svg').getBoundingClientRect();
                    const count = badge.getBoundingClientRect();
                    return badge.textContent == '1' && count.width >= 16 && icon.left >= box.left && icon.right < count.left && count.right <= box.right;
                };
                fits.snoozedCount = countFits();
                document.querySelector('button[aria-label="Expand repository sidebar"]').click();
                await wait(() => document.querySelector('button[aria-label="Collapse repository sidebar"]'), 'the expanded panel');
                await wait(() => document.getAnimations().length == 0, 'the panel to open');
                geometry.repositoryRow = height(repositoryRow);
                fits.panelRowsSteady = document.querySelector(repositoryRow).getBoundingClientRect().top == rowTop;
                fits.snoozedCount &&= countFits();
                // A long rail must leave room for a single snoozed row.
                const snoozed = document.querySelector('button[aria-label="Show 1 snoozed repository"]');
                snoozed.click();
                const group = await wait(() => document.querySelector('[aria-label="Snoozed repositories"]'), 'the snoozed list');
                const asleep = group.querySelector('[role=row]').getBoundingClientRect();
                fits.snoozed = asleep.height == 40 && asleep.bottom <= group.getBoundingClientRect().bottom;
                snoozed.click();

                const row = document.querySelector(fileRow);
                const rect = row.getBoundingClientRect();
                row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: rect.x + 20, clientY: rect.y + 10 }));
                const menu = await wait(() => document.querySelector('[role=menu]'), 'the context menu');
                await wait(() => document.getAnimations().length == 0, 'the menu to settle');
                const menuRect = menu.getBoundingClientRect();
                const contextMenu = { items: [...menu.querySelectorAll('[role=menuitem]')].map(item => item.textContent), atPointer: Math.abs(menuRect.x - rect.x - 20) <= 1 && Math.abs(menuRect.y - rect.y - 10) <= 1 };
                document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
                await wait(() => !document.querySelector('[role=menu]'), 'the context menu to close');

                // Commit stays grey, not amber, until the commit has a title.
                const compose = await wait(() => [...document.querySelectorAll('.commit-split button')].find(button => button.textContent == 'Commit…' && !button.disabled), 'the commit preview');
                compose.click();
                const commit = await wait(() => [...document.querySelectorAll('[aria-label="Working Changes"] button')].find(button => button.textContent.startsWith('Commit all changes')), 'the commit form');
                await wait(() => document.getAnimations().length == 0, 'the form to settle');
                const [red, green, blue] = hex(getComputedStyle(commit).backgroundColor).slice(1).match(/../g).map(channel => parseInt(channel, 16));
                const disabledCommit = { disabled: commit.disabled, grey: Math.max(red, green, blue) - Math.min(red, green, blue) <= 8 };
                [...document.querySelectorAll('[aria-label="Working Changes"] button')].find(button => button.textContent == 'Cancel').click();
                await wait(() => !document.querySelector('[aria-label="Commit title"]'), 'the commit form to close');

                // A dialog taller than half the window stays centred.
                document.querySelector('header button[aria-label="Settings"]').click();
                const dialog = await wait(() => document.querySelector('[role=dialog]'), 'Settings');
                // React Aria starts the overlay fade and modal zoom on the next frame. Measure tab
                // changes after the entrance, including when the dialog was found before its first paint.
                await new Promise(requestAnimationFrame);
                await new Promise(requestAnimationFrame);
                await wait(() => !dialog.closest('[data-entering]') && document.getAnimations().length == 0, 'the dialog to settle');
                const dialogRect = dialog.getBoundingClientRect();
                const settingsDialog = {
                    tabsOnLeft: dialog.querySelector('[role=tablist]').getBoundingClientRect().right <= dialog.querySelector('[role=tabpanel]').getBoundingClientRect().left,
                    tall: dialogRect.height > innerHeight / 2,
                    centred: Math.abs(dialogRect.top + dialogRect.height / 2 - innerHeight / 2) <= 1 && Math.abs(dialogRect.left + dialogRect.width / 2 - innerWidth / 2) <= 1,
                    panelOverflow: 0,
                    tabMovement: 0,
                    singlePanel: true,
                };
                // Check during the switch, while the outgoing panel can still be visible.
                for (const name of ['Repositories', 'AI', 'Tours', 'Git']) {
                    const tab = [...dialog.querySelectorAll('[role=tab]')].find(element => element.textContent == name);
                    const top = tab.getBoundingClientRect().top;
                    tab.click();
                    let frames = 0;
                    do {
                        await new Promise(requestAnimationFrame);
                        frames++;
                        const bounds = dialog.getBoundingClientRect();
                        settingsDialog.tabMovement = Math.max(settingsDialog.tabMovement, Math.abs(tab.getBoundingClientRect().top - top));
                        const visible = [...dialog.querySelectorAll('.react-aria-TabPanel')].filter(panel => panel.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
                        settingsDialog.singlePanel &&= visible.length == 1;
                        for (const control of dialog.querySelectorAll('input, button')) {
                            const box = control.getBoundingClientRect();
                            if (box.width)
                                settingsDialog.panelOverflow = Math.max(settingsDialog.panelOverflow, bounds.left - box.left, box.right - bounds.right);
                        }
                    } while (frames < 6 || dialog.getAnimations({ subtree: true }).length);
                    await wait(() => tab.getAttribute('aria-selected') == 'true', name + ' settings');
                }
                dialog.querySelector('[role=tab][aria-selected=true]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
                await wait(() => !document.querySelector('[role=dialog]'), 'Settings to close');

                // A file's own button opens the diff column, which joins its source column's card across a seam, with
                // the header band running on.
                document.querySelector(fileRow + ' button[aria-label$=" in diff column"]').click();
                const aside = await wait(() => document.querySelector('.diff-column .pierre-diff') && document.querySelector('.diff-column'), 'the diff column');
                await wait(() => document.getAnimations().length == 0, 'the diff column to settle');
                // Lines wrap by default; unwrapped, they run past the column.
                (await wait(() => aside.querySelector('[aria-label="Wrap lines"][aria-pressed="true"]'), 'the Wrap lines toggle')).click();
                await wait(() => aside.querySelector('.pierre-diff').shadowRoot?.querySelector('[data-overflow="scroll"]'), 'the unwrapped diff');
                const diffBody = aside.querySelector('.diff-column-files');
                // A diff's long lines scroll within it.
                fits.diff = diffBody.scrollWidth <= diffBody.clientWidth;
                // Its pinned scrollbar takes room, where the window's overlay scrollbar would have none, and with the
                // diff running past the column it sits on the column's bottom edge, with no lines showing beneath it.
                const scrollbar = await wait(() => aside.querySelector('.diff-scrollbar:not([hidden])'), 'the diff scrollbar');
                // Scrolled as the user scrolls it, the column stops holding the chosen file at its top.
                diffBody.dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
                diffBody.scrollTop += scrollbar.parentElement.querySelector('.pierre-diff').getBoundingClientRect().top - diffBody.getBoundingClientRect().top;
                await new Promise(resolve => requestAnimationFrame(resolve));
                const bodyBottom = diffBody.getBoundingClientRect().top + diffBody.clientTop + diffBody.clientHeight;
                const diffScrollbar = {
                    takesRoom: scrollbar.offsetHeight - scrollbar.clientHeight >= 8,
                    onColumnEdge: Math.abs(scrollbar.getBoundingClientRect().bottom - bodyBottom) <= 0.5,
                };
                diffBody.scrollTop = 0;
                const seam = aside.previousElementSibling;
                const source = seam.previousElementSibling;
                const diffColumn = {
                    joined: getComputedStyle(source).borderTopRightRadius == '0px' && getComputedStyle(aside).borderTopLeftRadius == '0px'
                        && seam.matches('.column-divider.attached') && Math.abs(aside.getBoundingClientRect().left - seam.getBoundingClientRect().right) <= 0.5,
                    headersAligned: Math.abs(aside.querySelector('header').getBoundingClientRect().height - source.querySelector('header').getBoundingClientRect().height) <= 1,
                    focused: document.activeElement == aside,
                    width: Math.round(aside.getBoundingClientRect().width),
                };
                // Maximized, the source column keeps its width and the diff column takes the rest of the row's view,
                // which scrolls to show them.
                aside.querySelector('[aria-label="Maximize column"]').click();
                const maximized = await wait(() => document.querySelector('.column-group.maximized'), 'the maximized column');
                const columnRow = maximized.parentElement;
                const rowStart = columnRow.getBoundingClientRect().left + parseFloat(getComputedStyle(columnRow).paddingLeft);
                const rowEnd = columnRow.getBoundingClientRect().right - parseFloat(getComputedStyle(columnRow).paddingRight);
                await wait(() => Math.abs(maximized.getBoundingClientRect().left - rowStart) <= 1, 'the maximized column to scroll into view');
                diffColumn.split = Math.abs(aside.getBoundingClientRect().right - rowEnd) <= 1 && Math.round(source.getBoundingClientRect().width) == 380;
                aside.querySelector('[aria-label="Restore column"]').click();
                (await wait(() => document.querySelector('[aria-label="Close diff column"]'), 'the restored columns')).click();
                await wait(() => !document.querySelector('.diff-column'), 'the diff column to close');

                document.querySelector('header button[aria-label="Switch to dark appearance"]').click();
                await wait(() => matchMedia('(prefers-color-scheme: dark)').matches && document.querySelector('header button[aria-label="Switch to light appearance"]'), 'the dark appearance');
                await wait(() => document.getAnimations().length == 0, 'the appearance transitions');
                const dark = colors();

                return { light, dark, geometry, fits, diffScrollbar, contextMenu, disabledCommit, settingsDialog, diffColumn, styleElements: document.querySelectorAll('style').length };
            })()`)
            writeFileSync(join(directory, "result.json"), JSON.stringify({ ...result, problems }))
            app.quit()
        } catch (error) {
            writeFileSync(join(directory, "result.json"), JSON.stringify({ error: String(error), problems }))
            app.exit(1)
        }
    })
})
import(pathToFileURL(productionMain).href).catch(error => {
    console.error(error)
    app.exit(1)
})
