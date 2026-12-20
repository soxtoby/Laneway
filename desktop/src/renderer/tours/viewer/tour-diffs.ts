import type { DiffDisplay } from "@laneway/diff-view/diff-panel"
import { rememberImageMode } from "@laneway/diff-view/image-files"
import type { MarkdownReader } from "@laneway/diff-view/markdown-diff"
import { type MarkdownVersions, rememberMarkdownView } from "@laneway/diff-view/markdown-files"
import type { TourFile, TourView } from "../../../tour/format"
import { parseRows, type Row } from "../../../tour/patch"
import type { TourHost } from "./tour-context"
import type { TourController } from "./tour-controller"

// The tour's diffs as diff-view's controls and views expect them.

/**
 * How the cards' diffs show, for diff-view's controls, by card ID: each card's whitespace, picture comparison, and
 * Markdown view are its own; the layout and wrapping are every diff's.
 */
export function createTourDiffs(controller: TourController): DiffDisplay {
    return {
        subscribe: controller.subscribe,
        snapshot: () => controller.snapshot().diffs,
        setImageMode(_column, card, mode) {
            rememberImageMode(mode)
            controller.setCard(card, { imageMode: mode })
        },
        setMarkdownView(_column, card, view) {
            rememberMarkdownView(view)
            controller.setCard(card, { markdownView: view })
        },
        toggleWrapLines: controller.toggleWrapLines,
        toggleWhitespace(_column, card) {
            controller.setCard(card, { showWhitespace: !controller.snapshot().cards[card]?.showWhitespace })
        },
    }
}

/**
 * What a Markdown file renders from: an unchanged file's text, or a changed file's versions where its view shows it
 * whole, as a document's does, which the tour holds; or else its versions, which its host reads; none where its host
 * can't. Its pictures, and those from the web, come from its host too, and its links within the repository lead to
 * their files' pages beside its own.
 */
export function markdownReader(host: TourHost, file: TourFile, view: TourView): MarkdownReader | undefined {
    let { readContext } = host
    let unread = (what: string) => Promise.reject(new Error(`${what} can't be read here.`))
    let whole = wholeVersions(file, view)
    let versions: MarkdownReader["readMarkdown"] | undefined = file.contents != undefined
        ? async () => ({ old: file.contents, new: file.contents })
        : whole
        ? async () => whole
        : readContext && file.pr != undefined
        ? async (_page, signal) => {
            let read = await readContext(file, signal)
            return {
                ...file.status == "added" ? {} : { old: read.oldFile.contents },
                ...file.status == "deleted" ? {} : { new: read.newFile.contents },
            }
        }
        : undefined
    return versions && {
        readMarkdown: versions,
        readMarkdownPicture: (_page, side, path) => host.readMarkdownPicture ? host.readMarkdownPicture(file, side, path) : unread("This picture"),
        readRemoteImage: url =>
            host.readRemoteImage ? host.readRemoteImage(url) : Promise.resolve({ ok: false, reason: "Pictures from the web don't show here." }),
        openLink: host.openLink,
        resolveLink: href => {
            let resolved = file.url ? URL.parse(href, file.url) : undefined
            return resolved?.protocol == "https:" ? resolved.href : undefined
        },
    }
}

/** A changed file's versions, rebuilt from its view's rows where the view shows every line of both. */
function wholeVersions(file: TourFile, view: TourView): MarkdownVersions | undefined {
    let focus = view.focus
    if (!focus || focus.lead.hidden || focus.lead.changed || focus.gaps.length)
        return undefined
    let rows = parseRows(focus.patch)
    let text = (kept: Row[]) => kept.map(row => `${row.text}\n`).join("")
    return {
        ...file.status == "added" ? {} : { old: text(rows.filter(row => row.type != "add")) },
        ...file.status == "deleted" ? {} : { new: text(rows.filter(row => row.type != "del")) },
    }
}
