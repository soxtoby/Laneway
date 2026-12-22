let { app } = require("electron")
let { writeFileSync } = require("node:fs")
let { createServer } = require("node:http")
let { join } = require("node:path")
let directory = process.argv[2]
app.setPath("userData", join(directory, "profile"))

function serve(answer) {
    let server = createServer(answer)
    return new Promise(done => server.listen(0, "127.0.0.1", () => done(server.address().port)))
}

app.whenReady().then(async () => {
    try {
        let { githubFetch } = require(join(directory, "github-fetch.js"))
        let asked = []
        let note = (site, request) => asked.push({ site, path: request.url, authorization: request.headers.authorization ?? null })
        let storage = await serve((request, response) => {
            note("storage", request)
            response.writeHead(200, { "content-type": "image/png" }).end("picture")
        })
        // The storage is asked for at another host name, as the storage of GitHub's pictures is.
        let github = await serve((request, response) => {
            note("github", request)
            if (request.url == "/attached")
                response.writeHead(302, { location: `http://localhost:${storage}/stored.png?signature=a%20b` }).end()
            else if (request.url == "/moved")
                response.writeHead(301, { location: "/attached" }).end()
            else if (request.url == "/slow")
                return
            else
                response.writeHead(404, { "content-type": "text/plain" }).end("Not Found")
        })
        let headers = { authorization: "Bearer secret-token" }
        let unfollowed = async path => {
            let response = await githubFetch(`http://127.0.0.1:${github}${path}`, { redirect: "manual", headers })
            return { status: response.status, location: response.headers.get("location") }
        }
        let result = {
            storage,
            github,
            attached: await unfollowed("/attached"),
            moved: await unfollowed("/moved"),
            missing: await unfollowed("/missing"),
            slow: await githubFetch(`http://127.0.0.1:${github}/slow`, { redirect: "manual", headers, signal: AbortSignal.timeout(300) }).then(() => "answered", error => error.name),
            askedUnfollowed: asked.splice(0),
            followed: await githubFetch(`http://127.0.0.1:${github}/missing`, { headers }).then(async response => ({ status: response.status, text: await response.text() })),
        }
        writeFileSync(join(directory, "result.json"), JSON.stringify(result))
        app.quit()
    } catch (error) {
        writeFileSync(join(directory, "result.json"), JSON.stringify({ error: String(error.stack ?? error) }))
        app.exit(1)
    }
})
