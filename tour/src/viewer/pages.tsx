import { MarkdownDiff, type MarkdownReader } from "@laneway/diff-view/markdown-diff"
import type { FileDiffPage } from "@laneway/shared"
import { Button } from "@laneway/ui/kit/Button"
import type { ReactNode } from "react"
import { stackKey, stackLabel, type Tour } from "../format"
import { FileCard, PullRequestChip } from "./file-card"
import { ScreenArea } from "./screens"
import { useTour } from "./tour-context"
import { type Page, tierLabels } from "./tour-data"

type Stop = Tour["stops"][number]
type Decision = NonNullable<Stop["decisions"]>[number]

export function PageContent({ page, index }: { page: Page; index: number }) {
    return page.kind == "overview"
        ? <Overview />
        : page.kind == "stop"
        ? <StopPage stop={page.stop} number={page.number} index={index} />
        : <AllFiles index={index} />
}

function PageHead({ mark, tone, title }: { mark: ReactNode; tone: string; title: string }) {
    return (
        <div className="tour-stop-head">
            <span className={`tour-num ${tone}`} aria-hidden="true">{mark}</span>
            <h2>{title}</h2>
        </div>
    )
}

function Section({ title, note, action, children }: { title: string; note?: ReactNode; action?: ReactNode; children: ReactNode }) {
    return (
        <section className="tour-section" aria-label={title}>
            <div className="tour-section-head">
                <h3>{title}</h3>
                {note && <span className="tour-section-note">{note}</span>}
                {action}
            </div>
            {children}
        </section>
    )
}

/** The goal, how risky merging is, the issue, the stack, its documents, a walk through the app, and every decision. */
function Overview() {
    let { controller } = useTour()
    let tour = controller.tour
    let decisions = tour.stops.flatMap((stop, index) => (stop.decisions ?? []).map(decision => ({ decision, step: index + 1 })))
    let walk = tour.overview.walkStart && tour.screens.length > 0
    return (
        <>
            <PageHead mark="◎" tone="overview" title="Overview" />
            <div className="tour-narrative">
                <p className="tour-goal">{tour.overview.goal}</p>
                <div className="tour-facts">
                    <div>
                        <span className="tour-fact-label">Merge risk</span>
                        {tour.overview.risk}
                    </div>
                    {tour.overview.issue && (
                        <div>
                            <span className="tour-fact-label">Issue</span>
                            {tour.overview.issue}
                        </div>
                    )}
                    <div>
                        <span className="tour-fact-label">Stack</span>
                        {tour.stack.map((pr, index) => (
                            <span key={stackKey(pr)}>
                                {index > 0 && " → "}
                                {pr.url ? <WebLink url={pr.url}>{stackLabel(stackKey(pr))}</WebLink> : stackLabel(stackKey(pr))} {pr.title}
                            </span>
                        ))}
                        {tour.stack.filter(pr => pr.note).map(pr => (
                            <span key={stackKey(pr)} className="tour-stack-note">{` ⚠ ${stackLabel(stackKey(pr))}: ${pr.note}`}</span>
                        ))}
                    </div>
                </div>
            </div>
            {tour.documents.map(document => (
                <Section
                    key={document.file}
                    title={document.title}
                    action={document.url && <WebLink className="tour-btn" url={document.url}>{document.label ?? "On GitHub"} ↗</WebLink>}
                >
                    <article className="tour-doc">
                        <TourDocument document={document} />
                    </article>
                </Section>
            ))}
            {walk && (
                <Section title="In the app">
                    <p className="tour-ui-note">
                        {tour.overview.walkIntro && `${tour.overview.walkIntro} `}The side column shows where you are in the app, and which code each screen
                        runs.
                    </p>
                    <ScreenArea />
                </Section>
            )}
            {decisions.length > 0 && (
                <Section
                    title="Decisions a reviewer might question"
                    note={`${decisions.length} across ${new Set(decisions.map(entry => entry.step)).size} steps`}
                >
                    <ul className="tour-decisions">
                        {decisions.map(({ decision, step }, index) => (
                            <li key={index}>
                                <Button variant="quiet" className="tour-step-link" onPress={() => controller.goPage(step)}>Step {step}</Button>{" "}
                                <DecisionText decision={decision} />
                            </li>
                        ))}
                    </ul>
                </Section>
            )}
        </>
    )
}

function DecisionText({ decision }: { decision: Decision }) {
    return (
        <>
            <b>{decision.choice}</b> {decision.inferred && <span className="tour-inferred">Not stated in the PR</span>} {decision.why}
            <span className="tour-tradeoff">
                <span>Trade-off:</span> {decision.tradeoff}
            </span>
        </>
    )
}

/** A stop: why it exists and what changed, the decisions to question, where it is in the app, and its files. */
function StopPage({ stop, number, index }: { stop: Stop; number: number; index: number }) {
    let { controller } = useTour()
    let cards = controller.cards(index)
    let key = cards.filter(card => !card.collapsed).length
    return (
        <>
            <PageHead mark={number} tone={stop.tier == "look" ? "look" : ""} title={stop.title} />
            <div className="tour-stop-chips">
                <span className={`tour-tier ${stop.tier}`}>{tierLabels[stop.tier]}</span>
                {stop.pr != undefined && <PullRequestChip pr={stop.pr} />}
            </div>
            <div className="tour-narrative">
                <p className="tour-why">{stop.why}</p>
                {stop.points && stop.points.length > 0 && <ul className="tour-points">{stop.points.map((point, at) => <li key={at}>{point}</li>)}</ul>}
            </div>
            {stop.decisions && stop.decisions.length > 0 && (
                <Section title="Decisions a reviewer might question">
                    <ul className="tour-decisions">
                        {stop.decisions.map((decision, at) => (
                            <li key={at}>
                                <DecisionText decision={decision} />
                            </li>
                        ))}
                    </ul>
                </Section>
            )}
            {(stop.ui || stop.screens?.length) && (
                <Section title="In the app">
                    {stop.ui && <p className="tour-ui-note">{stop.ui}</p>}
                    {stop.screens?.length ? <ScreenArea /> : null}
                </Section>
            )}
            <Section title="Files, in the map's order" note={`${key} with diffs · ${cards.length - key} related, collapsed`}>
                <div className="tour-files">{cards.map(card => <FileCard key={card.id} card={card} />)}</div>
            </Section>
        </>
    )
}

function AllFiles({ index }: { index: number }) {
    let { controller } = useTour()
    return (
        <>
            <PageHead mark="≡" tone="supporting" title="All files" />
            <div className="tour-narrative">
                <p className="tour-why">Every file in the stack as a full diff, in the map's order, then the documents and the other files.</p>
            </div>
            <section className="tour-section">
                <div className="tour-files">{controller.cards(index).map(card => <FileCard key={card.id} card={card} />)}</div>
            </section>
        </>
    )
}

/** A document as it renders, through the same Markdown rendering as Laneway's diffs, which shows a new one whole. */
function TourDocument({ document }: { document: Tour["documents"][number] }) {
    let { controller, host } = useTour()
    let file = controller.tour.files[document.file]!
    let page = documentPages.get(document) ?? {
        source: { kind: "commit", objectId: file.sha },
        file: { path: file.path, status: "added", staged: false, unstaged: false, untracked: false, ignored: false, conflicted: false },
        view: "combined",
        version: document.file,
        lines: [],
        summary: [],
        selectable: false,
    } satisfies FileDiffPage
    documentPages.set(document, page)
    let reader: MarkdownReader = {
        readMarkdown: async () => ({ new: document.markdown }),
        readMarkdownPicture: async () => ({ state: "unavailable", reason: "A tour doesn't carry a document's pictures." }),
        readRemoteImage: async () => ({ ok: false, reason: "A tour doesn't load pictures from the web." }),
        openLink: host.openLink,
        // A link within the repository opens its file's page beside the document's, at the same commit.
        resolveLink: href => {
            let resolved = document.url ? URL.parse(href, document.url) : undefined
            return resolved?.protocol == "https:" ? resolved.href : undefined
        },
    }
    return <MarkdownDiff page={page} layout="unified" reader={reader} />
}

let documentPages = new WeakMap<object, FileDiffPage>()

/** A link to a page on the web, which leaves the viewer however its host opens pages. */
function WebLink({ url, className, children }: { url: string; className?: string; children: ReactNode }) {
    let { host } = useTour()
    return (
        <a
            className={className}
            href={url}
            onClick={event => {
                event.preventDefault()
                host.openLink(url)
            }}
        >
            {children}
        </a>
    )
}
