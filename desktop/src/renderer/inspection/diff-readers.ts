import type { FileDiffPage, FileDiffRequest, FileImagePage, FileVersion, FileVersionRequest } from "@laneway/shared"
import { type DiffContext, pierrePatch } from "../diffs/diff-patch"
import { type MarkdownVersions, oldDocumentPath } from "../diffs/markdown-files"

// What diffs show, read from the repository through main: the whole file around a page, a changed picture's versions,
// and a Markdown document's versions and the pictures it shows.

export async function readDiffContext(
    api: Pick<Window["laneway"], "readFileDiff" | "cancelInspection">,
    repositoryId: string,
    page: FileDiffPage,
    signal: AbortSignal,
): Promise<DiffContext> {
    let requestId = `diff-context:${crypto.randomUUID()}`
    let cancel = () => void api.cancelInspection(repositoryId, requestId)
    signal.addEventListener("abort", cancel, { once: true })
    // The whole file is read the way the page was, so a line that changed only in whitespace reads as the page drew it.
    let original = {
        source: page.source,
        path: page.file.path,
        ...page.file.status == "unchanged" && { unchanged: true },
        view: page.view,
        entireFile: page.entireFile,
        ignoreWhitespace: page.ignoreWhitespace,
        expectedVersion: page.version,
    }

    try {
        await read(original)
        // A complete whole-file page already has every target. A gap or a test can expose lines a compact page lacks.
        let checkPatch = page.checkPatch && (!page.entireFile || page.nextOffset != undefined)
        let whole = { ...original, entireFile: true, expectedVersion: undefined, ...checkPatch && { checkPatch } }
        let full = await read(whole)
        let lines = [...full.lines]
        let next = full.nextOffset
        while (next != undefined) {
            let continuation = await read({ ...whole, expectedVersion: full.version, offset: next })
            lines.push(...continuation.lines)
            next = continuation.nextOffset
        }
        // Full-file and compact patches have different versions. Validate the displayed snapshot again before using the context.
        await read(original)
        let diff = pierrePatch({ ...full, lines })
        if (!diff)
            throw new Error("The file has no context to show.")

        return {
            ...whole.checkPatch && { patch: lines.filter(line => line.inPatch) },
            oldFile: { name: page.file.oldPath ?? page.file.path, contents: diff.deletionLines.join("") },
            newFile: { name: page.file.path, contents: diff.additionLines.join("") },
        }
    } finally {
        signal.removeEventListener("abort", cancel)
    }

    async function read(request: FileDiffRequest) {
        signal.throwIfAborted()
        let result = await api.readFileDiff(repositoryId, requestId, request)
        signal.throwIfAborted()
        if (!result.ok)
            throw new Error(result.error.message)
        if (request.expectedVersion != undefined && result.page.version != request.expectedVersion)
            throw new Error("The diff source changed. Refresh the diff before showing hidden lines.")

        return result.page
    }
}

export async function readDiffImage(
    api: Pick<Window["laneway"], "readFileImage" | "cancelInspection">,
    repositoryId: string,
    page: FileDiffPage,
    signal: AbortSignal,
    fetchLfs = false,
): Promise<FileImagePage> {
    let requestId = `diff-image:${crypto.randomUUID()}`
    let cancel = () => void api.cancelInspection(repositoryId, requestId)
    signal.addEventListener("abort", cancel, { once: true })
    try {
        signal.throwIfAborted()
        let result = await api.readFileImage(repositoryId, requestId, { source: page.source, path: page.file.path, view: page.view, fetchLfs })
        signal.throwIfAborted()
        if (!result.ok)
            throw new Error(result.error.message)
        return result.page
    } finally {
        signal.removeEventListener("abort", cancel)
    }
}

type VersionApi = Pick<Window["laneway"], "readFileVersion" | "cancelInspection">

export async function readMarkdownVersions(api: VersionApi, repositoryId: string, page: FileDiffPage, signal: AbortSignal): Promise<MarkdownVersions> {
    let text = async (side: "old" | "new", path: string) => {
        let content = await readFileVersion(api, repositoryId, { source: page.source, view: page.view, side, path, fetchLfs: true }, signal)
        if (content.state == "missing")
            return undefined
        if (content.state != "ready")
            throw new Error(content.state == "lfs" ? "Git LFS hasn't downloaded this document." : content.reason)
        return new TextDecoder().decode(content.bytes)
    }
    let [old, current] = await Promise.all([text("old", oldDocumentPath(page)), text("new", page.file.path)])
    return { ...old != undefined ? { old } : {}, ...current != undefined ? { new: current } : {} }
}

/** One version of a file for rendered Markdown: the document itself, or a picture it shows. */
export async function readFileVersion(api: VersionApi, repositoryId: string, request: FileVersionRequest, signal?: AbortSignal): Promise<FileVersion> {
    let requestId = `markdown:${crypto.randomUUID()}`
    let cancel = () => void api.cancelInspection(repositoryId, requestId)
    signal?.addEventListener("abort", cancel, { once: true })
    try {
        signal?.throwIfAborted()
        let result = await api.readFileVersion(repositoryId, requestId, request)
        signal?.throwIfAborted()
        if (!result.ok)
            throw new Error(result.error.message)
        return result.content
    } finally {
        signal?.removeEventListener("abort", cancel)
    }
}
