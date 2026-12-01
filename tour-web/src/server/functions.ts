import { app, type HttpRequest, type HttpResponseInit } from "@azure/functions"
import { join } from "node:path"
import { createTourWeb, type TourWebOptions } from "./app"
import { blobStore } from "./blob-store"
import { createSealer } from "./sessions"

// tour-web on Azure Functions: one HTTP function for every path, with routePrefix "" in host.json, and a timer that
// deletes the tours that are no longer kept, each night. Its settings come from the app's settings, which the
// deployment template sets and an organization can point at its own Key Vault.

function setting(name: string, fallback?: string) {
    let value = process.env[name] ?? fallback
    if (value == undefined)
        throw new Error(`The app setting ${name} isn't set.`)
    return value
}

let web = (async () => {
    let options: TourWebOptions = {
        publicUrl: setting("TOUR_WEB_PUBLIC_URL"),
        githubUrl: setting("GITHUB_URL", "https://github.com"),
        githubApiUrl: setting("GITHUB_API_URL", "https://api.github.com"),
        // Only for running against a stand-in for GitHub.
        ...process.env.GITHUB_SIGN_IN_URL ? { githubSignInUrl: process.env.GITHUB_SIGN_IN_URL } : {},
        ...process.env.GITHUB_APP_URL ? { appUrl: process.env.GITHUB_APP_URL } : {},
        clientId: setting("GITHUB_CLIENT_ID"),
        clientSecret: setting("GITHUB_CLIENT_SECRET"),
        webhookSecret: setting("GITHUB_WEBHOOK_SECRET"),
        sealer: await createSealer(setting("TOUR_WEB_SESSION_KEY")),
        toursKey: setting("TOUR_WEB_TOURS_KEY"),
        store: blobStore({
            ...process.env.TOURS_STORAGE_CONNECTION ? { connectionString: process.env.TOURS_STORAGE_CONNECTION } : { serviceUrl: setting("TOURS_STORAGE_URL") },
            container: setting("TOURS_CONTAINER", "tours"),
        }),
        // The bundler fixes a module's own path at build time, so the package's folder is the host's script root.
        www: process.env.TOUR_WEB_WWW ?? join(process.env.AzureWebJobsScriptRoot ?? process.cwd(), "www"),
        // Each record is a line of JSON, which Functions sends to Application Insights.
        log: (event, fields) => console.log(JSON.stringify({ event, ...fields })),
        administrators: (process.env.TOUR_WEB_ADMIN_IDS ?? "").split(",").filter(Boolean).map(Number),
        limits: {
            ...process.env.TOUR_WEB_MAX_TOUR_MB ? { tourBytes: Number(process.env.TOUR_WEB_MAX_TOUR_MB) * 1024 * 1024 } : {},
            ...process.env.TOUR_WEB_TOURS_PER_PUBLISHER ? { toursPerPublisher: Number(process.env.TOUR_WEB_TOURS_PER_PUBLISHER) } : {},
        },
    }
    return createTourWeb(options)
})()

async function toRequest(request: HttpRequest) {
    let body = request.method == "GET" || request.method == "HEAD" ? undefined : await request.arrayBuffer()
    return new Request(request.url, { method: request.method, headers: request.headers as unknown as HeadersInit, body })
}

async function fromResponse(response: Response): Promise<HttpResponseInit> {
    return { status: response.status, headers: Object.fromEntries(response.headers), body: new Uint8Array(await response.arrayBuffer()) }
}

app.http("tour-web", {
    route: "{*path}",
    methods: ["GET", "POST", "DELETE"],
    authLevel: "anonymous",
    handler: async request => fromResponse(await (await web).handle(await toRequest(request))),
})

app.timer("tour-web-sweep", {
    schedule: "0 0 3 * * *",
    handler: async () => {
        await (await web).sweep()
    },
})
