import { extension } from "./file-extension"

// Which files compare as sounds: every audio format Electron's Chromium can play. AIFF, WMA, and MIDI are not among them.
let mimeTypes: Record<string, string> = {
    mp3: "audio/mpeg",
    wav: "audio/wav",
    ogg: "audio/ogg",
    oga: "audio/ogg",
    opus: "audio/ogg",
    flac: "audio/flac",
    m4a: "audio/mp4",
    aac: "audio/aac",
    weba: "audio/webm",
}

/** Files shown as audio players instead of text lines. */
export function isAudioPath(path: string) {
    return extension(path) in mimeTypes
}

export function audioMimeType(path: string) {
    return mimeTypes[extension(path)]
}
