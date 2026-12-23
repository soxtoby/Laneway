import type { FileDiffPage } from "@laneway/shared"
import { type ReactNode, useEffect, useEffectEvent, useMemo, useState } from "react"
import { Button as AriaButton } from "react-aria-components"
import { AddIcon, ChevronDownIcon, DeletedIcon, ModifiedIcon } from "../ui/icons"
import { Button } from "../ui/kit/Button"
import { ChevronRight } from "../ui/kit/icons"
import { DiffLines } from "./diff-lines"
import type { DiffLocation } from "./diff-navigation"
import { DiffNavigationContext, useDiffNavigation } from "./diff-navigation-context"
import { type DiffContext, lineNotes, type NoteAction } from "./diff-patch"
import { type DiffLinesProps, holdLine, holdReadLine } from "./diff-renderer"
import { compareTests, type TestChange, type TestEntry, type TestVersions } from "./test-changes"
import { testLanguage } from "./test-files"

interface TestDiffProps extends Pick<DiffLinesProps, "page" | "layout" | "wrap" | "showWhitespace" | "selected" | "select" | "lineMenu"> {
    /** Reads the whole file around a page, which is where its tests are found. */
    readContext(page: FileDiffPage, signal: AbortSignal): Promise<DiffContext>
    noteAction?: NoteAction
    /** Shows the diff's lines instead, for a place in them that no test shows. */
    showLines(): void
}

// Places no test showed, for which a diff showed its lines instead; showing its tests again doesn't go back to them.
let unplaced = new WeakSet<DiffLocation>()

/** What a test file's tests were read from: its versions, or why they couldn't be read, for one version of its diff. */
interface TestsRead {
    key: string
    page: FileDiffPage
    versions?: TestVersions
    patch?: DiffContext["patch"]
    error?: string
}

/** Which versions of a file a page diffs, so reading more of the same diff doesn't read its tests again. */
function versionsKey(page: FileDiffPage) {
    return JSON.stringify([page.source, page.view, page.file.path, page.file.oldPath, page.version, page.ignoreWhitespace])
}

/**
 * A test file's diff as the tests it adds, removes, and changes, in the file's order, each opening to its lines;
 * unchanged tests show on request, or all along where the diff shows whole files. Changes outside the tests show only
 * in the file's lines, which a note offers. Where its tests can't be found, it shows the file's lines. Reading another
 * version keeps the current tests on screen until it arrives.
 */
export function TestDiff({ page, readContext, noteAction, showLines, ...lineProps }: TestDiffProps) {
    let key = versionsKey(page)
    let language = testLanguage(page.file.path)
    let [read, setRead] = useState<TestsRead>()
    let [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
    let [unchangedShown, setUnchangedShown] = useState(false)
    let current = useEffectEvent(() => ({ page, readContext, noteAction }))
    useEffect(() => {
        let controller = new AbortController()
        let { page, readContext, noteAction } = current()
        // A test can show changes on a later page of the patch before anyone asks for that page.
        let context = noteAction && page.nextOffset != undefined ? { ...page, checkPatch: true } : page
        readContext(context, controller.signal)
            .then(files => {
                if (!controller.signal.aborted)
                    setRead({ key, page, patch: files.patch, versions: { old: files.oldFile.contents, new: files.newFile.contents } })
            })
            .catch(failure => {
                if (!controller.signal.aborted)
                    setRead({ key, page, error: failure instanceof Error ? failure.message : String(failure) })
            })
        return () => controller.abort()
    }, [key])

    // The page the versions were read for, or a later page of the same versions, numbers their lines as they do.
    let basis = read?.key == key ? page : read?.page
    let versions = read?.versions
    let changes = useMemo(() => versions && basis && language ? compareTests(versions, basis, language) : undefined, [versions, basis, language])
    let tested = (changes?.entries.length ?? 0) > 0

    let { navigation, target } = useDiffNavigation(page.file.path)
    let placed = target && changes?.entries.find(entry => holds(entry, target))
    let quiet = useMemo(() => navigation && { ...navigation, snapshot: () => ({ ...navigation.snapshot(), target: undefined }) }, [navigation])
    let placedKey = placed?.key
    // A place in a test opens the test, once for each time it's chosen; a place in no test shows the lines instead.
    let [revealed, setRevealed] = useState<DiffLocation>()
    if (target && placed && target != revealed) {
        setRevealed(target)
        setOpened(new Set([...opened, placed.key]))
        setUnchangedShown(unchangedShown || placed.change == "unchanged")
    }
    useEffect(() => {
        if (target && tested && placedKey == undefined && !unplaced.has(target)) {
            unplaced.add(target)
            showLines()
        }
    }, [target, tested, placedKey, showLines])

    let action = read?.key == key ? lineNotes(page, noteAction, read.patch ?? page.lines) : undefined
    let lines = (shown: FileDiffPage) => <DiffLines {...lineProps} page={shown} noteAction={action} separators="plain" />
    if (!read)
        return <p className="diff-progress" role="status">Reading tests…</p>
    if (read.error || !changes || !tested) {
        let reason = read.error ?? (changes ? "No tests found in this file." : "Couldn't tell where this file's tests end.")
        return (
            <>
                <p className="diff-message">{reason} Showing its lines.</p>
                {lines(page)}
            </>
        )
    }

    let wholeFiles = page.entireFile == true
    let unchanged = changes.entries.filter(entry => entry.change == "unchanged").length
    let shown = changes.entries.filter(entry => entry.change != "unchanged" || unchangedShown || wholeFiles)
    let hidden = unchanged > 0 && !unchangedShown && !wholeFiles
    let toggle = (entry: TestEntry) => {
        let next = new Set(opened)
        if (!next.delete(entry.key))
            next.add(entry.key)
        setOpened(next)
    }
    return (
        <div className="test-diff">
            {shown.length > 0 && (
                <div className="test-list" role="list" aria-label="Tests">
                    {shown.map(entry => (
                        <TestRow
                            key={entry.key}
                            entry={entry}
                            sharedSuites={changes.sharedSuites}
                            open={opened.has(entry.key)}
                            toggle={() => toggle(entry)}
                        >
                            <DiffNavigationContext value={entry.key == placedKey ? navigation : quiet}>{lines(entry.page)}</DiffNavigationContext>
                        </TestRow>
                    ))}
                </div>
            )}
            {(shown.length == 0 || hidden || changes.changedOutside) && (
                <div className="test-footer">
                    {shown.length == 0 && <span>No tests changed.</span>}
                    {hidden && (
                        <Button variant="quiet" onPress={() => setUnchangedShown(true)}>
                            Show {unchanged} unchanged {unchanged == 1 ? "test" : "tests"}
                        </Button>
                    )}
                    {changes.changedOutside && (
                        <span>
                            Lines outside its tests changed too. <Button variant="quiet" onPress={showLines}>Show all lines</Button>
                        </span>
                    )}
                </div>
            )}
        </div>
    )
}

// A place in the diff is a test's where its lines show it: a new line on the new side, an old one on the old side.
function holds(entry: TestEntry, target: DiffLocation) {
    return entry.page.lines.some(line =>
        target.side == "additions" ? line.kind != "deletion" && line.newLine == target.line : line.kind != "addition" && line.oldLine == target.line
    )
}

interface TestRowProps {
    entry: TestEntry
    sharedSuites: number
    open: boolean
    toggle(): void
    /** The test's lines, drawn while it's open. */
    children: ReactNode
}

/** A test's row: how it changed and its name after the suites every test shares, opening to its lines. */
function TestRow({ entry, sharedSuites, open, toggle, children }: TestRowProps) {
    let names = entry.names.slice(sharedSuites)
    let suites = names.slice(0, -1)
    let former = entry.formerNames?.slice(sharedSuites)
    return (
        <div className="test-entry" role="listitem" data-test-key={entry.key} data-change={entry.change}>
            <AriaButton className="test-toggle" aria-expanded={open} onPress={toggle}>
                {open ? <ChevronDownIcon /> : <ChevronRight />}
                <TestStatusIcon change={entry.change} />
                <span className="test-name">
                    {suites.map((suite, depth) => <span key={depth} className="test-suite">{suite} ›</span>)} {names.at(-1)}
                    {former && <span className="test-former">was {former.join(" › ")}</span>}
                </span>
            </AriaButton>
            {open && <div className="test-lines">{children}</div>}
        </div>
    )
}

let statusIcons = { added: AddIcon, removed: DeletedIcon, modified: ModifiedIcon }

function TestStatusIcon({ change }: { change: TestChange }) {
    let label = `${change[0]!.toUpperCase()}${change.slice(1)}`
    if (change == "unchanged")
        return <span className="test-status" role="img" aria-label={label} data-change={change} />
    let Icon = statusIcons[change]
    return <Icon className="test-status" data-change={change} role="img" aria-label={label} aria-hidden={false} />
}

/**
 * Notes the line drawn at `y` in a test file's open test, or else the test's row there or the first below it. Once
 * the diff has switched layout, or has been read again where `reread`, the returned function scrolls the diff's
 * column to put it back where it was, and returns how far it scrolled.
 */
export function holdTest(root: Element, y: number, reread: boolean) {
    let entry = [...root.querySelectorAll<HTMLElement>(".test-entry")].find(entry => entry.getBoundingClientRect().bottom > y)
    let lines = entry?.querySelector(".test-lines .pierre-diff")
    let line = lines && lines.getBoundingClientRect().top <= y ? (reread ? holdReadLine(lines, y) : holdLine(lines, y)) : undefined
    if (line || !entry)
        return line
    let key = entry.dataset.testKey
    let top = entry.getBoundingClientRect().top
    return () => {
        let moved = [...root.querySelectorAll<HTMLElement>(".test-entry")].find(candidate => candidate.dataset.testKey == key)
        let scroller = root.parentElement
        while (scroller && !["auto", "scroll", "overlay"].includes(getComputedStyle(scroller).overflowY))
            scroller = scroller.parentElement
        if (!moved || !scroller)
            return 0
        let from = scroller.scrollTop
        scroller.scrollTop += moved.getBoundingClientRect().top - top
        return scroller.scrollTop - from
    }
}
