import { readFileSync } from "node:fs"
import { isAbsolute, resolve as resolvePath } from "node:path"
import { attributeFolders, attributesPath, diffUnset, looksBinary } from "./attributes"
import type { CommitChange } from "./check"
import { focusExcerpt, type FocusFile, focusLines } from "./focus"
import { type FocusEntry, type LegacySource, parseTour, type Resolution, sourceHash, type StackKey, stackKey, stackLabel, Tour, type TourDocument, type TourFile, tourFormat, TourSource, tourVersion, type TourView } from "./format"
import { type Git, openGit } from "./git"
import { imageSize } from "./images"
import { decodeText, parseRows, type Row, splitLines } from "./patch"
import { fileUrl, pullRequestUrl, webRepository } from "./remote"
import { definedName, isTestPath } from "./symbols"

// Resolves the authored fields against the repository: each pull request's patches and stats, focused excerpts checked
// against both versions of their files, the names the tour can show defined, and screenshots measured. What an agent
// got wrong comes back as problems, each naming where it is, and then there's no tour.

export interface ResolveOptions {
    /** The repository's working directory. */
    repository: string
    /** Where the source is, which its screenshots' paths are relative to. */
    sourceDirectory: string
    /** The repository's page on the web, in place of its remote's; `null` reads no remote and links nothing. */
    web?: string | null
    git?: Git
}

export interface Resolved {
    tour?: Tour
    document?: TourDocument
    /** Only separate exports need copies of the screenshots. */
    screenshots: { from: string; to: string }[]
    problems: string[]
}

interface Entry {
    key: StackKey
    head: { ref: string; sha: string }
    base: { ref: string; sha: string }
    changes: Map<string, CommitChange>
}

interface LoadedFile extends FocusFile {
    key: string
    record: TourFile
    /** The new version's text, or the old one's for a deleted file. */
    text: string
}

export function resolveTour(source: TourSource | LegacySource, options: ResolveOptions): Resolved {
    if (options.web != null && !Tour.shape.repository.shape.url.safeParse(options.web).success)
        return { screenshots: [], problems: ["--web needs an HTTPS repository URL, such as https://github.com/owner/name."] }

    let git = options.git ?? openGit(options.repository)
    let problems: string[] = []
    let screenshots: Resolved["screenshots"] = []
    let report = (where: string) => (message: string) => problems.push(`${where}: ${message}`)

    // Every ref is checked once, before anything is read from it.
    let commit = (ref: string, where: string) => {
        try {
            return git.commit(ref)
        } catch (error) {
            report(where)(`${ref} isn't a commit here: ${message(error)}`)
            return undefined
        }
    }
    let baseSha = commit(source.base, "base")
    let heads = source.stack.map((pr, index) => commit(pr.head, `stack[${index}] ${stackLabel(stackKey(pr))}`))
    if (!baseSha || heads.some(head => !head))
        return { screenshots, problems: [...new Set(problems)] }
    let web = options.web === null ? undefined : options.web ?? webRepository(git.remoteUrl(source.remote ?? "origin"))

    // Each entry's changes run from where it forks from the one below it, or from the base, to its head.
    let entries = new Map<StackKey, Entry>()
    source.stack.forEach((pr, index) => {
        let key = stackKey(pr)
        let below = index == 0 ? { ref: source.base, sha: baseSha } : { ref: source.stack[index - 1]!.head, sha: heads[index - 1]! }
        let head = { ref: pr.head, sha: heads[index]! }
        if (entries.has(key))
            report(`stack[${index}]`)(`${stackLabel(key)} is in the stack twice`)
        // A branch without a pull request is named by its head, so its head names a branch, and no file key or number.
        if (pr.number == undefined) {
            if (/^(?:[0-9a-f]{7,64}|\d+|unchanged)$/i.test(pr.head) || /HEAD|[~^@:]/.test(pr.head))
                report(`stack[${index}]`)(`${pr.head}: a branch without a pull request is named by its head, so its head must be a branch's name`)
            if (pr.url)
                report(`stack[${index}]`)(`${pr.head}: a branch without a pull request has no page to link`)
        }
        try {
            let fork = git.mergeBase(below.sha, head.sha)
            entries.set(key, {
                key,
                head,
                base: { ref: below.ref, sha: fork },
                changes: git.changes(fork, head.sha),
            })
        } catch (error) {
            report(`stack[${index}] ${stackLabel(key)}`)(`its changes couldn't be read: ${message(error)}`)
        }
    })
    if (problems.length)
        return { screenshots, problems: [...new Set(problems)] }
    let top = heads.at(-1)!
    let knownPr = (pr: StackKey | null | undefined, where: string) => {
        if (pr != undefined && !entries.has(pr))
            report(where)(`${stackLabel(pr)} isn't in the stack`)
    }

    let files = new Map<string, LoadedFile | undefined>()
    function loadFile(path: string, pr: StackKey | null | undefined, where: string) {
        let key = `${pr ?? "unchanged"}:${path}`
        if (files.has(key))
            return files.get(key)
        let file: LoadedFile | undefined
        try {
            file = pr == undefined ? unchangedFile(key, path, where) : changedFile(key, path, pr, where)
        } catch (error) {
            report(where)(`${path} couldn't be read: ${message(error)}`)
        }
        files.set(key, file)
        return file
    }

    function changedFile(key: string, path: string, pr: StackKey, where: string): LoadedFile | undefined {
        let entry = entries.get(pr)
        if (!entry) {
            knownPr(pr, where)
            return undefined
        }
        let change = entry.changes.get(path)
        if (!change) {
            report(where)(`${path} isn't in ${stackLabel(pr)}'s diff`)
            return undefined
        }
        if (change.submodule) {
            report(where)(`${path} is a submodule, whose change a tour can't show`)
            return undefined
        }
        let status = change.status
        let newBytes = status == "deleted" ? new Uint8Array() : git.blob(entry.head.sha, path)
        let oldBytes = status == "added" ? new Uint8Array() : git.blob(entry.base.sha, path)
        let sha = status == "deleted" ? entry.base.sha : entry.head.sha
        // Binary as the commits alone say: by the attributes beside it in the commit that holds it, or by its content.
        let binary = diffUnset(path, attributesAt(sha, path)) || looksBinary(oldBytes) || looksBinary(newBytes)
        let newText = binary ? "" : decodeText(newBytes)
        let oldText = binary ? "" : decodeText(oldBytes)
        let newLines = splitLines(newText)
        let oldLines = splitLines(oldText)
        let rows: Row[] = []
        let patch: string | undefined
        let stat: { added: number; removed: number } | undefined
        if (!binary) {
            rows = parseRows(git.diff(entry.base.sha, entry.head.sha, path, Math.max(oldLines.length, newLines.length, 3)))
            // A permission-only change has no hunks, even with context covering the whole file.
            if (!rows.length && oldText == newText)
                rows = oldLines.map((text, index) => ({ type: "ctx", oldNo: index + 1, newNo: index + 1, text }))
            patch = git.diff(entry.base.sha, entry.head.sha, path, 3)
            stat = { added: rows.filter(row => row.type == "add").length, removed: rows.filter(row => row.type == "del").length }
            // The whole diff's rows must rebuild both versions exactly.
            let rebuilt = (kept: Row[], lines: string[]) => kept.length == lines.length && kept.every((row, index) => row.text == lines[index])
            if (!rebuilt(rows.filter(row => row.type != "del"), newLines) || !rebuilt(rows.filter(row => row.type != "add"), oldLines))
                report(where)(`${path}: the diff's rows don't rebuild the file`)
        }
        let record: TourFile = {
            path,
            pr,
            sha,
            ...optional("url", fileUrl(web, sha, path)),
            status,
            ...binary ? { binary } : { stat },
            ...optional("patch", patch),
            hunkLines: patch ? parseRows(patch).flatMap(row => row.newNo ? [row.newNo] : []) : [],
        }
        return { key, path, status, oldLines, newLines, rows, record, text: status == "deleted" ? oldText : newText }
    }

    // The .gitattributes files that apply to a path in a commit, by their folders.
    let attributeTexts = new Map<string, string | undefined>()
    function attributesAt(commit: string, path: string) {
        let files = new Map<string, string>()
        for (let folder of attributeFolders(path)) {
            let key = `${commit}:${folder}`
            if (!attributeTexts.has(key)) {
                let text: string | undefined
                try {
                    text = decodeText(git.blob(commit, attributesPath(folder)))
                } catch {
                    text = undefined
                }
                attributeTexts.set(key, text)
            }
            let text = attributeTexts.get(key)
            if (text != undefined)
                files.set(folder, text)
        }
        return files
    }

    function unchangedFile(key: string, path: string, where: string): LoadedFile | undefined {
        for (let entry of entries.values()) {
            if (entry.changes.has(path))
                report(where)(`${path} is shown unchanged, but ${stackLabel(entry.key)} changes it`)
        }
        let text = decodeText(git.blob(top, path))
        let lines = splitLines(text)
        let record: TourFile = { path, sha: top, ...optional("url", fileUrl(web, top, path)), status: "unchanged", hunkLines: [], contents: text }
        let rows = lines.map((line, index): Row => ({ type: "ctx", oldNo: index + 1, newNo: index + 1, text: line }))
        return { key, path, status: "unchanged", oldLines: lines, newLines: lines, rows, record, text }
    }

    // Names are defined only on lines a tour can show in its code map's files: their excerpts and their patches'
    // lines. Other files, such as tests and generated code, and documents define nothing a reader follows.
    let visible = new Map<string, Set<number>>()
    function view(file: LoadedFile, spec: FocusEntry[] | undefined, where: string, defines = true): TourView {
        let lines = visible.get(file.key) ?? new Set(file.record.hunkLines)
        if (defines)
            visible.set(file.key, lines)
        if (!spec?.length || file.record.binary)
            return { file: file.key }
        let focus = focusExcerpt(file, focusLines(file, spec, report(where)), report(where))
        if (defines) {
            for (let line of focus?.lines ?? [])
                lines.add(line)
        }
        return focus ? { file: file.key, focus } : { file: file.key }
    }

    let unique = (kind: string, ids: string[]) => {
        let seen = new Set<string>()
        for (let id of ids) {
            if (seen.has(id))
                problems.push(`${kind} ${id} is defined twice`)
            seen.add(id)
        }
        return seen
    }
    let laneIds = unique("lane", source.lanes.map(lane => lane.id))
    let nodeIds = unique("node", source.nodes.map(node => node.id))
    unique("stop", source.stops.map(stop => stop.id))
    let screenIds = unique("screen", (source.screens ?? []).map(screen => screen.id))

    let nodes: Resolution["nodes"] = []
    for (let { focus, ...node } of source.nodes) {
        let where = `node ${node.id}`
        if (!laneIds.has(node.lane))
            report(where)(`unknown lane ${node.lane}`)
        knownPr(node.pr, where)
        let file = loadFile(node.path, node.pr, where)
        if (!file)
            continue
        if (file.status != "unchanged" && /^(not changed|unchanged logic)/i.test(node.summary))
            report(where)("the summary leads with what didn't change, but the file has a diff")
        nodes.push(view(file, focus, where))
    }
    let nodeById = new Map(source.nodes.map(node => [node.id, node]))
    let stops: Resolution["stops"] = []
    for (let { focus, ...stop } of source.stops) {
        let where = `stop ${stop.id}`
        knownPr(stop.pr, where)
        for (let id of stop.nodes) {
            if (!nodeIds.has(id))
                report(where)(`unknown node ${id}`)
            else if (!stop.key?.includes(id) && !stop.notes?.[id])
                report(where)(`${id} is collapsed but has no note`)
        }
        for (let id of stop.key ?? []) {
            if (!stop.nodes.includes(id))
                report(where)(`key file ${id} isn't one of its files`)
        }
        for (let [id, note] of Object.entries(stop.notes ?? {})) {
            let node = nodeById.get(id)
            if (!stop.nodes.includes(id))
                report(where)(`a note for ${id}, which isn't one of its files`)
            else if (node?.pr != undefined && /^not changed/i.test(note))
                report(where)(`the note for ${id} starts with what didn't change, but the file has a diff`)
        }
        for (let id of stop.screens ?? []) {
            if (!screenIds.has(id))
                report(where)(`unknown screen ${id}`)
        }
        let views: Record<string, TourView> = {}
        for (let [id, spec] of Object.entries(focus ?? {})) {
            let node = nodeById.get(id)
            if (!node || !stop.nodes.includes(id)) {
                report(where)(`focus for ${id}, which isn't one of its files`)
                continue
            }
            let file = loadFile(node.path, node.pr, `${where} / ${id}`)
            if (file)
                views[id] = view(file, spec, `${where} / ${id}`)
        }
        stops.push(views)
    }

    let otherFiles: Resolution["otherFiles"] = []
    for (let { focus, ...other } of source.otherFiles ?? []) {
        let where = `other file ${other.path}`
        knownPr(other.pr, where)
        let file = loadFile(other.path, other.pr, where)
        if (file)
            otherFiles.push(view(file, focus, where, false))
    }

    let documents: Resolution["documents"] = []
    for (let { path, pr } of source.documents ?? []) {
        let where = `document ${path}`
        knownPr(pr, where)
        let file = loadFile(path, pr, where)
        if (!file)
            continue
        if (file.status == "deleted") {
            report(where)("a deleted document can't be shown")
            continue
        }
        documents.push({ markdown: file.text, view: view(file, ["all"], where, false) })
    }

    for (let edge of source.edges ?? []) {
        if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to))
            problems.push(`edge ${edge.from}→${edge.to}: unknown node`)
    }
    if (source.seam && !laneIds.has(source.seam.afterLane))
        problems.push(`seam: unknown lane ${source.seam.afterLane}`)
    if (source.overview.walkStart && !screenIds.has(source.overview.walkStart))
        problems.push(`overview: unknown screen ${source.overview.walkStart}`)
    if (!screenIds.size && !source.overview.noScreens)
        problems.push("overview: a tour without screens says why in noScreens")
    if (screenIds.size && source.overview.noScreens)
        problems.push("overview: noScreens says why there are no screens, but the tour has some")

    let screens: Resolution["screens"] = []
    for (let screen of source.screens ?? []) {
        let where = `screen ${screen.id}`
        for (let id of screen.path ?? []) {
            if (!nodeIds.has(id))
                report(where)(`unknown node ${id}`)
        }
        let from = isAbsolute(screen.image) ? screen.image : resolvePath(options.sourceDirectory, screen.image)
        let size: ReturnType<typeof imageSize>
        try {
            size = imageSize(readFileSync(from))
        } catch (error) {
            report(where)(`its image couldn't be read: ${message(error)}`)
            continue
        }
        if (!size) {
            report(where)("its image isn't a PNG or JPEG")
            continue
        }
        if (!size.width || !size.height) {
            report(where)(`${screen.image} has zero width or height`)
            continue
        }
        for (let hotspot of screen.hotspots ?? []) {
            if (hotspot.to && !screenIds.has(hotspot.to))
                report(where)(`unknown target ${hotspot.to}`)
            if (hotspot.x + hotspot.w > size.width || hotspot.y + hotspot.h > size.height)
                report(where)(`the hotspot "${hotspot.label}" runs past the ${size.width}×${size.height} screenshot`)
        }
        let image = source.version == 1 ? `screens/${screen.id}.${size.type}` : screen.image
        if (!image.endsWith(`.${size.type}`))
            report(where)(`its image must end in .${size.type}`)
        screenshots.push({ from, to: image })
        screens.push({ width: size.width, height: size.height })
    }

    let symbols: Tour["symbols"] = {}
    for (let [key, lines] of visible) {
        let file = files.get(key)
        if (!file || isTestPath(file.path))
            continue
        for (let line of [...lines].sort((a, b) => a - b)) {
            let name = definedName(file.newLines[line - 1] ?? "")
            if (!name)
                continue
            let definitions = symbols[name] ??= []
            if (!definitions.some(definition => definition.file == key && definition.line == line))
                definitions.push({ file: key, line })
        }
    }

    // The tour shows every file its pull requests change, so it can be checked against them, and All files is all.
    for (let entry of entries.values()) {
        for (let [path, change] of entry.changes) {
            if (!change.submodule && !files.has(`${entry.key}:${path}`)) {
                let label = stackLabel(entry.key)
                problems.push(
                    `${label} changes ${path}, which the tour doesn't show as ${label}'s: give it a node, an otherFiles entry, or a document with pr ${
                        JSON.stringify(entry.key)
                    }`,
                )
            }
        }
    }

    if (problems.length)
        return { screenshots, problems: [...new Set(problems)] }

    let authored = TourSource.parse({
        ...source,
        format: tourFormat,
        version: tourVersion,
        screens: source.screens?.map((screen, index) => ({ ...screen, image: screenshots[index]!.to })),
    })
    let resolved: Resolution = {
        sourceHash: sourceHash(authored),
        repository: optional("url", web),
        base: baseSha,
        stack: source.stack.map(({ number, url, head }) => {
            let key = stackKey({ number, head })
            let entry = entries.get(key)!
            let stats = [...files.values()].flatMap(file => file?.record.pr == key && file.record.stat ? [file.record.stat] : [])
            return {
                head: entry.head.sha,
                base: entry.base.sha,
                ...optional("url", number == undefined || url ? undefined : pullRequestUrl(web, number)),
                stat: {
                    files: entry.changes.size,
                    added: stats.reduce((sum, stat) => sum + stat.added, 0),
                    removed: stats.reduce((sum, stat) => sum + stat.removed, 0),
                },
            }
        }),
        documents,
        nodes,
        stops,
        otherFiles,
        screens,
        files: Object.fromEntries([...files.values()].flatMap(file => file ? [[file.key, file.record]] : [])),
        symbols,
    }
    // A tour that its own format refuses is this tool's mistake, not the author's, but it still mustn't be written.
    let document = { ...authored, resolved }
    let checked = parseTour(document, "build")
    return checked.ok
        ? { tour: checked.value, document, screenshots, problems }
        : { screenshots, problems: checked.problems.map(problem => `resolved tour: ${problem}`) }
}

function optional<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
    return value == undefined ? {} : { [key]: value } as Record<K, V>
}

function message(error: unknown) {
    return error instanceof Error ? error.message : String(error)
}
