import { Button } from "@laneway/ui/kit/Button"
import { Tooltip, TooltipTrigger } from "@laneway/ui/kit/Tooltip"
import type { ReactNode } from "react"
import { stackKey, stackLabel, type Tour } from "../../../tour/format"
import { FileCard, PullRequestChip } from "./file-card"
import { Prose } from "./prose"
import { ScreenArea } from "./screens"
import { useTour } from "./tour-context"
import { type Page, tierLabels } from "./tour-data"

type Stop = Tour["stops"][number]
type Decision = NonNullable<Stop["decisions"]>[number]

export function PageContent({ page, index, localSnapshot }: { page: Page; index: number; localSnapshot: boolean }) {
    return page.kind == "overview"
        ? <Overview index={index} localSnapshot={localSnapshot} />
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

/**
 * The goal, how risky merging is, the issue, the stack when there's more than one entry, each document's diff, a walk
 * through the app or why there isn't one, and every decision.
 */
function Overview({ index, localSnapshot }: { index: number; localSnapshot: boolean }) {
    let { controller } = useTour()
    let tour = controller.tour
    let decisions = tour.stops.flatMap((stop, at) => (stop.decisions ?? []).map(decision => ({ decision, step: at + 1, title: stop.title })))
    let walk = tour.overview.walkStart && tour.screens.length > 0
    let documents = controller.cards(index)
    let [only] = tour.stack
    return (
        <>
            <PageHead mark="◎" tone="overview" title="Overview" />
            {localSnapshot && <span className="tour-section-note">Local snapshot of the diff at generation time.</span>}
            <div className="tour-narrative">
                <Prose className="tour-goal" text={tour.overview.goal} />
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
                    {tour.stack.length > 1
                        ? (
                            <div>
                                <span className="tour-fact-label">Stack</span>
                                {tour.stack.map((pr, at) => (
                                    <span key={stackKey(pr)}>
                                        {at > 0 && " → "}
                                        {pr.url ? <WebLink url={pr.url}>{stackLabel(stackKey(pr))}</WebLink> : stackLabel(stackKey(pr))} {pr.title}
                                    </span>
                                ))}
                                {tour.stack.filter(pr => pr.note).map(pr => (
                                    <span key={stackKey(pr)} className="tour-stack-note">{` ⚠ ${stackLabel(stackKey(pr))}: ${pr.note}`}</span>
                                ))}
                            </div>
                        )
                        : only?.note && (
                            <div>
                                <span className="tour-fact-label">Note</span>
                                <span className="tour-stack-note">{`⚠ ${only.note}`}</span>
                            </div>
                        )}
                </div>
            </div>
            {tour.documents.map((document, at) => (
                <Section key={document.file} title={document.title} note={document.label}>
                    <FileCard card={documents[at]!} />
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
            {!tour.screens.length && tour.overview.noScreens && (
                <Section title="In the app">
                    <p className="tour-ui-note">No screens of the app. {tour.overview.noScreens}</p>
                </Section>
            )}
            {decisions.length > 0 && (
                <Section
                    title="Decisions a reviewer might question"
                    note={`${decisions.length} across ${new Set(decisions.map(entry => entry.step)).size} steps`}
                >
                    <ul className="tour-decisions">
                        {decisions.map(({ decision, step, title }, at) => (
                            <li key={at}>
                                <TooltipTrigger>
                                    <Button variant="quiet" className="tour-step-link" onPress={() => controller.goPage(step)}>Step {step} →</Button>
                                    <Tooltip>{`Go to step ${step}: ${title}`}</Tooltip>
                                </TooltipTrigger>{" "}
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
            <b>
                <Prose text={decision.choice} inline />
            </b>{" "}
            {decision.inferred && <span className="tour-inferred">Not stated in the PR</span>} <Prose text={decision.why} inline />
            <span className="tour-tradeoff">
                <span className="tour-tradeoff-label">Trade-off:</span> <Prose text={decision.tradeoff} inline />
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
                <Prose className="tour-why" text={stop.why} />
                {stop.points && stop.points.length > 0 && (
                    <ul className="tour-points">
                        {stop.points.map((point, at) => (
                            <li key={at}>
                                <Prose text={point} />
                            </li>
                        ))}
                    </ul>
                )}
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
                    {stop.ui && <Prose className="tour-ui-note" text={stop.ui} />}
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
