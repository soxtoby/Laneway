import type { DiffLayout, FileDiffPage } from "@laneway/shared"
import { type MouseEvent, type RefObject, useEffect, useMemo, useRef } from "react"
import { Button as AriaButton } from "react-aria-components"
import { type StackKey, stackLabel, type TourExcerpt, type TourFile } from "../../../tour/format"
import { patchLines } from "../../../tour/patch"
import { AudioDiff } from "../../diffs/audio-diff"
import { isAudioPath } from "../../diffs/audio-files"
import { DiffLines, type DiffLinesHandle } from "../../diffs/diff-lines"
import { DiffControls, type DiffState } from "../../diffs/diff-panel"
import { ImageDiff, imageKey } from "../../diffs/image-diff"
import { isImagePath, preferredImageMode } from "../../diffs/image-files"
import { MarkdownDiff } from "../../diffs/markdown-diff"
import { isMarkdownPath, preferredMarkdownView } from "../../diffs/markdown-files"
import { Hint, IconButton } from "../../ui/controls"
import { ChevronDownIcon, CopyIcon, FileStatusIcon, GitHubIcon, VSCodeIcon } from "../../ui/icons"
import { Button } from "../../ui/kit/Button"
import { ChevronRight } from "../../ui/kit/icons"
import { SegmentedControl, SegmentedControlItem } from "../../ui/kit/SegmentedControl"
import { Prose } from "./prose"
import { scrollTopOf, useTour, useTourValue } from "./tour-context"
import { type Card, definitions, displayPath, prIndex } from "./tour-data"
import { markdownReader } from "./tour-diffs"

type Mode = "focus" | "full"

/**
 * A file on a page, laid out as a diff column lays out a file: its path and change with its tools beside them, what it
 * does now, a diff column's diff controls, and its diff, focused on the lines that matter or whole, a changed picture's
 * or audio file's versions, or a Markdown document rendered. Its heading stays in view while its diff scrolls. A file on the code map
 * folds to its path with what changed beside it, without its tools, and unfolds again, from anywhere on its heading but
 * its controls. Its node on the code map is marked while the pointer is over it.
 */
export function FileCard({ card }: { card: Card }) {
    let scope = useTour()
    let { controller, hover } = scope
    let changed = useTourValue(snapshot => snapshot.cards[card.id])
    let target = useTourValue(snapshot => snapshot.target)
    let { mode, collapsed, showWhitespace = false, imageMode, markdownView } = changed ?? { mode: card.mode, collapsed: card.collapsed }
    let { layout, wrapLines } = useTourValue(snapshot => snapshot.diffs)
    let section = useRef<HTMLElement>(null)
    let diff = useRef<DiffLinesHandle>(null)
    let aimed = target?.card == card.id ? target : undefined
    // While another pane fills the viewer the page is hidden, so a file opened from the map waits to come into view.
    let hidden = useTourValue(snapshot => snapshot.panes.maximized != undefined && snapshot.panes.maximized != "main")
    useReveal(section, diff, hidden ? undefined : aimed, scope.notify)
    let { file, view } = card
    let focus = view.focus
    // A focused card without lines to focus on shows the whole file, or, for a changed one, offers its whole diff.
    let showing: Mode | "offer" = mode == "focus" && !focus ? (file.patch ? "offer" : "full") : mode
    let enter = () => card.node && hover(card.node)
    let leave = () => card.node && hover(undefined)
    let whole = file.patch ? "Full diff" : "Whole file"
    // A picture or an audio file compares its versions where the host can read them, and a Markdown document shows rendered where its
    // versions can be read; neither has lines to focus on.
    let { readImage } = scope.host
    let image = isImagePath(file.path)
    let audio = isAudioPath(file.path)
    let reader = useMemo(() => isMarkdownPath(file.path) ? markdownReader(scope.host, file, view) : undefined, [scope.host, file, view])
    let rendered = !!reader && (markdownView ?? preferredMarkdownView()) == "rendered"
    let page = filePage(card)
    let state: DiffState = { path: file.path, page, loading: false, showWhitespace, imageMode, markdownView }
    let toggle = () => controller.setCard(card.id, { collapsed: !collapsed })
    // The heading's room around its controls folds the file too, as does a folded file's note, but for its links.
    let headingClicked = (event: MouseEvent) => {
        let target = event.target instanceof Element ? event.target : undefined
        if (card.node && target && (target == event.currentTarget || (target.closest(".tour-spacer, .tour-file-note") && !target.closest("a"))))
            toggle()
    }
    return (
        <section
            ref={section}
            id={card.id}
            className={collapsed ? "tour-file collapsed" : "tour-file"}
            data-node={card.node}
            onPointerEnter={enter}
            onPointerLeave={leave}
        >
            <div className="tour-file-head" onClick={headingClicked}>
                {card.node
                    ? (
                        <AriaButton
                            className="tour-file-toggle"
                            aria-label={`${collapsed ? "Expand" : "Collapse"} ${file.path}`}
                            aria-expanded={!collapsed}
                            onPress={toggle}
                        >
                            {collapsed ? <ChevronRight /> : <ChevronDownIcon />}
                            <FileHeading file={file} />
                        </AriaButton>
                    )
                    : (
                        <div className="tour-file-toggle">
                            <FileHeading file={file} />
                        </div>
                    )}
                {collapsed
                    ? card.summary && (
                        // Folded, a file shows what changed beside its path, as far as it fits, and no tools.
                        <Hint text={card.summary}>
                            <span className="tour-file-note">
                                <Prose text={card.summary} inline />
                            </span>
                        </Hint>
                    )
                    : <FileTools file={file} line={focus?.lines[0] ?? file.hunkLines[0] ?? 1} />}
                {!(collapsed && card.summary) && <span className="tour-spacer" />}
                {!collapsed && !((image || audio) && readImage) && !rendered && (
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
                )}
            </div>
            {!collapsed && (
                <>
                    {card.summary && <Prose className="tour-file-desc" text={card.summary} />}
                    {/* Audio players have their own controls, and a picture its host can't read has nothing to compare. */}
                    {!audio && !(image && !readImage) && (
                        <div className="tour-file-subbar">
                            <DiffControls columnId="tour" id={card.id} diff={state} controller={scope.diffs} renders={!!reader} />
                        </div>
                    )}
                    {image && readImage
                        ? (
                            <ImageDiff
                                key={imageKey(page)}
                                page={page}
                                mode={imageMode ?? preferredImageMode()}
                                read={(_page, signal, fetchLfs) => readImage(file, signal, fetchLfs)}
                            />
                        )
                        : audio && readImage
                        ? <AudioDiff key={imageKey(page)} page={page} read={(_page, signal, fetchLfs) => readImage(file, signal, fetchLfs)} />
                        : rendered && reader
                        ? <MarkdownDiff page={page} layout={layout} reader={reader} />
                        : file.binary
                        ? <div className="tour-empty-diff">A binary file, which has no lines to show.</div>
                        : showing == "offer"
                        ? (
                            <div className="tour-empty-diff">
                                Generated or not worth reading line by line.{" "}
                                <Button variant="secondary" onPress={() => controller.setCard(card.id, { mode: "full" })}>Show full diff</Button>
                            </div>
                        )
                        : (
                            <TourDiff
                                diff={diff}
                                card={card}
                                mode={showing}
                                display={{ layout, wrapLines, showWhitespace }}
                                showFull={() => controller.setCard(card.id, { mode: "full" })}
                            />
                        )}
                </>
            )}
        </section>
    )
}

/**
 * A file's status, as a checkout column shows it, its path, and how many lines it adds and removes; in a stack, the
 * pull request that changes it too.
 */
function FileHeading({ file }: { file: TourFile }) {
    let { controller } = useTour()
    let tour = controller.tour
    let path = displayPath(tour, file.path)
    let folder = path.split("/").slice(0, -1).join("/")
    return (
        <>
            <FileStatusIcon status={file.status} />
            <span className="tour-file-path">
                {folder && <span className="tour-dir">{folder}/</span>}
                <b>{path.split("/").at(-1)}</b>
            </span>
            {file.pr == undefined
                ? <span className="tour-file-unchanged">not changed</span>
                : tour.stack.length > 1 && <PullRequestChip pr={file.pr} />}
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

/**
 * A file's tools beside its path, as a diff column has its script button there: its host's, or opening it in VS Code
 * from the reader's checkout and copying its path; then its page on GitHub.
 */
function FileTools({ file, line }: { file: TourFile; line: number }) {
    let { host, notify } = useTour()
    let root = useTourValue(snapshot => snapshot.localRoot)
    let vscode = root && `vscode://file/${root.replaceAll("\\", "/").replace(/\/$/, "")}/${file.path}:${line}`
    return (
        <span className="tour-file-tools">
            {host.fileTools ? host.fileTools(file, line) : vscode
                ? (
                    <Hint text={`Open in VS Code from ${root}`}>
                        <a className="icon-button small" href={vscode} aria-label="Open in VS Code">
                            <VSCodeIcon />
                        </a>
                    </Hint>
                )
                : (
                    <Hint text="Choose your checkout's folder in the top bar to open files in VS Code">
                        <span className="icon-button small" aria-disabled="true">
                            <VSCodeIcon />
                        </span>
                    </Hint>
                )}
            {!host.fileTools && (
                <IconButton
                    small
                    label="Copy path"
                    onPress={() =>
                        void navigator.clipboard.writeText(file.path).then(() => notify(`Copied ${file.path}`), () => notify("Couldn't copy the path"))}
                >
                    <CopyIcon />
                </IconButton>
            )}
            {file.url && (
                <Hint text={`Open on GitHub at ${file.sha.slice(0, 7)}`}>
                    <a
                        className="icon-button small"
                        href={file.url}
                        aria-label="Open on GitHub"
                        onClick={event => {
                            event.preventDefault()
                            host.openLink(file.url!)
                        }}
                    >
                        <GitHubIcon />
                    </a>
                </Hint>
            )}
        </span>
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

interface Display {
    layout: DiffLayout
    wrapLines: boolean
    showWhitespace: boolean
}

/** A card's diff: its focused lines with what each gap hides, or its whole diff with the focused lines marked. */
function TourDiff({ diff, card, mode, display, showFull }: {
    diff: RefObject<DiffLinesHandle | null>
    card: Card
    mode: Mode
    display: Display
    showFull(): void
}) {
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
                    layout={display.layout}
                    wrap={display.wrapLines}
                    showWhitespace={display.showWhitespace}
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
                layout={display.layout}
                wrap={display.wrapLines}
                showWhitespace={display.showWhitespace}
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

// A diff draws its lines again for another page object, so each card's pages are made once, and its lines only when
// they show: a picture, a rendered document, and the controls need only the file.
let pages = new WeakMap<Card, Partial<Record<Mode | "file", FileDiffPage>>>()

function cardPages(card: Card) {
    let made = pages.get(card) ?? {}
    pages.set(card, made)
    return made
}

/** A card's file as diff-view's controls, pictures, and documents take it, without its lines. */
function filePage(card: Card): FileDiffPage {
    return cardPages(card).file ??= {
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
        version: card.view.file,
        lines: [],
        summary: [],
        selectable: false,
    }
}

function diffPage(card: Card, mode: Mode): FileDiffPage {
    return cardPages(card)[mode] ??= {
        ...filePage(card),
        version: `${card.view.file}:${mode}`,
        lines: patchLines(mode == "focus" && card.view.focus ? card.view.focus.patch : card.file.patch ?? wholeFile(card.file.contents ?? "")),
    }
}

/** An unchanged file as a patch of one hunk whose every line is context. */
function wholeFile(contents: string) {
    let lines = contents.split("\n")
    if (lines.at(-1) == "")
        lines.pop()
    return `@@ -1,${lines.length} +1,${lines.length} @@\n${lines.map(line => ` ${line}`).join("\n")}\n`
}
