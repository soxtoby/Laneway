let { app, BrowserWindow } = require("electron")
let { writeFileSync } = require("node:fs")
let { join } = require("node:path")
let directory = process.argv[2]
app.setPath("userData", join(directory, "profile"))
app.whenReady().then(async () => {
    let window = new BrowserWindow({
        show: false,
        width: 900,
        height: 600,
        webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false },
    })
    window.webContents.setAudioMuted(true)
    let messages = []
    window.webContents.on("console-message", (_event, _level, message) => messages.push(message))
    try {
        await window.loadFile(join(directory, "index.html"))
        // As a press on a player would be, so the page may play.
        let result = await window.webContents.executeJavaScript("window.audioDiffChecks().catch(error => ({ error: error.stack }))", true)
        writeFileSync(join(directory, "result.json"), JSON.stringify({ ...result, messages }))
        app.quit()
    } catch (error) {
        writeFileSync(join(directory, "result.json"), JSON.stringify({ error: String(error), messages }))
        app.exit(1)
    }
})
