// The kit's variables and utilities load once, before its components and Laneway's theme over them.
import "@laneway/ui/kit/theme.css"
import "@laneway/ui/kit/utilities.css"
import "@laneway/ui/theme.css"
import { Hint, IconButton } from "@laneway/ui/controls"
import { CopyIcon, DeleteIcon, GitHubIcon, TourIcon } from "@laneway/ui/icons"
import { Button } from "@laneway/ui/kit/Button"
import { Disclosure, DisclosureHeader, DisclosurePanel } from "@laneway/ui/kit/Disclosure"
import { MyToastRegion, queue } from "@laneway/ui/kit/Toast"
import { type ReactNode, useState } from "react"
import { Link } from "react-aria-components/Link"
import { createRoot } from "react-dom/client"
import "./manage.css"

// The instance's front page. Signed out, it says what the instance is and offers to sign in with GitHub. Signed in, it
// lists the repositories the reader reaches through the instance's GitHub App, each with its tours, and how to publish
// more; before the App reaches any, it says how to set it up. Whoever published a tour, or administers its repository,
// can delete it there.

interface Management {
    user: string
    /** The instance, which the tour tool signs in to. */
    origin: string
    /** Where the tour tool signs in. */
    github: string
    /** The GitHub App's public page, where it's installed. */
    appUrl?: string
    installations: Installation[]
}

interface Installation {
    account: string
    settingsUrl?: string
    repositories: Repository[]
}

interface Repository {
    owner: string
    name: string
    url: string
    canWrite: boolean
    tours: ListedTour[]
}

interface ListedTour {
    id: string
    url: string
    title: string
    stack: { label: string; closed: boolean }[]
    publisher: string
    publishedAt: string
    openedAt?: string
    keptUntil: string
    standing: "checked" | "unchecked" | "mismatch"
    canDelete: boolean
}

type DeleteTour = (tour: ListedTour) => void

let root = createRoot(document.querySelector("#app")!)

// A deleted tour goes from the page at once, and from the instance once its Undo has gone, as the desktop app's
// operations do. Leaving the page deletes whatever's still waiting.
let undoWindow = 8000
let waiting = new Map<string, () => void>()
addEventListener("pagehide", () => {
    for (let send of [...waiting.values()])
        send()
})
// Returned to from the back/forward cache, the page lists the tours again rather than offering Undo for deletes sent.
window.addEventListener("pageshow", event => {
    if (event.persisted)
        location.reload()
})

function Page({ user, children }: { user?: string; children: ReactNode }) {
    return (
        <>
            <header className="manage-topbar">
                <h1>
                    <TourIcon />
                    Laneway Tours
                </h1>
                {user && (
                    <form className="manage-account" method="post" action="/auth/sign-out">
                        <span>
                            Signed in as <strong>{user}</strong>
                        </span>
                        <Button type="submit" variant="quiet">Sign out</Button>
                    </form>
                )}
            </header>
            <main className="manage">{children}</main>
            <MyToastRegion />
        </>
    )
}

function SignedOut() {
    return (
        <Page>
            <section className="manage-welcome">
                <h2>Guided reviews of pull requests</h2>
                <p>
                    An AI agent writes a tour of a pull request as it opens one, and publishes it here, where whoever can read its repository on GitHub can read
                    it. Sign in with GitHub to see the tours of the repositories you can read, and how to publish your own.
                </p>
                <Link className="react-aria-Button button-base" data-variant="accent" href="/auth/sign-in">
                    <GitHubIcon />
                    <span>Sign in with GitHub</span>
                </Link>
            </section>
        </Page>
    )
}

function Failed({ message }: { message: string }) {
    return (
        <Page>
            <section className="manage-welcome" role="alert">
                <h2>The tours couldn't be listed</h2>
                <p>{message}</p>
                <Button variant="secondary" onPress={() => location.reload()}>Try again</Button>
            </section>
        </Page>
    )
}

function Manage({ management }: { management: Management }) {
    let [deleted, setDeleted] = useState<string[]>([])
    let restore = (id: string) => setDeleted(ids => ids.filter(other => other != id))
    let remove: DeleteTour = tour => {
        setDeleted(ids => [...ids, tour.id])
        let send = () => {
            waiting.delete(tour.id)
            fetch(`/api/tours/${tour.id}`, { method: "DELETE", keepalive: true })
                .then(async response => {
                    if (!response.ok)
                        throw new Error((await response.json().catch(() => ({})) as { error?: string }).error ?? `The instance answered ${response.status}.`)
                })
                .catch((error: unknown) => {
                    restore(tour.id)
                    queue.add({ title: `${tour.title} couldn't be deleted`, description: error instanceof Error ? error.message : String(error) }, {
                        timeout: 6000,
                    })
                })
        }
        waiting.set(tour.id, send)
        let undo = () => {
            waiting.delete(tour.id)
            restore(tour.id)
        }
        queue.add({ title: `Deleted ${tour.title}`, action: { label: "Undo", onAction: undo } }, {
            timeout: undoWindow,
            onClose: () => waiting.get(tour.id)?.(),
        })
    }
    let reached = management.installations.filter(installation => installation.repositories.length).map(installation => ({
        ...installation,
        repositories: installation.repositories.map(repository => ({ ...repository, tours: repository.tours.filter(tour => !deleted.includes(tour.id)) })),
    }))
    return (
        <Page user={management.user}>
            {reached.length == 0
                ? <Setup management={management} />
                : (
                    <>
                        {reached.map(installation => <InstallationTours key={installation.account} installation={installation} onDelete={remove} />)}
                        <Publishing management={management} />
                    </>
                )}
        </Page>
    )
}

/** How to set up an instance whose App reaches none of the reader's repositories yet. */
function Setup({ management }: { management: Management }) {
    return (
        <section className="manage-section">
            <h2>Set up Laneway Tours</h2>
            <p className="manage-lead">
                A tour walks a reviewer through a pull request, or a stack of them: what changed and why, the decisions worth questioning, and every file's
                diff. Once this instance's GitHub App is installed on your repositories, their tours are listed here.
            </p>
            <ol className="manage-steps">
                <li>
                    <h3>Install the GitHub App</h3>
                    {management.appUrl
                        ? (
                            <>
                                <p>
                                    Install this instance's GitHub App on your organization, choosing the repositories whose tours it may hold. Tours can be
                                    published only for those, and only by someone who can write to them.
                                </p>
                                <Link className="react-aria-Button button-base" data-variant="accent" href={`${management.appUrl}/installations/new`}>
                                    <GitHubIcon />
                                    <span>Install on GitHub</span>
                                </Link>
                            </>
                        )
                        : (
                            <p>
                                Ask whoever runs this instance to install its GitHub App on your organization, choosing the repositories whose tours it may
                                hold. Tours can be published only for those, and only by someone who can write to them.
                            </p>
                        )}
                    <p className="manage-note">Installed already? Its repositories show here once it's installed on one you can read.</p>
                </li>
                <AuthorSteps management={management} />
            </ol>
        </section>
    )
}

/** How each author publishes, once the App is installed. */
function Publishing({ management }: { management: Management }) {
    return (
        <section className="manage-section">
            <h2>Publishing tours</h2>
            <p className="manage-lead">Tours can be published for the repositories above, by someone who can write to them.</p>
            <ol className="manage-steps">
                <AuthorSteps management={management} />
            </ol>
        </section>
    )
}

function AuthorSteps({ management }: { management: Management }) {
    return (
        <>
            <li>
                <h3>Give your agent the tour skill</h3>
                <p>The laneway-tour skill writes a tour of a pull request, a branch, or a stack of them, and publishes it here.</p>
                <Command text="npx skills add soxtoby/Laneway --skill laneway-tour" />
            </li>
            <li>
                <h3>Ask your agent for a tour, and to publish it here</h3>
                <p>
                    Name this instance in your prompt, as these do, and say whether to publish here from now on. Your agent publishes the tour and puts its
                    address in the pull request's description.
                    {management.github != "https://github.com" && ` This instance signs in at ${management.github}: say so when your agent asks.`}
                </p>
                <p className="manage-prompt-label">As your agent opens a pull request:</p>
                <Command prompt text={`Open a pull request for this branch, then write a Laneway tour of it and publish the tour to ${management.origin}`} />
                <p className="manage-prompt-label">For a pull request that's open already:</p>
                <Command prompt text={`Write a Laneway tour of pull request #<number> and publish it to ${management.origin}`} />
            </li>
            <li>
                <h3>Enter GitHub's code yourself</h3>
                <p>
                    The first time your agent publishes here, it gives you a code to enter at GitHub, beside this address. Entering it is how you agree to send
                    tours here, so don't leave it to your agent. You stay signed in for up to six months.
                </p>
            </li>
        </>
    )
}

/** A command to run, or with `prompt`, what to ask an agent, with a button that copies it. */
function Command({ text, prompt = false }: { text: string; prompt?: boolean }) {
    let copy = () =>
        void navigator.clipboard.writeText(text).then(
            () => queue.add({ title: "Copied" }, { timeout: 2000 }),
            () => queue.add({ title: `The ${prompt ? "prompt" : "command"} couldn't be copied` }, { timeout: 4000 }),
        )
    return (
        <div className="manage-command" data-prompt={prompt || undefined}>
            <code>{text}</code>
            <IconButton label="Copy" small onPress={copy}>
                <CopyIcon />
            </IconButton>
        </div>
    )
}

function InstallationTours({ installation, onDelete }: { installation: Installation; onDelete: DeleteTour }) {
    let toured = installation.repositories.filter(repository => repository.tours.length)
    let untoured = installation.repositories.filter(repository => !repository.tours.length)
    return (
        <section className="manage-section">
            <div className="manage-section-header">
                <h2>{installation.account}</h2>
                {installation.settingsUrl && (
                    <Hint text={`Choose which of ${installation.account}'s repositories the GitHub App reaches, on GitHub`}>
                        <a className="manage-link-button" href={installation.settingsUrl} target="_blank" rel="noopener noreferrer">Choose repositories ↗</a>
                    </Hint>
                )}
            </div>
            {toured.length == 0 && <p className="manage-note">No tours here yet.</p>}
            {toured.map(repository => <RepositoryTours key={repository.name} repository={repository} onDelete={onDelete} />)}
            {untoured.length > 0 && (
                <Disclosure className="react-aria-Disclosure manage-untoured" defaultExpanded={toured.length == 0}>
                    <DisclosureHeader>
                        {untoured.length} {untoured.length == 1 ? "repository" : "repositories"} without tours
                    </DisclosureHeader>
                    <DisclosurePanel>
                        <ul>
                            {untoured.map(repository => (
                                <li key={repository.name}>
                                    <a href={repository.url} target="_blank" rel="noopener noreferrer">{repository.name}</a>
                                </li>
                            ))}
                        </ul>
                    </DisclosurePanel>
                </Disclosure>
            )}
        </section>
    )
}

function RepositoryTours({ repository, onDelete }: { repository: Repository; onDelete: DeleteTour }) {
    return (
        <div className="manage-repository">
            <h3>
                <a href={repository.url} target="_blank" rel="noopener noreferrer">{repository.name}</a>
                {!repository.canWrite && (
                    <Hint text="You can read this repository's tours. Only someone who can write to it can publish them.">
                        <span className="manage-tag">Read only</span>
                    </Hint>
                )}
            </h3>
            <ul className="manage-tours">
                {repository.tours.map(tour => <TourRow key={tour.id} tour={tour} onDelete={onDelete} />)}
            </ul>
        </div>
    )
}

let kept =
    "A tour is deleted three days after its last pull request closes, 30 days after it's published if they'd closed before or it has none, and once no one has opened it for 30 days."

function TourRow({ tour, onDelete }: { tour: ListedTour; onDelete: DeleteTour }) {
    return (
        <li className="manage-tour">
            <div className="manage-tour-heading">
                <a className="manage-tour-title" href={`/t/${tour.id}`}>{tour.title}</a>
                <span className="manage-stack">
                    {tour.stack.map(entry =>
                        entry.closed
                            ? (
                                <Hint key={entry.label} text={`${entry.label} has closed`}>
                                    <span className="manage-chip" data-closed>{entry.label}</span>
                                </Hint>
                            )
                            : <span key={entry.label} className="manage-chip">{entry.label}</span>
                    )}
                </span>
                {tour.canDelete && (
                    <IconButton label="Delete tour" small className="manage-tour-delete" onPress={() => onDelete(tour)}>
                        <DeleteIcon />
                    </IconButton>
                )}
            </div>
            <div className="manage-tour-meta">
                <span>Published by {tour.publisher} on {day(tour.publishedAt)}</span>
                <span>{tour.openedAt ? `Last opened ${day(tour.openedAt)}` : "Not opened yet"}</span>
                <Hint text={kept}>
                    <span>Kept until {day(tour.keptUntil)}</span>
                </Hint>
                {tour.standing == "unchecked" && (
                    <Hint text="GitHub didn't have this tour's commits when it was published. It's checked again as it's read.">
                        <span className="manage-warning">Not checked against GitHub</span>
                    </Hint>
                )}
                {tour.standing == "mismatch" && <span className="manage-warning">Doesn't match its commits on GitHub</span>}
            </div>
        </li>
    )
}

function day(iso: string) {
    return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" })
}

async function show() {
    try {
        let response = await fetch("/api/manage")
        // Signed out, the page offers to sign in rather than going to GitHub at once, which a failed sign-in would repeat.
        if (response.status == 401)
            return root.render(<SignedOut />)
        let body = await response.json() as Management & { error?: string }
        if (!response.ok)
            return root.render(<Failed message={body.error ?? `The instance answered ${response.status}.`} />)
        root.render(<Manage management={body} />)
    } catch (error) {
        root.render(<Failed message={error instanceof Error ? error.message : String(error)} />)
    }
}

void show()
