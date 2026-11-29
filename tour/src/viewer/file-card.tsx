import { DiffLines, type DiffLinesHandle } from "@laneway/diff-view/diff-lines"
import type { FileDiffPage } from "@laneway/shared"
import { Hint } from "@laneway/ui/controls"
import { Button } from "@laneway/ui/kit/Button"
import { SegmentedControl, SegmentedControlItem } from "@laneway/ui/kit/SegmentedControl"
import { type RefObject, useEffect, useRef } from "react"
import { type StackKey, stackLabel, type TourExcerpt, type TourFile } from "../format"
import { patchLines } from "../patch"
import { scrollTopOf, useTour, useTourValue } from "./tour-context"
import { type Card, definitions, displayPath, prIndex } from "./tour-data"

type Mode = "focus" | "full"

/**
 * A file on a page: its path, pull request, and change, what it does now, its tools, and its diff, focused on the
 * lines that matter or whole. A related file collapses to its path and what changed. Its node on the code map is
 * marked while the pointer is over it.
 */
export function FileCard({ card }: { card: Card }) {
    let scope = useTour()
    let { controller, hover } = scope
    let changed = useTourValue(snapshot => snapshot.cards[card.id])
    let target = useTourValue(snapshot => snapshot.target)
    let { mode, collapsed } = changed ?? { mode: card.mode, collapsed: card.collapsed }
    let section = useRef<HTMLElement>(null)
    let diff = useRef<DiffLinesHandle>(null)
    let aimed = target?.card == card.id ? target : undefined
    useReveal(section, diff, aimed, scope.notify)
    let { file, view } = card
    let focus = view.focus
    // A focused card without lines to focus on shows the whole file, or, for a changed one, offers its whole diff.
    let showing: Mode | "offer" = mode == "focus" && !focus ? (file.patch ? "offer" : "full") : mode
    let enter = () => card.node && hover(card.node)
    let leave = () => card.node && hover(undefined)
    if (collapsed) {
        return (
            <section ref={section} id={card.id} className="tour-file collapsed" data-node={card.node} onPointerEnter={enter} onPointerLeave={leave}>
                <Button variant="quiet" className="tour-file-row" onPress={() => controller.setCard(card.id, { collapsed: false })}>
                    <span className="tour-caret" aria-hidden="true">▸</span>
                    <FileHeading file={file} unchanged="not changed" />
                </Button>
                {card.summary && <div className="tour-file-desc">{card.summary}</div>}
            </section>
        )
    }
    let whole = file.patch ? "Full diff" : "Whole file"
    return (
        <section ref={section} id={card.id} className="tour-file" data-node={card.node} onPointerEnter={enter} onPointerLeave={leave}>
            <div className="tour-file-head">
                {card.node && (
                    <Button
                        variant="quiet"
                        className="tour-caret"
                        aria-label={`Collapse ${file.path}`}
                        onPress={() => controller.setCard(card.id, { collapsed: true })}
                    >
                        ▾
                    </Button>
                )}
                <FileHeading file={file} unchanged="affected, not changed" />
                <span className="tour-spacer" />
                <SegmentedControl
                    aria-label="Lines shown"
                    selectedKeys={showing == "offer" ? [] : [showing]}
                    onSelectionChange={keys => {
                        let chosen = [...keys][0]
                        if (chosen == "focus" || chosen == "full")
                            controller.setCard(card.id, { mode: chosen })
                    }}
                >
                    <SegmentedControlItem id="focus" isDisabled={!focus}>Focused</SegmentedControlItem>
                    <SegmentedControlItem id="full">{whole}</SegmentedControlItem>
                </SegmentedControl>
            </div>
            {card.summary && <div className="tour-file-desc">{card.summary}</div>}
            <FileTools file={file} line={focus?.lines[0] ?? file.hunkLines[0] ?? 1} />
            {file.binary
                ? <div className="tour-empty-diff">A binary file, which has no lines to show.</div>
                : showing == "offer"
                ? (
                    <div className="tour-empty-diff">
                        Generated or not worth reading line by line.{" "}
                        <Button variant="secondary" onPress={() => controller.setCard(card.id, { mode: "full" })}>Show full diff</Button>
                    </div>
                )
                : <TourDiff diff={diff} card={card} mode={showing} showFull={() => controller.setCard(card.id, { mode: "full" })} />}
        </section>
    )
}

/** A file's status, path, pull request, and how many lines it adds and removes. */
function FileHeading({ file, unchanged }: { file: TourFile; unchanged: string }) {
    let { controller } = useTour()
    let tour = controller.tour
    let path = displayPath(tour, file.path)
    let folder = path.split("/").slice(0, -1).join("/")
    let letter = { added: "A", modified: "M", deleted: "D", unchanged: "·" }[file.status]
    return (
        <>
            <Hint text={file.status}>
                <span className={`tour-status ${file.status}`}>{letter}</span>
            </Hint>
            <span className="tour-file-path">
                {folder && <span className="tour-dir">{folder}/</span>}
                <b>{path.split("/").at(-1)}</b>
            </span>
            {file.pr != undefined ? <PullRequestChip pr={file.pr} /> : <span className="tour-pr unchanged">{unchanged}</span>}
            {file.stat && <Stat {...file.stat} />}
        </>
    )
}

/** A stack entry's chip, in its colour: `#12` for a pull request, its branch otherwise. */
export function PullRequestChip({ pr }: { pr: StackKey }) {
    let { controller } = useTour()
    return <span className={`tour-pr tour-pr-${prIndex(controller.tour, pr) ?? "none"}`}>{stackLabel(pr)}</span>
}

export function Stat({ added, removed }: { added: number; removed: number }) {
    return (
        <span className="tour-stat">
            <span className="added">+{added}</span>
            {removed > 0 && <span className="removed">{` −${removed}`}</span>}
        </span>
    )
}

/** Opening the file in VS Code from the reader's checkout, copying its path, and its page on GitHub. */
function FileTools({ file, line }: { file: TourFile; line: number }) {
    let { host, notify } = useTour()
    let root = useTourValue(snapshot => snapshot.localRoot)
    let vscode = root && `vscode://file/${root.replaceAll("\\", "/").replace(/\/$/, "")}/${file.path}:${line}`
    return (
        <div className="tour-file-subbar">
            <span />
            <span className="tour-file-tools">
                {host.fileTools ? host.fileTools(file, line) : vscode
                    ? (
                        <Hint text={`Open in VS Code from ${root}`}>
                            <a className="tour-btn" href={vscode}>VS Code</a>
                        </Hint>
                    )
                    : (
                        <Hint text="Choose your checkout's folder in the top bar to open files in VS Code">
                            <span className="tour-btn" aria-disabled="true">VS Code</span>
                        </Hint>
                    )}
                {!host.fileTools && (
                    <Button
                        variant="secondary"
                        className="tour-btn"
                        onPress={() =>
                            void navigator.clipboard.writeText(file.path).then(() => notify(`Copied ${file.path}`), () => notify("Couldn't copy the path"))}
                    >
                        Copy path
                    </Button>
                )}
                {file.url && (
                    <Hint text={`Open on GitHub at ${file.sha.slice(0, 7)}`}>
                        <a
                            className="tour-btn"
                            href={file.url}
                            onClick={event => {
                                event.preventDefault()
                                host.openLink(file.url!)
                            }}
                        >
                            GitHub ↗
                        </a>
                    </Hint>
                )}
            </span>
        </div>
    )
}

/**
 * Brings a card into view when it's the target, and then a line of it, once its diff has drawn the line, marking the
 * line as it arrives. A line the card doesn't show is said so.
 */
function useReveal(
    section: RefObject<HTMLElement | null>,
    diff: RefObject<DiffLinesHandle | null>,
    target: { serial: number; line?: number } | undefined,
    notify: (message: string) => void,
) {
    let serial = target?.serial
    let line = target?.line
    // A viewer hidden and shown again runs its effects again, but a target is brought into view once.
    let handled = useRef<number>(undefined)
    useEffect(() => {
        let element = section.current
        if (serial == undefined || !element || handled.current == serial)
            return
        handled.current = serial
        element.scrollIntoView({ block: "start" })
        element.removeAttribute("data-arrived")
        void element.offsetWidth
        element.setAttribute("data-arrived", "")
        if (line == undefined)
            return
        // The diff draws once its language has loaded, so the line is looked for each frame for a while.
        let frames = 0
        let frame = requestAnimationFrame(function look() {
            if (diff.current?.reveal(line))
                return
            if (++frames < 120)
                frame = requestAnimationFrame(look)
            else
                notify(`Line ${line} isn't in this view`)
        })
        return () => cancelAnimationFrame(frame)
    }, [serial, line, section, diff, notify])
}

let noLines: number[] = []
let selectNothing = () => {}

/** A card's diff: its focused lines with what each gap hides, or its whole diff with the focused lines marked. */
function TourDiff({ diff, card, mode, showFull }: { diff: RefObject<DiffLinesHandle | null>; card: Card; mode: Mode; showFull(): void }) {
    let scope = useTour()
    let { controller, host } = scope
    let { file, view } = card
    let focus = view.focus
    let page = diffPage(card, mode)
    let links = {
        linked: (name: string, line?: number) => definitions(controller.tour, name, view.file, line).length > 0,
        follow: (name: string, line?: number) => controller.follow(name, view.file, line, scrollTopOf(scope)),
    }
    if (mode == "focus" && focus) {
        let annotations = focus.gaps.map(gap => ({ side: gap.side, lineNumber: gap.lineNumber, content: <GapRow gap={gap} file={file} showFull={showFull} /> }))
        return (
            <div className="tour-diff">
                {(focus.lead.hidden > 0 || focus.lead.changed > 0) && <GapRow gap={focus.lead} file={file} showFull={showFull} />}
                <DiffLines
                    ref={diff}
                    page={page}
                    layout="unified"
                    wrap
                    showWhitespace={false}
                    selected={noLines}
                    select={selectNothing}
                    separators="plain"
                    annotations={annotations}
                    links={links}
                />
            </div>
        )
    }
    return (
        <div className="tour-diff">
            <DiffLines
                ref={diff}
                page={page}
                layout="unified"
                wrap
                showWhitespace={false}
                selected={noLines}
                select={selectNothing}
                {
                    // With the file's versions to read, the lines between hunks can be shown; without, they're counted.
                    ...host.readContext
                        ? { readContext: (_: unknown, signal: AbortSignal) => host.readContext!(file, signal) }
                        : { separators: "counted" as const }
                }
                {...focus ? { marked: { new: focus.lines, old: focus.deleted } } : {}}
                links={links}
            />
        </div>
    )
}

/** What a focused diff hides at one place, and the way to its whole diff. */
function GapRow({ gap, file, showFull }: { gap: Pick<TourExcerpt["lead"], "hidden" | "changed">; file: TourFile; showFull(): void }) {
    let changed = file.status == "modified" && gap.changed ? `, ${gap.changed} changed` : ""
    return (
        <div className="tour-gap">
            <span>⋯ {gap.hidden} {gap.hidden == 1 ? "line" : "lines"} hidden{changed}</span>
            <Button variant="quiet" className="tour-gap-show" onPress={showFull}>Show full diff</Button>
        </div>
    )
}

// A diff draws its lines again for another page object, so each card's pages are made once.
let pages = new WeakMap<Card, Partial<Record<Mode, FileDiffPage>>>()

function diffPage(card: Card, mode: Mode): FileDiffPage {
    let made = pages.get(card) ?? {}
    pages.set(card, made)
    return made[mode] ??= {
        source: { kind: "commit", objectId: card.file.sha },
        file: {
            path: card.file.path,
            status: card.file.status == "unchanged" ? "modified" : card.file.status,
            staged: false,
            unstaged: false,
            untracked: false,
            ignored: false,
            conflicted: false,
        },
        view: "combined",
        version: `${card.view.file}:${mode}`,
        lines: patchLines(mode == "focus" && card.view.focus ? card.view.focus.patch : card.file.patch ?? wholeFile(card.file.contents ?? "")),
        summary: [],
        selectable: false,
    }
}

/** An unchanged file as a patch of one hunk whose every line is context. */
function wholeFile(contents: string) {
    let lines = contents.split("\n")
    if (lines.at(-1) == "")
        lines.pop()
    return `@@ -1,${lines.length} +1,${lines.length} @@\n${lines.map(line => ` ${line}`).join("\n")}\n`
}
