import { type ReactNode, type Ref, useEffect, useEffectEvent, useImperativeHandle, useRef, useState } from "react"
import { useDiffNavigation } from "./diff-navigation-context"
import { annotationSlot, createDiffRenderer, type DiffAnnotation, type DiffLinesProps } from "./diff-renderer"

/** What a diff's host can ask of the lines it draws. */
export interface DiffLinesHandle {
    /** Draws a line, on the new side or as a deleted line, and scrolls it to the middle of the view; returns its row. */
    reveal(line: number, side?: "additions" | "deletions"): HTMLElement | undefined
}

interface Props extends DiffLinesProps {
    ref?: Ref<DiffLinesHandle>
    /** Rows drawn after lines, each showing its `content`. */
    annotations?: (DiffAnnotation & { content: ReactNode })[]
}

/**
 * A file's changed lines, drawn by Pierre; the renderer owns everything inside the host's shadow root. An annotation's
 * content is the host's own child, shown through the slot Pierre draws for it, so the page's stylesheets reach it.
 */
export function DiffLines({ ref, ...props }: Props) {
    let { navigation, query, target } = useDiffNavigation(props.page.file.path)
    let hostRef = useRef<HTMLDivElement>(null)
    let scrollbarRef = useRef<HTMLDivElement>(null)
    let rendererRef = useRef<ReturnType<typeof createDiffRenderer>>(undefined)
    let [contextError, setContextError] = useState<string>()
    let initial = useEffectEvent(() => props)
    // Hidden with its repository, the diff keeps its renderer, and what it drew, until it shows again.
    useEffect(() => {
        let renderer = rendererRef.current ??= createDiffRenderer(hostRef.current!, scrollbarRef.current!, initial(), setContextError)
        renderer.connect()
        return () => renderer.disconnect()
    }, [])
    useEffect(() => rendererRef.current?.update({ ...props, search: query != undefined ? { query, active: target } : props.search }))
    useEffect(() => {
        if (!target)
            return
        let request = new AbortController()
        void rendererRef.current?.navigate(target, request.signal).catch(error => {
            if (!request.signal.aborted)
                navigation?.failed(target.serial, error instanceof Error ? error.message : String(error))
        })
        return () => request.abort()
    }, [target, navigation])
    useImperativeHandle(ref, () => ({ reveal: (line, side = "additions") => rendererRef.current?.reveal(line, side) }), [])
    return (
        <>
            {props.page.lines.filter(line => line.kind == "notice" && !line.text.startsWith("\\ No newline")).map(line => (
                <div key={line.id} className="diff-notice">{line.text}</div>
            ))}
            {contextError && <p className="diff-notice" role="alert">{contextError}</p>}
            <div ref={hostRef} className={`pierre-diff diff-lines ${props.layout}`} aria-label="Changed lines" tabIndex={0}>
                {props.annotations?.map(annotation => (
                    <div key={annotationSlot(annotation)} slot={annotationSlot(annotation)}>
                        {annotation.content}
                    </div>
                ))}
            </div>
            {/* Sticks to the bottom of the scrolling column while any of the diff is in view. */}
            <div ref={scrollbarRef} className="diff-scrollbar" aria-hidden="true">
                <div className="diff-scrollbar-track" />
            </div>
        </>
    )
}
