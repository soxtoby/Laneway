// The kit's variables and utilities load once, before its components and Laneway's theme over them.
import "@laneway/ui/kit/theme.css"
import "@laneway/ui/kit/utilities.css"
import "@laneway/ui/theme.css"
import "./page.css"
import { MyToastRegion, queue } from "@laneway/ui/kit/Toast"
import { createRoot } from "react-dom/client"
import { parseTour } from "../format"
import { createTourController, type Preferences } from "./tour-controller"
import { TourViewer } from "./tour-viewer"
import "./viewer.css"
import "@laneway/diff-view/diff-view.css"

// A tour served beside this page: `?tour=` names its tour.json, which is `tour/tour.json` otherwise, and its
// screenshots are beside that.

let root = createRoot(document.querySelector("#app")!)

// A reader's preferences stay in this browser; where storage is off, they last the visit.
let remembered = new Map<string, string>()
let preferences: Preferences = {
    get(key) {
        try {
            return localStorage.getItem(`laneway-tour.${key}`) ?? undefined
        } catch {
            return remembered.get(key)
        }
    },
    set(key, value) {
        remembered.set(key, value)
        try {
            localStorage.setItem(`laneway-tour.${key}`, value)
        } catch {
            // Remembered for the visit only.
        }
    },
}

async function show() {
    let address = new URL(new URLSearchParams(location.search).get("tour") ?? "tour/tour.json", location.href)
    let problems: string[]
    try {
        let response = await fetch(address)
        if (!response.ok)
            throw new Error(`${address.pathname} couldn't be read: ${response.status} ${response.statusText}`)
        let parsed = parseTour(await response.json())
        if (parsed.ok) {
            document.title = parsed.value.title
            let controller = createTourController(parsed.value, preferences, message => void queue.add({ title: message }, { timeout: 2200 }))
            let host = {
                screen: async (image: string) => new URL(image, address).href,
                openLink: (url: string) => void window.open(url, "_blank", "noreferrer"),
            }
            root.render(
                <>
                    <TourViewer controller={controller} host={host} />
                    <MyToastRegion />
                </>,
            )
            return
        }
        problems = parsed.problems
    } catch (error) {
        problems = [error instanceof Error ? error.message : String(error)]
    }
    root.render(
        <div className="tour-refused" role="alert">
            <h1>This tour can't be shown</h1>
            <ul>{problems.map(problem => <li key={problem}>{problem}</li>)}</ul>
        </div>,
    )
}

void show()
