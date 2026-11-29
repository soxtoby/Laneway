// The kit's variables and utilities load once, before its components and Laneway's theme over them.
import "@laneway/ui/kit/theme.css"
import "@laneway/ui/kit/utilities.css"
import "@laneway/ui/theme.css"
import "@laneway/tour/page.css"
import type { TourCheck } from "@laneway/tour/check"
import { parseTour, type Tour, type TourFile } from "@laneway/tour/format"
import { type TourHost, type TourStanding, TourViewer } from "@laneway/tour/viewer"
import { createTourController, type Preferences } from "@laneway/tour/viewer-controller"
import { Hint, IconButton } from "@laneway/ui/controls"
import { CompareIcon } from "@laneway/ui/icons"
import { MyToastRegion, queue } from "@laneway/ui/kit/Toast"
import { useEffect, useMemo, useState } from "react"
import { createRoot } from "react-dom/client"
import "@laneway/tour/viewer.css"
import "@laneway/diff-view/diff-view.css"
import "./web.css"

// A tour published to this instance, at /t/<id>: the tour, its screenshots, and the lines its patches leave out come
// from the instance, which reads GitHub as the signed-in reader.

interface PullRequestStatus {
    pr: number
    state: "current" | "moved" | "rewritten" | "merged" | "closed" | "missing"
    since?: number
    head?: string
}

let root = createRoot(document.querySelector("#app")!)
let id = location.pathname.match(/^\/t\/([\w-]{22})$/)?.[1]

// A reader's preferences stay in this browser; where storage is off, they last the visit.
let remembered = new Map<string, string>()
let preferences: Preferences = {
    get(key) {
        try {
            return localStorage.getItem(`laneway-tour.${key}`) ?? remembered.get(key)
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

let signIn = () => location.assign(`/auth/sign-in?return=${encodeURIComponent(location.pathname)}`)

async function api<T>(path: string, init?: RequestInit): Promise<T> {
    let response = await fetch(path, init)
    if (response.status == 401) {
        signIn()
        return new Promise(() => {})
    }
    let body = await response.json() as T & { error?: string }
    if (!response.ok)
        throw new Error(body.error ?? `The tour couldn't be read: ${response.status}`)
    return body
}

function standingOf(check: TourCheck): TourStanding {
    let where = "on GitHub"
    return check.state == "checked"
        ? check
        : check.state == "unchecked"
        ? { state: "unchecked", where }
        : { state: "mismatch", where, problems: check.problems }
}

function fileKey(file: TourFile) {
    return file.pr == undefined ? `unchanged:${file.path}` : `${file.pr}:${file.path}`
}

function PublishedTour({ tourId, tour, check }: { tourId: string; tour: Tour; check: TourCheck }) {
    let [controller] = useState(() => createTourController(tour, preferences, message => void queue.add({ title: message }, { timeout: 2200 })))
    let [standing, setStanding] = useState(() => standingOf(check))
    let [statuses, setStatuses] = useState<PullRequestStatus[]>([])

    useEffect(() => {
        void api<PullRequestStatus[]>(`/api/tours/${tourId}/status`).then(setStatuses, () => {})
        // A tour published before GitHub had its commits is checked again as it's read.
        if (check.state == "unchecked")
            void api<TourCheck>(`/api/tours/${tourId}/check`, { method: "POST" }).then(result => setStanding(standingOf(result)), () => {})
    }, [tourId, check])

    let host = useMemo<TourHost>(() => ({
        screen: async image => `/api/tours/${tourId}/${image}`,
        openLink: url => void window.open(url, "_blank", "noopener,noreferrer"),
        async readContext(file, signal) {
            let versions = await api<{ old: string; new: string }>(`/api/tours/${tourId}/context?file=${encodeURIComponent(fileKey(file))}`, { signal })
            return { oldFile: { name: file.path, contents: versions.old }, newFile: { name: file.path, contents: versions.new } }
        },
        stackStatus: pr => {
            let status = statuses.find(candidate => candidate.pr == pr)
            let head = tour.stack.find(entry => entry.number == pr)?.head.sha
            return status && (
                <StackStatus
                    status={status}
                    compare={tour.repository.url && head && status.head ? `${tour.repository.url}/compare/${head}...${status.head}` : undefined}
                />
            )
        },
    }), [tourId, tour, statuses])

    return (
        <>
            <TourViewer controller={controller} host={host} standing={standing} />
            <MyToastRegion />
        </>
    )
}

/** Where a pull request stands on GitHub now, when it isn't where the tour shows it. */
function StackStatus({ status, compare }: { status: PullRequestStatus; compare?: string }) {
    if (status.state == "current")
        return null
    let text = {
        moved: `${status.since} ${status.since == 1 ? "commit" : "commits"} since this tour`,
        rewritten: "Rewritten since this tour",
        merged: "Merged",
        closed: "Closed",
        missing: "Not on GitHub",
    }[status.state]
    let detail = {
        moved: `#${status.pr} has moved on from the commit this tour shows.`,
        rewritten: `#${status.pr} no longer holds the commit this tour shows.`,
        merged: `#${status.pr} has been merged.`,
        closed: `#${status.pr} was closed without merging.`,
        missing: `GitHub has no #${status.pr} that you can see.`,
    }[status.state]
    return (
        <span className="tour-web-status" data-state={status.state}>
            <Hint text={detail}>
                <span>{text}</span>
            </Hint>
            {compare && (
                <IconButton
                    label={`Compare this tour's #${status.pr} with it now, on GitHub`}
                    small
                    onPress={() => void window.open(compare, "_blank", "noopener,noreferrer")}
                >
                    <CompareIcon />
                </IconButton>
            )}
        </span>
    )
}

function Refused({ problems }: { problems: string[] }) {
    return (
        <div className="tour-refused" role="alert">
            <h1>This tour can't be shown</h1>
            <ul>{problems.map(problem => <li key={problem}>{problem}</li>)}</ul>
        </div>
    )
}

async function show() {
    if (!id)
        return root.render(<Refused problems={["There's no tour at this address."]} />)
    try {
        let published = await api<{ tour: unknown; standing: TourCheck }>(`/api/tours/${id}`)
        let parsed = parseTour(published.tour)
        if (!parsed.ok)
            return root.render(<Refused problems={parsed.problems} />)
        document.title = parsed.value.title
        root.render(<PublishedTour tourId={id} tour={parsed.value} check={published.standing} />)
    } catch (error) {
        root.render(<Refused problems={[error instanceof Error ? error.message : String(error)]} />)
    }
}

void show()
