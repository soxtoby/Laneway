import type { ChangedFile, FileDiffPage } from "@laneway/shared"
import { isAudioPath } from "./audio-files"
import { extension } from "./file-extension"

// Which files compare as pictures.

export type ImageDiffMode = "side-by-side" | "swipe" | "onion" | "difference"

// Every raster format Chromium can decode. TIFF, HEIC, and JPEG XL are not among them.
let mimeTypes: Record<string, string> = {
    png: "image/png",
    apng: "image/apng",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    jfif: "image/jpeg",
    pjpeg: "image/jpeg",
    pjp: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    bmp: "image/bmp",
    dib: "image/bmp",
    ico: "image/x-icon",
    cur: "image/x-icon",
    avif: "image/avif",
}

export let imageModes: { mode: ImageDiffMode; label: string }[] = [{ mode: "side-by-side", label: "Side by side" }, { mode: "swipe", label: "Swipe" }, {
    mode: "onion",
    label: "Onion skin",
}, { mode: "difference", label: "Difference" }]

// Remembered for the session, so every changed picture opens in the last chosen mode.
let preferredMode: ImageDiffMode = "side-by-side"

export function preferredImageMode() {
    return preferredMode
}

export function rememberImageMode(mode: ImageDiffMode) {
    preferredMode = mode
}

// Git's notices about binary content and LFS filters only say that text tools don't apply, which the pictures and players make obvious.
let binaryNotices = new Set([
    "Binary content changed.",
    "Binary or custom-filter file. Text conversion and external diff programs are disabled.",
    "Git filters or encoding conversion apply. Line composition is unavailable.",
])

/** Files shown as pictures instead of text lines. SVG keeps its text diff. */
export function isImagePath(path: string) {
    return extension(path) in mimeTypes
}

export function imageMimeType(path: string) {
    return mimeTypes[extension(path)]
}

/** Whether a changed picture has an old and a new version to compare, as far as its status can tell. */
export function isComparableImage(file: Pick<ChangedFile, "path" | "status">) {
    return isImagePath(file.path) && file.status != "added" && file.status != "deleted"
}

/** The diff notices still worth showing above a file's pictures or players, such as renames and mode changes. */
export function visibleSummary(page: FileDiffPage) {
    return isImagePath(page.file.path) || isAudioPath(page.file.path) ? page.summary.filter(text => !binaryNotices.has(text)) : page.summary
}
