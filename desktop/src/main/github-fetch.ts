import { net } from "electron"
import type { GitHubFetch } from "./github-api"

/**
 * Requests to GitHub carry only the sign-in's token, never the window's cookies. Electron's `fetch` follows a redirect
 * with the request's headers, to any host, and fails when told not to follow one: a request that must not be followed
 * is answered with the redirect itself, so whoever asked decides what goes where it leads.
 */
export let githubFetch: GitHubFetch = (url, init) => init.redirect == "manual" ? unfollowed(url, init) : net.fetch(url, { ...init, credentials: "omit" })

/** The status a request is answered with, and where it's sent on to, without its body and without going there. */
function unfollowed(url: string, init: RequestInit) {
    return new Promise<Response>((resolve, reject) => {
        let request = net.request({ url, redirect: "manual", credentials: "omit", headers: Object.fromEntries(new Headers(init.headers)) })
        request.on("redirect", (status, _method, location) => {
            request.abort()
            resolve(new Response(null, { status, headers: { location } }))
        })
        request.on("response", response => {
            request.abort()
            resolve(new Response(null, { status: response.statusCode }))
        })
        request.on("error", reject)
        init.signal?.addEventListener("abort", () => {
            request.abort()
            reject(init.signal!.reason as Error)
        })
        request.end()
    })
}
