import type { MarkdownDiff } from "@laneway/markdown-diff"
import type { FileDiffPage } from "@laneway/shared"

// Which files render as Markdown, and where a diff finds a document's versions.

/** How a Markdown file's diff shows: as its source lines, or as the documents they render. */
export type MarkdownView = "source" | "rendered"

let extensions = new Set(["md", "mdx", "markdown", "mdown", "mkd", "mkdn", "mdwn"])

// Rendered until a Markdown diff chooses otherwise, then remembered for the session, so every Markdown diff opens the
// way the last one was chosen.
let preferredView: MarkdownView = "rendered"

export function isMarkdownPath(path: string) {
    let dot = path.lastIndexOf(".")
    return dot >= 0 && extensions.has(path.slice(dot + 1).toLowerCase())
}

export function preferredMarkdownView() {
    return preferredView
}

export function rememberMarkdownView(view: MarkdownView) {
    preferredView = view
}

/** A Markdown document's old and new text; a version without the document has none. */
export interface MarkdownVersions {
    old?: string
    new?: string
}

export interface RenderedMarkdown {
    diff: MarkdownDiff
    single: boolean
}

/** The view and its search use the same lazily loaded parser and document shape. */
export async function renderMarkdown(versions: Promise<MarkdownVersions>, signal: AbortSignal): Promise<RenderedMarkdown> {
    let [source, { diffMarkdown }] = await Promise.all([versions, import("@laneway/markdown-diff")])
    signal.throwIfAborted()
    return { diff: diffMarkdown(source.old, source.new), single: source.old == undefined || source.new == undefined }
}

/** Where a page's old version keeps the document: before a rename, except on the unstaged side, whose index has it renamed. */
export function oldDocumentPath(page: FileDiffPage) {
    return page.view == "unstaged" ? page.file.path : page.file.oldPath ?? page.file.path
}
