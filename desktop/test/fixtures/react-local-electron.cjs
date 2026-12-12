let { app } = require("electron")
let { writeFileSync } = require("node:fs")
let { join } = require("node:path")
let { pathToFileURL } = require("node:url")

// Drives the built app's React page through one phase of react-local-electron.test.ts.
let [directory, productionMain, phase] = process.argv.slice(2)
app.setPath("userData", join(directory, "profile"))
app.on("browser-window-created", (_event, window) => {
    window.hide()
    // React Aria restores focus and opens overlays on animation frames, which a hidden window would hold.
    window.webContents.setBackgroundThrottling(false)
    window.webContents.once("did-finish-load", async () => {
        try {
            let result = await window.webContents.executeJavaScript(`(async () => {
                const wait = async predicate => {
                    for (let i = 0; i < 600; i++) {
                        const result = predicate();
                        if (result) return result;
                        await new Promise(resolve => setTimeout(resolve, 100));
                    }
                    throw new Error('UI timeout: ' + document.body.innerText);
                };
                const button = (text, scope = document) => [...scope.querySelectorAll('button')].find(element => (element.textContent.trim() == text || element.getAttribute('aria-label') == text) && !element.disabled);
                const menuItem = text => [...document.querySelectorAll('[role=menu] [role=menuitem]')].find(element => element.textContent == text);
                // React tracks an input's value, so typing goes through the element's own setter.
                const type = (input, value) => {
                    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
                    input.dispatchEvent(new Event('input', { bubbles: true }));
                };
                const key = (target, key) => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
                const timings = {};
                const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
                const busy = () => document.querySelector('header .operation-progress');
                // Sample readiness every frame, independently of the slower assertions about the resulting lists.
                const measure = async (label, target, firstFrame) => {
                    const start = performance.now();
                    target.click();
                    await frame();
                    if (firstFrame && (!firstFrame() || !busy()?.getBoundingClientRect().width))
                        throw new Error(label + ' missed the first frame');
                    const feedbackMs = Math.round(performance.now() - start);
                    const until = async condition => {
                        while (!condition()) {
                            if (performance.now() - start > 30000) throw new Error(label + ' timed out: ' + document.body.innerText);
                            await frame();
                        }
                    };
                    await until(busy);
                    await until(() => !busy() && button('Undo last operation'));
                    timings[label] = { ...(firstFrame ? {feedbackMs} : {}), readyMs: Math.round(performance.now() - start) };
                };
                if (${JSON.stringify(phase)} == 'compare') {
                    await wait(() => document.querySelector('[data-column-id="branch:refs/heads/main"]'));
                    (await wait(() => button('Command Lens'))).click();
                    type(await wait(() => document.querySelector('[aria-label="Command Lens"] input')), 'compare refs');
                    const matchingRefOrCommand = label => [...document.querySelectorAll('[role=menuitem]')].find(row => row.querySelector('strong')?.textContent == label);
                    (await wait(() => matchingRefOrCommand('Compare refs…'))).click();
                    (await wait(() => matchingRefOrCommand('before-compose'))).click();
                    await wait(() => document.querySelector('[aria-label="Choose to ref"]'));
                    const refInput = document.querySelector('[aria-label="Compare refs"] input');
                    type(refInput, 'unknown-comparison-ref');
                    (await wait(() => matchingRefOrCommand('unknown-comparison-ref'))).click();
                    const alert = await wait(() => document.querySelector('[aria-label="Compare refs"] [role=alert]'));
                    if (alert.textContent != 'No unique commit matches that ref.') throw new Error(alert.textContent);
                    type(refInput, 'main');
                    (await wait(() => matchingRefOrCommand('main'))).click();
                    const column = await wait(() => document.querySelector('[data-column-id^="comparison:"]'));
                    await wait(() => column.querySelector('h2')?.textContent == 'before-compose → main' && column.querySelector('.file-row'));
                    (await wait(() => button('Open diff column', column))).click();
                    await wait(() => document.querySelector('.diff-column'));
                    button('Swap sides', column).click();
                    await wait(() => column.querySelector('h2')?.textContent == 'main → before-compose' && document.querySelector('.diff-column'));
                    return { compared: true };
                }
                if (${JSON.stringify(phase)} == 'compose') {
                    (await wait(() => button('Move or copy file.txt'))).click();
                    (await wait(() => document.querySelector('.transfer-seam[aria-label="New commit on main"]'))).click();
                    type(await wait(() => document.querySelector('[aria-label="New commit message"]')), 'Composed in desktop');
                    (await wait(() => button('Review transfer'))).click();
                    await wait(() => !document.querySelector('[aria-label="New commit message"]') && document.body.innerText.includes('No Working Changes'));
                    return { composed: true };
                }
                if (${JSON.stringify(phase)} == 'branches') {
                    let column = await wait(() => document.querySelector('[data-column-id="branch:refs/heads/main"]'));
                    let commit = await wait(() => column.querySelector('.commit-row'));
                    commit.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 80, clientY: 100 }));
                    (await wait(() => menuItem('Create branch here…'))).click();
                    type(await wait(() => document.querySelector('[role=dialog] input')), 'checked');
                    (await wait(() => button('Create branch', document.querySelector('[role=dialog]')))).click();
                    // A new branch checks out in the Main Worktree, and one Undo removes it and puts main back.
                    await wait(() => document.querySelector('[data-column-id="branch:refs/heads/checked"] [aria-label="Working Changes"]'));
                    const created = await wait(() => [...document.querySelectorAll('[role=alertdialog]')].find(item => item.textContent.includes('Checked out new branch checked in repository.')));
                    button('Undo', created).click();
                    column = await wait(() => !document.querySelector('[data-column-id="branch:refs/heads/checked"]') && document.querySelector('[data-column-id="branch:refs/heads/main"]'));
                    await wait(() => column.querySelector('[aria-label="Working Changes"]'));

                    commit = await wait(() => column.querySelector('.commit-row'));
                    commit.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 80, clientY: 100 }));
                    (await wait(() => menuItem('Create branch here…'))).click();
                    // The page has other dialog elements, so the dialog is the one holding the picker.
                    const picker = await wait(() => document.querySelector('[role=dialog] .react-aria-Select button'));
                    const dialog = picker.closest('[role=dialog]');
                    picker.click();
                    (await wait(() => [...document.querySelectorAll('[role=option]')].find(option => option.textContent == "Don't check out"))).click();
                    type(await wait(() => dialog.querySelector('input')), 'alias');
                    await measure('Create branch', await wait(() => button('Create branch', dialog)));
                    const alias = await wait(() => document.querySelector('[data-column-id="branch:refs/heads/alias"]'));
                    if (alias.querySelector('[aria-label="Working Changes"]')) throw new Error('Branch creation checked out the branch');
                    await wait(() => !document.querySelector('[role=dialog]'));
                    key(alias, 'F2');
                    const rename = await wait(() => document.querySelector('[role=dialog] input'));
                    type(rename, 'renamed');
                    (await wait(() => button('Rename', document.querySelector('[role=dialog]')))).click();
                    const renamed = await wait(() => document.querySelector('[data-column-id="branch:refs/heads/renamed"]'));
                    await wait(() => !document.querySelector('[role=dialog]'));
                    key(renamed, 'Delete');
                    await wait(() => !document.querySelector('[data-column-id="branch:refs/heads/renamed"]'));
                    if (document.querySelector('[role=dialog]')) throw new Error('Deleting the branch asked first');
                    await wait(() => document.querySelector('[role=alertdialog]')?.textContent.includes('Deleted branch renamed.'));

                    commit = await wait(() => column.querySelector('.commit-row'));
                    const subject = commit.querySelector('.commit-subject').textContent;
                    commit.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 80, clientY: 100 }));
                    await measure('Checkout', await wait(() => menuItem('Check out detached')));
                    const toast = await wait(() => [...document.querySelectorAll('[role=alertdialog]')].find(item => item.textContent.includes('Checked out')));
                    const title = toast.querySelector('[slot=title]');
                    if (title.textContent != 'Checked out “' + subject + '” in repository (detached).') throw new Error(title.textContent);
                    const text = document.createRange();
                    text.selectNodeContents(title);
                    const undo = button('Undo', toast);
                    if ([...text.getClientRects()].some(line => line.right > undo.getBoundingClientRect().left)) throw new Error('Checkout notice overlaps Undo');
                    undo.click();
                    await wait(() => document.querySelector('[data-column-id="branch:refs/heads/main"] [aria-label="Working Changes"]'));
                    return timings;
                }
                (await wait(() => button('Commit…'))).click();
                const title = await wait(() => document.querySelector('[aria-label="Commit title"]'));
                if (${JSON.stringify(phase)} == 'operations') {
                    type(title, 'Timed commit');
                    await measure('Commit', await wait(() => button('Commit all changes (1)')));
                    await wait(() => document.body.innerText.includes('No Working Changes') && document.body.innerText.includes('Timed commit'));
                    await measure('Undo commit', await wait(() => button('Undo last operation')));
                    const more = async label => {
                        (await wait(() => button('More commit actions'))).click();
                        (await wait(() => menuItem(label))).click();
                    };
                    await more('Amend last commit…');
                    type(await wait(() => document.querySelector('[aria-label="Commit title"]')), 'Timed amend');
                    await measure('Amend', await wait(() => button('Amend with all changes (1)') || button('Amend with staged (1)')));
                    await wait(() => document.body.innerText.includes('No Working Changes') && document.body.innerText.includes('Timed amend'));
                    (await wait(() => button('Undo last operation'))).click();
                    await more('Stash Working Changes…');
                    type(await wait(() => document.querySelector('[aria-label="Stash label"]')), 'Timed stash');
                    await measure('Stash', await wait(() => button('Stash all changes')));
                    await wait(() => document.body.innerText.includes('No Working Changes'));
                    (await wait(() => button('Undo last operation'))).click();
                    await wait(() => button('More commit actions'));
                    return timings;
                }
                if (${JSON.stringify(phase)} == 'stage') {
                    const staged = () => document.querySelector('.staged-divider')?.textContent;
                    for (const [label, count] of [['Stage all', 1], ['Undo last operation', 0], ['Redo operation', 1], ['Unstage all', 0]]) {
                        const target = await wait(() => button(label));
                        await measure(label, target, () => staged()?.endsWith(String(count)));
                        if (!staged()?.endsWith(String(count))) throw new Error(label + ' disagrees with Git');
                    }
                    return timings;
                }
                const draftTitle = 'Persistent desktop commit ' + 'x'.repeat(80);
                if (${JSON.stringify(phase)} == 'draft') {
                    type(title, draftTitle);
                    (await wait(() => button('Cancel'))).click();
                    // Reading waits for queued writes through the production IPC handler.
                    const state = await window.laneway.getState();
                    const repository = state.workspace.repositories[0];
                    const draft = await window.laneway.readCommitDraft(repository.id, repository.info.mainWorktree);
                    if (draft.title != draftTitle) throw new Error('Draft was not saved');
                    return { draft: true };
                }
                if (title.value != draftTitle) throw new Error('Draft was not restored across restart');
                (await wait(() => button('Commit all changes (1)'))).click();
                await wait(() => !document.querySelector('[aria-label="Commit title"]') && document.body.innerText.includes('No Working Changes'));
                return { committed: true };
            })()`)
            writeFileSync(join(directory, `${phase}.json`), JSON.stringify(result))
            app.quit()
        } catch (error) {
            writeFileSync(join(directory, `${phase}.json`), JSON.stringify({ error: String(error) }))
            app.exit(1)
        }
    })
})
import(pathToFileURL(productionMain).href).catch(error => {
    console.error(error)
    app.exit(1)
})
