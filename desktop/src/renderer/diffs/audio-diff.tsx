import type { FileContent, FileDiffPage, FileImagePage } from "@laneway/shared"
import { useEffect, useEffectEvent, useRef, useState } from "react"
import { audioMimeType } from "./audio-files"
import { formatBytes } from "./format-bytes"

interface Side {
    /** Absent while it's being read. */
    content?: FileContent
    url?: string
}

/** The versions a file has: only the new one when it was added, and only the old one when it was deleted. */
interface Sides {
    old?: Side
    new?: Side
}

interface AudioDiffProps {
    page: FileDiffPage
    read(page: FileDiffPage, signal: AbortSignal, fetchLfs?: boolean): Promise<FileImagePage>
}

/**
 * A changed audio file's old and new versions, each in the browser's own player. Key it by `imageKey`, so another
 * page's versions start afresh.
 */
export function AudioDiff({ page, read }: AudioDiffProps) {
    // The players show, empty, while their versions are read, so the diff doesn't grow under the view.
    let [sides, setSides] = useState<Sides>(() => expectedSides(page))
    let [error, setError] = useState<string>()
    let current = useEffectEvent(() => ({ page, read }))

    useEffect(() => {
        let controller = new AbortController()
        let urls: string[] = []
        let { page, read } = current()
        let load = async () => {
            try {
                let result = await read(page, controller.signal, true)
                if (controller.signal.aborted)
                    return
                let loaded = {
                    old: result.old && loadedSide(result.old, page.file.oldPath ?? page.file.path),
                    new: result.new && loadedSide(result.new, page.file.path),
                }
                urls.push(...[loaded.old?.url, loaded.new?.url].filter(url => url != undefined))
                setSides(loaded)
            } catch (failure) {
                if (!controller.signal.aborted)
                    setError(failure instanceof Error ? failure.message : String(failure))
            }
        }
        void load()
        return () => {
            controller.abort()
            for (let url of urls)
                URL.revokeObjectURL(url)
        }
    }, [])

    let both = sides.old != undefined && sides.new != undefined
    return (
        <div className="audio-diff">
            {error != undefined
                ? <p className="audio-notice" role="alert">{error}</p>
                : (["old", "new"] as const).map(which => {
                    let side = sides[which]
                    let title = which == "old" ? "Old" : "New"
                    return side && (
                        <figure key={which} className="audio-figure">
                            <AudioVersion key={side.url} side={side} label={both ? `${title} audio` : "Audio"} />
                            <figcaption className="audio-caption">{both ? `${title} · ${describe(side)}` : describe(side)}</figcaption>
                        </figure>
                    )
                })}
        </div>
    )
}

function AudioVersion({ side, label }: { side: Side; label: string }) {
    let player = useRef<HTMLAudioElement>(null)
    let [failed, setFailed] = useState(false)

    // Hiding another repository's columns keeps its elements, where a player would carry on out of reach.
    useEffect(() => {
        let audio = player.current
        return () => audio?.pause()
    }, [])

    let { content } = side
    if (content?.state == "unavailable")
        return <div className="audio-unavailable">{content.reason}</div>
    if (content?.state == "lfs")
        return <div className="audio-unavailable">Git LFS hasn't downloaded this file.</div>
    if (failed)
        return <div className="audio-unavailable">Could not play this file.</div>
    return <audio ref={player} className="audio-player" controls src={side.url} aria-label={label} onError={() => setFailed(true)} />
}

/** The versions a file should have, by its status, before they're read. A conflict stage is one version alone. */
function expectedSides({ file, view }: FileDiffPage): Sides {
    let stage = view == "base" || view == "ours" || view == "theirs"
    return {
        old: file.status == "added" || stage ? undefined : {},
        new: file.status == "deleted" ? undefined : {},
    }
}

function loadedSide(content: FileContent, path: string): Side {
    return content.state == "ready"
        ? { content, url: URL.createObjectURL(new Blob([content.bytes as BlobPart], { type: audioMimeType(path) })) }
        : { content }
}

function describe({ content }: Side) {
    if (!content)
        return "reading…"
    return content.state == "unavailable" ? "unavailable" : formatBytes(content.size)
}
