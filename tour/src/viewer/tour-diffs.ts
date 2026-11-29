import type { DiffDisplay } from "@laneway/diff-view/diff-panel"
import { rememberImageMode } from "@laneway/diff-view/image-files"
import type { MarkdownReader } from "@laneway/diff-view/markdown-diff"
import { rememberMarkdownView } from "@laneway/diff-view/markdown-files"
import type { TourFile } from "../format"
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
 * What a Markdown file renders from: an unchanged file's text, which the tour holds, or a changed file's versions, which
 * its host reads; none where its host can't. Its pictures, and those from the web, come from its host too.
 */
export function markdownReader(host: TourHost, file: TourFile): MarkdownReader | undefined {
    let { readContext } = host
    let unread = (what: string) => Promise.reject(new Error(`${what} can't be read here.`))
    let versions: MarkdownReader["readMarkdown"] | undefined = file.contents != undefined
        ? async () => ({ old: file.contents, new: file.contents })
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
    }
}
