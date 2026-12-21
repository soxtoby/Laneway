import type { ElementContent } from "hast"
import { type ComponentProps, useEffect, useRef, useState } from "react"

// Unified shows the resulting diagram. Leave search marks and other markup visible as source.
export function mermaidSource(code: ElementContent | undefined, old: boolean) {
    if (code?.type != "element" || code.tagName != "code" || String(code.properties.className).toLowerCase() != "language-mermaid")
        return
    let source = ""
    for (let line of code.children) {
        if (line.type == "text")
            source += line.value
        else if (line.type == "element" && line.tagName == "span" && line.children.length == 1 && line.children[0]?.type == "text") {
            if (old || line.properties.dataDiff != "removed")
                source += line.children[0].value
        } else {
            return
        }
    }
    return source
}

export function MarkdownPre({ "data-mermaid": source, ...props }: ComponentProps<"pre"> & { "data-mermaid"?: string; "data-diff"?: string }) {
    let code = <pre {...props} />
    return source ? <Mermaid key={source} source={source} changed={props["data-diff"] == "changed"}>{code}</Mermaid> : code
}

function Mermaid({ source, changed, children }: { source: string; changed: boolean; children: React.ReactNode }) {
    let host = useRef<HTMLDivElement>(null)
    let [ready, setReady] = useState(false)
    useEffect(() => {
        let cancelled = false
        import("./mermaid-svg").then(({ diagram }) => {
            if (cancelled)
                return
            host.current!.replaceChildren(diagram(source))
            setReady(true)
        }).catch(() => {
            // Unsupported or malformed diagrams remain readable as code.
        })
        return () => {
            cancelled = true
        }
    }, [source])

    return (
        <>
            <div className="markdown-diagram" hidden={!ready} ref={host} />
            {(!ready || changed) && children}
        </>
    )
}
