import { DEFAULT_THEMES, getFiletypeFromFileName, getHighlighterIfLoaded, renderFileWithHighlighter } from "@pierre/diffs"
import { toJsxRuntime } from "hast-util-to-jsx-runtime"
import { type ComponentProps, Fragment, type ReactNode, useEffect, useState } from "react"
import { jsx, jsxs } from "react/jsx-runtime"
import { loadLanguage } from "./diff-renderer"

export function MarkdownCode({ "data-hint": hint, ...props }: ComponentProps<"code"> & { "data-hint"?: string }) {
    let match = props.className?.match(/^language-(?:diff|patch)(?:[-:](.+))?$/i)
    // Keep the document's own line edits and search marks intact.
    if (!match || typeof props.children != "string")
        return <code {...props} />
    let language = (match[1] ?? hint)?.trim().toLowerCase()
    return (
        <code {...props}>
            <FencedDiff key={props.children + "\n" + language} source={props.children} language={language} />
        </code>
    )
}

let extensions = new Map(Object.entries({
    typescript: "ts",
    javascript: "js",
    python: "py",
    csharp: "cs",
    "c#": "cs",
    rust: "rs",
    ruby: "rb",
    bash: "sh",
    shell: "sh",
    kotlin: "kt",
}))

interface Line {
    kind: "header" | "hunk" | "addition" | "deletion" | "context"
    prefix: string
    text: string
    file?: string
    tokens?: ReactNode
}

function linesOf(source: string, language?: string): Line[] {
    let file = language && `snippet.${extensions.get(language) ?? language}`
    let lines = source.replace(/\n$/, "").split("\n")
    let nextHeader = -1
    return lines.map((line, index) => {
        if (line.startsWith("diff --git ")) {
            file = line.split(" b/").at(-1)
            return { kind: "header", prefix: "", text: line }
        }
        let next = lines[index + 1]
        if (line.startsWith("--- ") && next?.startsWith("+++ ")) {
            nextHeader = index + 1
            let path = next.slice(4).split("\t")[0]
            file = path == "/dev/null" ? line.slice(4).split("\t")[0] : path
        }
        if (index == nextHeader || index + 1 == nextHeader || /^(index |new file mode |deleted file mode |\\ No newline)/.test(line))
            return { kind: "header", prefix: "", text: line }
        if (line.startsWith("@@"))
            return { kind: "hunk", prefix: "", text: line }
        let prefix = /^[+ -]/.test(line) ? line[0] : ""
        return { kind: prefix == "+" ? "addition" : prefix == "-" ? "deletion" : "context", prefix, text: line.slice(prefix.length), file }
    })
}

function FencedDiff({ source, language }: { source: string; language?: string }) {
    let [lines, setLines] = useState(() => linesOf(source, language))
    useEffect(() => {
        let cancelled = false
        let result = linesOf(source, language)
        async function highlight() {
            // Tokenize each side separately so removed comments and strings never colour the new code.
            for (let start = 0; start < result.length;) {
                let file = result[start].file
                let end = start + 1
                while (end < result.length && result[end].file == file)
                    end++
                let group = result.slice(start, end)
                start = end
                if (!file)
                    continue
                let lang = getFiletypeFromFileName(file)
                if (lang == "text")
                    continue
                await loadLanguage(lang).loaded
                if (cancelled)
                    return
                let loaded = getHighlighterIfLoaded({ theme: DEFAULT_THEMES, lang })
                if (!loaded)
                    continue
                for (let omitted of ["addition", "deletion"]) {
                    let side = group.filter(line => line.kind != omitted)
                    if (!side.length)
                        continue
                    let contents = side.map(line => line.text).join("\n")
                    let { code } = renderFileWithHighlighter({ name: file, contents }, loaded, {
                        theme: DEFAULT_THEMES,
                        tokenizeMaxLineLength: 1000,
                        useTokenTransformer: false,
                    })
                    side.forEach((line, index) => {
                        let row = code[index]
                        if (line.text && row?.type == "element")
                            line.tokens = toJsxRuntime({ type: "root", children: row.children }, { Fragment, jsx, jsxs })
                    })
                }
            }
            if (!cancelled)
                setLines(result)
        }
        void highlight().catch(() => {
            // A missing grammar still leaves a readable patch.
        })
        return () => {
            cancelled = true
        }
    }, [source, language])

    return lines.map((line, index) => (
        <span key={index} data-patch={line.kind}>
            <span>{line.prefix}</span>
            {line.tokens ?? line.text}
            {"\n"}
        </span>
    ))
}
