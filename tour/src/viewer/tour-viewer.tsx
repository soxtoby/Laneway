import { Button } from "@laneway/ui/kit/Button"
import { Dialog, Heading } from "@laneway/ui/kit/Dialog"
import { Form } from "@laneway/ui/kit/Form"
import { Menu, MenuItem, MenuTrigger } from "@laneway/ui/kit/Menu"
import { Modal } from "@laneway/ui/kit/Modal"
import { TextField } from "@laneway/ui/kit/TextField"
import { queue } from "@laneway/ui/kit/Toast"
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react"
import { Button as AriaButton } from "react-aria-components"
import { stackKey } from "../format"
import { CodeMap } from "./code-map"
import { PullRequestChip, Stat } from "./file-card"
import { PageContent } from "./pages"
import { AppFlow } from "./screens"
import { TourContext, type TourHost, type TourScope, type TourStanding, useTour } from "./tour-context"
import type { TourController } from "./tour-controller"
import { displayPath, pageTitle, tierLabels, tiers } from "./tour-data"

export type { TourHost, TourStanding } from "./tour-context"

interface TourViewerProps {
    controller: TourController
    host: TourHost
    /**
     * Where J, K, and Escape act: anywhere on the page, or, given an element, only while focus is within it, as when
     * the viewer shares a window with other views and the view holding it takes focus.
     */
    keyScope?: RefObject<HTMLElement | null>
    /** How the tour stands against its commits, once its host has checked it. */
    standing?: TourStanding
}

/**
 * A Tour: the overview, each stop, and every file, with the stops listed beside them and, in a column that stays put,
 * where the reader is in the app and in the code. J and K move between pages, and Escape goes back to where the
 * map or a name was followed from. Narrow, it shows the page alone, with the pages in a menu.
 *
 * A host page shows the kit's toasts, and loads `viewer.css` and diff-view's stylesheet after its own.
 */
export function TourViewer({ controller, host, keyScope, standing }: TourViewerProps) {
    let snapshot = useSyncExternalStore(controller.subscribe, controller.snapshot)
    let tour = controller.tour
    let scroller = useRef<HTMLElement>(null)
    let [hovered, setHovered] = useState<string>()
    let [here, setHere] = useState<string>()
    let scope = useMemo<TourScope>(() => ({
        controller,
        host,
        scroller,
        hover: node => setHovered(node),
        notify: message => void queue.add({ title: message }, { timeout: 2200 }),
    }), [controller, host])
    let page = controller.pages[snapshot.page]!
    let stop = page.kind == "stop" ? page.stop : undefined
    let inStop = new Set(stop?.nodes ?? [])
    let screen = tour.screens.find(candidate => candidate.id == snapshot.screens.screen)

    // The file being read is the last whose top has passed a line a little way down the column.
    let frame = useRef(0)
    let spy = () => {
        cancelAnimationFrame(frame.current)
        frame.current = requestAnimationFrame(() => {
            let element = scroller.current
            if (!element)
                return
            let view = element.getBoundingClientRect()
            let line = view.top + Math.min(220, view.height * 0.3)
            let files = [...element.querySelectorAll<HTMLElement>(".tour-file[data-node]")]
            let reading = files.filter(file => file.getBoundingClientRect().top <= line).at(-1)
            let past = files.at(-1) && files.at(-1)!.getBoundingClientRect().bottom < view.top
            setHere(past ? undefined : reading?.dataset.node)
        })
    }
    useEffect(() => () => cancelAnimationFrame(frame.current), [])

    // A page opens where it was left, or at its top, unless it opens at a file. Its diffs hold their room from their
    // own effects, which run first, so the place is there to return to. A viewer hidden and shown again, which runs its
    // effects again, stays where the reader left it.
    let opened = `${snapshot.page}:${snapshot.back?.page ?? ""}`
    let placed = useRef<string>(undefined)
    useEffect(() => {
        let element = scroller.current
        if (placed.current != opened && element && !controller.snapshot().target)
            element.scrollTop = controller.snapshot().scrollTop
        placed.current = opened
        spy()
    }, [opened, controller])

    useEffect(() => {
        let keyed = (event: KeyboardEvent) => {
            let target = event.target instanceof Element ? event.target : undefined
            if (
                event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || target?.closest("input, textarea, [contenteditable], [role=dialog]")
            ) {
                return
            }
            let current = controller.snapshot()
            if (event.key == "Escape" && current.back) {
                // Going back is Escape's first use here, before anything around the viewer takes it.
                event.preventDefault()
                controller.back()
            } else if (event.key == "j")
                controller.goPage(current.page + 1)
            else if (event.key == "k")
                controller.goPage(current.page - 1)
        }
        let target = keyScope ? keyScope.current : window
        target?.addEventListener("keydown", keyed as EventListener)
        return () => target?.removeEventListener("keydown", keyed as EventListener)
    }, [controller, keyScope])

    return (
        <TourContext value={scope}>
            <div className="tour">
                <header className="tour-topbar">
                    <PagesMenu current={snapshot.page} />
                    <h1>{tour.title}</h1>
                    <div className="tour-stack">
                        {tour.stack.map((pr, index) => (
                            <span key={stackKey(pr)} className="tour-stack-entry">
                                {index > 0 && <span className="tour-stack-arrow" aria-hidden="true">→</span>}
                                <StackLink url={pr.url}>
                                    <PullRequestChip pr={stackKey(pr)} />
                                    {pr.side && <span>{pr.side}</span>}
                                    <span className="tour-stat">{`${pr.stat.files} ${pr.stat.files == 1 ? "file" : "files"},`}</span>
                                    <Stat added={pr.stat.added} removed={pr.stat.removed} />
                                </StackLink>
                                {host.stackStatus?.(stackKey(pr))}
                            </span>
                        ))}
                    </div>
                    <span className="tour-spacer" />
                    {!host.fileTools && <LocalRootButton />}
                    <StandingNotice standing={standing} />
                </header>
                <div className="tour-layout">
                    <nav className="tour-nav" aria-label="Pages">
                        <NavItem index={0} current={snapshot.page} mark="◎" tone="overview" title="Overview" />
                        {tiers.map(tier =>
                            tour.stops.some(candidate => candidate.tier == tier) && (
                                <div key={tier}>
                                    <h3>{tierLabels[tier]}</h3>
                                    {tour.stops.map((candidate, index) =>
                                        candidate.tier == tier && (
                                            <NavItem
                                                key={candidate.id}
                                                index={index + 1}
                                                current={snapshot.page}
                                                mark={index + 1}
                                                tone={tier == "look" ? "look" : ""}
                                                title={candidate.title}
                                            />
                                        )
                                    )}
                                </div>
                            )
                        )}
                        <h3>Everything</h3>
                        <NavItem index={controller.pages.length - 1} current={snapshot.page} mark="≡" tone="supporting" title="All files (full diff)" />
                    </nav>
                    <main ref={scroller} className="tour-main" onScroll={spy}>
                        {snapshot.back && (
                            <div className="tour-back-bar">
                                <Button variant="secondary" onPress={controller.back}>← Back to {pageTitle(controller.pages[snapshot.back.page]!)}</Button>
                                <span>
                                    Opened from the map · <kbd>Esc</kbd>
                                </span>
                            </div>
                        )}
                        <PageContent key={opened} page={page} index={snapshot.page} />
                        <div className="tour-page-nav">
                            <Button variant="secondary" isDisabled={snapshot.page == 0} onPress={() => controller.goPage(snapshot.page - 1)}>← Previous</Button>
                            <span>
                                <kbd>J</kbd> / <kbd>K</kbd> next and previous step
                            </span>
                            <Button
                                variant="secondary"
                                isDisabled={snapshot.page == controller.pages.length - 1}
                                onPress={() => controller.goPage(snapshot.page + 1)}
                            >
                                Next →
                            </Button>
                        </div>
                    </main>
                    <aside className="tour-side">
                        <AppFlow inStop={stop?.screens ?? []} />
                        <CodeMap inStop={inStop} path={screen?.path?.length ? new Set(screen.path) : undefined} here={here} hovered={hovered} />
                    </aside>
                </div>
                <DefinitionChooser />
            </div>
        </TourContext>
    )
}

function StackLink({ url, children }: { url?: string; children: ReactNode }) {
    let { host } = useTour()
    return url
        ? (
            <a
                className="tour-stack-pr"
                href={url}
                onClick={event => {
                    event.preventDefault()
                    host.openLink(url)
                }}
            >
                {children}
            </a>
        )
        : <span className="tour-stack-pr">{children}</span>
}

function NavItem({ index, current, mark, tone, title }: { index: number; current: number; mark: ReactNode; tone: string; title: string }) {
    let { controller } = useTour()
    return (
        <AriaButton
            className={index == current ? `tour-nav-item ${tone} on` : `tour-nav-item ${tone}`}
            aria-current={index == current ? "page" : undefined}
            onPress={() => controller.goPage(index)}
        >
            <b aria-hidden="true">{mark}</b>
            <span>{title}</span>
        </AriaButton>
    )
}

/** The pages, for a viewer too narrow to list them beside the page. */
function PagesMenu({ current }: { current: number }) {
    let { controller } = useTour()
    let titles = ["Overview", ...controller.tour.stops.map((stop, index) => `${index + 1}. ${stop.title}`), "All files (full diff)"]
    return (
        <MenuTrigger>
            <Button variant="secondary" className="tour-pages-menu">Pages</Button>
            <Menu aria-label="Pages" selectionMode="single" selectedKeys={[String(current)]} onAction={key => controller.goPage(Number(key))}>
                {titles.map((title, index) => <MenuItem key={index} id={String(index)}>{title}</MenuItem>)}
            </Menu>
        </MenuTrigger>
    )
}

/** The folder of the reader's checkout, where VS Code links open files, chosen once and remembered. */
function LocalRootButton() {
    let { controller } = useTour()
    let root = useSyncExternalStore(controller.subscribe, () => controller.snapshot().localRoot)
    let [open, setOpen] = useState(false)
    let [value, setValue] = useState("")
    return (
        <>
            <Button
                variant="secondary"
                onPress={() => {
                    setValue(root ?? "")
                    setOpen(true)
                }}
            >
                VS Code folder: {root ?? "not set"}
            </Button>
            <Modal isOpen={open} isDismissable onOpenChange={setOpen}>
                <Dialog aria-label="VS Code folder">
                    <Heading slot="title">VS Code folder</Heading>
                    <Form
                        onSubmit={event => {
                            event.preventDefault()
                            if (value.trim())
                                controller.setLocalRoot(value.trim())
                            setOpen(false)
                        }}
                    >
                        <TextField
                            label="Your checkout of this repository"
                            description="VS Code links open files there, so it should be on the pull request's branch."
                            value={value}
                            onChange={setValue}
                            autoFocus
                        />
                        <div className="tour-dialog-actions">
                            <Button variant="secondary" onPress={() => setOpen(false)}>Cancel</Button>
                            <Button type="submit" variant="accent">Save</Button>
                        </div>
                    </Form>
                </Dialog>
            </Modal>
        </>
    )
}

/** The places a name is defined, when there are several, matched by name alone. */
function DefinitionChooser() {
    let scope = useTour()
    let { controller } = scope
    let chooser = useSyncExternalStore(controller.subscribe, () => controller.snapshot().chooser)
    return (
        <Modal isOpen={!!chooser} isDismissable onOpenChange={open => open || controller.closeChooser()}>
            <Dialog aria-label="Definitions" className="react-aria-Dialog tour-chooser">
                <Heading slot="title">
                    {chooser?.name} is defined in {chooser?.definitions.length} places <span>(matched by name only)</span>
                </Heading>
                {chooser?.definitions.map(definition => (
                    <AriaButton
                        key={`${definition.file}:${definition.line}`}
                        className="tour-chooser-item"
                        onPress={() => controller.choose(definition, scope.scroller.current?.scrollTop ?? 0)}
                    >
                        {displayPath(controller.tour, definition.path)}
                        <span>:{definition.line}</span>
                    </AriaButton>
                ))}
            </Dialog>
        </Modal>
    )
}

/** Says when a tour couldn't be checked against its commits, or doesn't match them, and what doesn't. */
function StandingNotice({ standing }: { standing: TourStanding | undefined }) {
    if (standing?.state == "unchecked")
        return <p className="tour-standing" role="status">{`Not checked against its commits, which aren't ${standing.where} yet.`}</p>
    if (standing?.state != "mismatch")
        return null
    return (
        <details className="tour-standing" data-state="mismatch" role="status">
            <summary>{`This tour doesn't match its commits ${standing.where}.`}</summary>
            <ul>{standing.problems.map(problem => <li key={problem}>{problem}</li>)}</ul>
        </details>
    )
}
