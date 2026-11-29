import { attributeFolders, attributesPath, diffUnset, looksBinary } from "./attributes"
import { focusExcerpt, type FocusFile } from "./focus"
import { type StackKey, stackKey, stackLabel, type Tour, type TourExcerpt, type TourFile, type TourView } from "./format"
import { applyPatch, decodeText, parseRows, type Row, splitLines, wholeRows } from "./patch"
import { fileUrl, pullRequestUrl } from "./remote"
import { definedName } from "./symbols"

// Checks a tour against the commits it names, wherever they are: everything it shows that comes from the code must
// come again from the commits. Its patches must turn each base into its head, it must show every file its pull
// requests change, and its focused excerpts, gaps, stats, unchanged files, documents, links, and names must be what
// the commits give. What it says about them, and its screenshots, are its author's.

/** A file's change between two commits. A submodule's change is one a tour can't show. */
export interface CommitChange {
    status: "added" | "deleted" | "modified"
    submodule: boolean
}

/** A repository's commits, read for a check. Each fails rather than answer wrongly, such as when it can't reach them. */
export interface TourCommits {
    /** Those of the commits the repository doesn't have. */
    missing(commits: string[]): Promise<string[]>
    mergeBase(one: string, other: string): Promise<string | undefined>
    /** Each path that differs between two commits, without following renames. */
    changes(from: string, to: string): Promise<Map<string, CommitChange>>
    /** A file's bytes in a commit, or nothing when the commit has no file there. */
    read(commit: string, path: string): Promise<Uint8Array | undefined>
}

export type TourCheck =
    | { state: "checked" }
    /** The repository doesn't have all the tour's commits yet, so the tour couldn't be checked. */
    | { state: "unchecked"; missing: string[] }
    | { state: "mismatch"; problems: string[] }

let problemLimit = 20

export async function checkTour(tour: Tour, commits: TourCommits, options: { concurrency?: number } = {}): Promise<TourCheck> {
    let shas = [...new Set([tour.base.sha, ...tour.stack.flatMap(pr => [pr.base.sha, pr.head.sha])])]
    let missing = await commits.missing(shas)
    if (missing.length)
        return { state: "unchecked", missing }

    let problems: string[] = []
    let report = (message: string) => problems.push(message)
    let repository = tour.repository.url
    let top = tour.stack.at(-1)!.head.sha
    let prs = new Map(tour.stack.map(pr => [stackKey(pr), pr]))

    // Each pull request's diff runs from where it forks from the one below it, or from the tour's base.
    let changes = new Map<StackKey, Map<string, CommitChange>>()
    await Promise.all(tour.stack.map(async (pr, index) => {
        let below = index == 0 ? tour.base.sha : tour.stack[index - 1]!.head.sha
        let fork = await commits.mergeBase(below, pr.head.sha)
        if (fork != pr.base.sha)
            report(`${stackLabel(stackKey(pr))}: its diff starts at ${short(pr.base.sha)}, but it forks at ${fork ? short(fork) : "no commit"}`)
        changes.set(stackKey(pr), await commits.changes(pr.base.sha, pr.head.sha))
        // A branch without a pull request has no page; one with a pull request links to it, if anywhere.
        if (pr.url != undefined && (pr.number == undefined || (repository && pr.url != pullRequestUrl(repository, pr.number))))
            report(`${stackLabel(stackKey(pr))}: its link isn't its pull request's page`)
    }))
    if (problems.length)
        return mismatch(problems)

    // Every file a pull request changes is in the tour, as the change it is.
    for (let [key, changed] of changes) {
        let label = stackLabel(key)
        for (let [path, change] of changed) {
            let file = tour.files[`${key}:${path}`]
            if (change.submodule) {
                if (file)
                    report(`${label} ${path}: a submodule, which a tour can't show`)
            } else if (!file)
                report(`${label} changes ${path}, which the tour doesn't show`)
            else if (file.status != change.status)
                report(`${label} ${path}: the tour shows it ${file.status}, but it's ${change.status}`)
        }
    }

    let attributes = new Map<string, Promise<string | undefined>>()
    let attributesAt = (commit: string, folder: string) => {
        let key = `${commit}:${folder}`
        if (!attributes.has(key))
            attributes.set(key, commits.read(commit, attributesPath(folder)).then(bytes => bytes && decodeText(bytes)))
        return attributes.get(key)!
    }
    let binaryIn = async (commit: string, path: string) => {
        let files = new Map<string, string>()
        for (let folder of attributeFolders(path)) {
            let text = await attributesAt(commit, folder)
            if (text != undefined)
                files.set(folder, text)
        }
        return diffUnset(path, files)
    }

    // Each file read as its versions, from which everything shown of it is derived again.
    let read = new Map<string, FocusFile & { text: string }>()
    let added = new Map<StackKey, number>()
    let removed = new Map<StackKey, number>()
    // A file that can't be read as the tour says isn't compared further, nor is what's derived from it.
    let failed = new Set<string>()
    let failedPrs = new Set<StackKey>()
    await pool(Object.entries(tour.files), options.concurrency ?? 8, async ([key, file]) => {
        let where = file.pr == undefined ? file.path : `${stackLabel(file.pr)} ${file.path}`
        let fail = (message: string) => {
            failed.add(key)
            if (file.pr != undefined)
                failedPrs.add(file.pr)
            report(message)
        }
        if (file.status == "unchanged") {
            let loaded = await unchanged(key, file, where, fail)
            if (loaded)
                read.set(key, loaded)
            return
        }
        let pr = file.pr == undefined ? undefined : prs.get(file.pr)
        let change = pr && changes.get(stackKey(pr))?.get(file.path)
        if (!pr || key != `${stackKey(pr)}:${file.path}` || !change || change.submodule)
            return fail(`${where}: not a file its pull request changes`)
        let sha = file.status == "deleted" ? pr.base.sha : pr.head.sha
        if (file.sha != sha)
            report(`${where}: it names commit ${short(file.sha)}, not ${short(sha)}`)
        if (file.url != (repository ? fileUrl(repository, sha, file.path) : undefined))
            report(`${where}: its link isn't its page at ${short(sha)}`)
        let [oldBytes, newBytes] = await Promise.all([
            file.status == "added" ? new Uint8Array() : commits.read(pr.base.sha, file.path),
            file.status == "deleted" ? new Uint8Array() : commits.read(pr.head.sha, file.path),
        ])
        if (!oldBytes || !newBytes)
            return fail(`${where}: the commits don't hold it as the tour says`)
        let binary = await binaryIn(sha, file.path) || looksBinary(oldBytes) || looksBinary(newBytes)
        if (binary != !!file.binary)
            return fail(binary ? `${where}: the tour shows it as text, but Git diffs it as binary` : `${where}: the tour calls it binary, but it's text`)
        if (binary) {
            if (file.patch != undefined || file.stat || file.hunkLines.length)
                report(`${where}: a binary file with a diff`)
            return
        }
        let oldText = decodeText(oldBytes)
        let newText = decodeText(newBytes)
        if (file.patch == undefined || applyPatch(oldText, file.patch) !== newText)
            return fail(`${where}: its patch doesn't turn ${stackLabel(stackKey(pr))}'s base into its head`)
        let rows = parseRows(file.patch)
        let stat = { added: rows.filter(row => row.type == "add").length, removed: rows.filter(row => row.type == "del").length }
        if (!same(file.stat, stat))
            report(`${where}: its counts aren't its patch's`)
        if (!same(file.hunkLines, rows.flatMap(row => row.newNo ? [row.newNo] : [])))
            report(`${where}: the lines it marks as in its patch aren't`)
        added.set(stackKey(pr), (added.get(stackKey(pr)) ?? 0) + stat.added)
        removed.set(stackKey(pr), (removed.get(stackKey(pr)) ?? 0) + stat.removed)
        let oldLines = splitLines(oldText)
        read.set(key, {
            path: file.path,
            status: file.status,
            oldLines,
            newLines: splitLines(newText),
            rows: wholeRows(oldLines, file.patch),
            text: file.status == "deleted" ? oldText : newText,
        })
    })

    async function unchanged(key: string, file: TourFile, where: string, fail: (message: string) => void) {
        if (key != `unchanged:${file.path}` || file.pr != undefined)
            return fail(`${where}: shown unchanged under another name`)
        if (file.sha != top)
            report(`${where}: shown unchanged at ${short(file.sha)}, not the top of the stack`)
        if (file.url != (repository ? fileUrl(repository, top, file.path) : undefined))
            report(`${where}: its link isn't its page at ${short(top)}`)
        for (let [key, changed] of changes) {
            if (changed.has(file.path))
                report(`${where}: shown unchanged, but ${stackLabel(key)} changes it`)
        }
        let bytes = await commits.read(top, file.path)
        let text = bytes && decodeText(bytes)
        if (text == undefined || file.contents !== text)
            return fail(`${where}: its text isn't the file's at ${short(top)}`)
        let lines = splitLines(text)
        let rows = lines.map((line, index): Row => ({ type: "ctx", oldNo: index + 1, newNo: index + 1, text: line }))
        return { path: file.path, status: "unchanged" as const, oldLines: lines, newLines: lines, rows, text }
    }

    for (let pr of tour.stack) {
        let key = stackKey(pr)
        let changed = changes.get(key)!
        if (failedPrs.has(key))
            continue
        if (pr.stat.files != changed.size || pr.stat.added != (added.get(key) ?? 0) || pr.stat.removed != (removed.get(key) ?? 0))
            report(`${stackLabel(key)}: its counts aren't its files'`)
    }

    // Focused excerpts, and the gaps they say they leave, come again from the whole file.
    let views: [string, TourView][] = [
        ...tour.nodes.map(node => [`node ${node.id}`, node.view] as [string, TourView]),
        ...tour.stops.flatMap(stop => Object.entries(stop.views).map(([id, view]) => [`stop ${stop.id} / ${id}`, view] as [string, TourView])),
        ...tour.otherFiles.map(other => [`other file ${other.path}`, other.view] as [string, TourView]),
        ...tour.documents.map(document => [`document ${document.file}`, document.view] as [string, TourView]),
    ]
    for (let [where, view] of views) {
        let file = read.get(view.file)
        if (!tour.files[view.file])
            report(`${where}: no such file`)
        else if (!failed.has(view.file) && view.focus && (!file || !same(excerptOf(file, view.focus), view.focus)))
            report(`${where}: its focused lines aren't the file's`)
    }
    for (let document of tour.documents) {
        let file = read.get(document.file)
        if (file && (file.text !== document.markdown || document.url != tour.files[document.file]?.url))
            report(`document ${document.file}: it isn't the file's text`)
    }
    for (let [name, definitions] of Object.entries(tour.symbols)) {
        for (let definition of definitions) {
            let file = read.get(definition.file)
            if (file && definedName(file.newLines[definition.line - 1] ?? "") != name)
                report(`${name}: ${definition.file} doesn't define it at line ${definition.line}`)
        }
    }
    return problems.length ? mismatch(problems) : { state: "checked" }
}

function excerptOf(file: FocusFile, focus: TourExcerpt) {
    let selected = new Set(focus.lines)
    // Deletions at the end of a file are kept with its last line, or, where it has none left, with line 0.
    if (!file.newLines.length && focus.deleted.length)
        selected.add(0)
    return focusExcerpt(file, selected, () => {})
}

function mismatch(problems: string[]): TourCheck {
    let unique = [...new Set(problems)]
    let shown = unique.slice(0, problemLimit)
    if (unique.length > problemLimit)
        shown.push(`and ${unique.length - problemLimit} more`)
    return { state: "mismatch", problems: shown }
}

function short(sha: string) {
    return sha.slice(0, 7)
}

async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>) {
    let next = 0
    await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
        while (next < items.length)
            await work(items[next++]!)
    }))
}

/** Whether two values parsed from JSON hold the same data. */
function same(one: unknown, other: unknown): boolean {
    if (one === other)
        return true
    if (!one || !other || typeof one != "object" || typeof other != "object" || Array.isArray(one) != Array.isArray(other))
        return false
    let keys = Object.keys(one).filter(key => (one as Record<string, unknown>)[key] !== undefined)
    let otherKeys = Object.keys(other).filter(key => (other as Record<string, unknown>)[key] !== undefined)
    return keys.length == otherKeys.length && keys.every(key => same((one as Record<string, unknown>)[key], (other as Record<string, unknown>)[key]))
}
