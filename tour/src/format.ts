import { z } from "zod"

// Version 2 keeps the author's fields and the generated data in one file. Readers and publishing still use the
// version 1 snapshot, so hosted tours need neither the author's instructions nor a matching server upgrade.
export let tourFormat = "laneway-tour"
export let tourVersion = 2

/** An ID that names one thing in a tour, and stays usable in a page's element IDs. */
let id = z.string().regex(/^[A-Za-z0-9][\w.-]*$/, "Use letters, digits, '_', '-' and '.', starting with a letter or digit")
let text = z.string().trim().min(1)
let ref = z.string().min(1).regex(/^[^-\s][^\s]*$/, "A Git ref or commit, without spaces, not starting with '-'")
let path = z.string().min(1).refine(value => !value.startsWith("/") && !value.split("/").includes(".."), "A path within the repository")
let number = z.int().positive()
/** A stack entry, as other parts of a tour name it: its pull request's number, or its head for one without. */
let entry = z.union([number, z.string().min(1)])
let https = z.url({ protocol: /^https$/, hostname: z.regexes.domain })
let tier = z.enum(["look", "core", "supporting"]).meta({ description: "Look closely, Core, or Supporting" })

let focusEntry = z.union([
    z.string().min(1).meta({
        description:
            'The first line containing this text after the line the last such text found, or else in the whole file; "changes" is every changed line, "all" the whole file',
    }),
    z.strictObject({ a: z.string().min(1), n: z.int().positive() }).meta({ description: "`n` lines from the line containing `a`" }),
    z.strictObject({ re: z.string().min(1) }).meta({ description: "Every line matching this regular expression" }),
])
let focus = z.array(focusEntry).meta({
    description: "The lines a focused diff shows; gaps of up to two lines between them show too, and a deletion shows with the line after it",
})

let pullRequest = z.strictObject({
    number: number.optional().meta({ description: "Its pull request's number; a branch without one is named by its head" }),
    title: text,
    head: ref.meta({ description: "The branch or commit it proposes; for a branch without a pull request, the branch" }),
    side: text.optional().meta({ description: "Which side of the code it changes, such as client or server" }),
    note: text.optional().meta({ description: "Something a reviewer should know first, such as that it's behind the one below" }),
    url: https.optional().meta({ description: "Its page, when the repository's remote doesn't give one" }),
})

let decision = z.strictObject({
    choice: text,
    why: text,
    tradeoff: text,
    inferred: z.boolean().optional().meta({ description: "The pull request doesn't state this rationale; the author's agent inferred it" }),
})

let stop = z.strictObject({
    id,
    title: text,
    tier,
    pr: entry.nullish().meta({ description: "The stack entry it covers, by number, or by head for one without a pull request" }),
    why: text.meta({ description: "Why this part exists and what changed in behaviour, behaviour first, then its logic as pseudo-code where it helps" }),
    points: z.array(text).optional().meta({ description: "What changed in behaviour, a point each" }),
    ui: text.optional().meta({ description: "What to look for in the app" }),
    screens: z.array(id).optional(),
    nodes: z.array(id).min(1).meta({ description: "Its files, as code map nodes" }),
    key: z.array(id).optional().meta({ description: "The files whose diffs it shows; the rest collapse to their notes" }),
    notes: z.record(id, text).optional().meta({ description: "What changed in each collapsed file" }),
    decisions: z.array(decision).optional(),
    focus: z.record(id, focus).optional().meta({ description: "The lines a file's diff shows in this stop, in place of its node's" }),
})

let node = z.strictObject({
    id,
    label: text,
    path,
    pr: entry.nullish().meta({
        description: "The stack entry that changes it, by number, or by head for one without a pull request; none for a file shown unchanged",
    }),
    lane: id,
    row: z.number().nonnegative().meta({ description: "Its place along its lane" }),
    summary: text.meta({ description: "What changed, led by what it does now" }),
    focus: focus.optional(),
})

let hotspot = z.strictObject({
    x: z.number().nonnegative(),
    y: z.number().nonnegative(),
    w: z.number().positive(),
    h: z.number().positive(),
    label: text,
    to: id.nullish().meta({ description: "The screen it leads to; without one, it only says what it does" }),
}).meta({ description: "A clickable area, in the screenshot's pixels" })

let screen = z.strictObject({
    id,
    title: text,
    short: text.meta({ description: "Its name in the flow of screens" }),
    image: z.string().min(1).meta({ description: "A PNG or JPEG screenshot, relative to the tour source" }),
    col: z.number().nonnegative().meta({ description: "Its place down the flow of screens" }),
    row: z.number().nonnegative().meta({ description: "Its place across the flow of screens" }),
    entry: text.optional().meta({ description: "How a user arrives at it" }),
    requests: z.array(text).optional().meta({ description: "The requests it makes" }),
    path: z.array(id).optional().meta({ description: "The code map nodes it runs" }),
    hotspots: z.array(hotspot).optional(),
})

let document = z.strictObject({
    title: text,
    path,
    pr: entry.nullish().meta({ description: "The stack entry that adds or changes it, by number, or by head for one without a pull request" }),
    label: text.optional().meta({ description: "What it is, beside its title, such as an ADR's number" }),
})

let otherFile = z.strictObject({
    path,
    pr: entry.nullish(),
    note: text.meta({ description: "What changed, such as tests or generated code" }),
    focus: focus.optional(),
})

let overview = z.strictObject({
    goal: text,
    risk: text.meta({ description: "How risky merging is, and why" }),
    issue: text.optional(),
    walkStart: id.optional().meta({ description: "The screen the walk through the app starts at" }),
    walkIntro: text.optional().meta({ description: "How to walk through the app, such as who to sign in as" }),
    noScreens: text.optional().meta({ description: "Why it shows no screens of the app. A tour without screens needs it" }),
})

let lane = z.strictObject({ id, label: text })
let seam = z.strictObject({
    afterLane: id.meta({ description: "The last lane above the seam" }),
    left: text.meta({ description: "What lies above it, such as the client" }),
    right: text.meta({ description: "What lies below it, such as the server" }),
})
let edge = z.strictObject({ from: id, to: id, label: text, http: z.boolean().optional() })

let legacySource = z.strictObject({
    format: z.literal("laneway-tour-source"),
    version: z.literal(1),
    title: text,
    base: ref.meta({ description: "What the stack is built on, such as origin/main" }),
    remote: z.string().min(1).optional().meta({
        description: "The remote whose GitHub pages the tour links its files and pull requests to; origin by default",
    }),
    stack: z.array(pullRequest).min(1).meta({ description: "The pull requests, or branches without one, from the one on the base up" }),
    overview,
    documents: z.array(document).optional().meta({ description: "Documents whose diffs show rendered on the overview, such as a decision record" }),
    lanes: z.array(lane).min(1).meta({ description: "The code map's lanes, top to bottom, such as Pages, Components, API routes" }),
    seam: seam.optional(),
    nodes: z.array(node).min(1).meta({ description: "The code map's files" }),
    edges: z.array(edge).optional(),
    stops: z.array(stop).min(1),
    otherFiles: z.array(otherFile).optional().meta({ description: "Changed files outside the code map, shown under All files" }),
    screens: z.array(screen).optional(),
})

let screenshot = z.string().regex(/^screens\/[\w.-]+\.(png|jpg)$/).meta({ description: "A PNG or JPEG in screens/ beside tour.json, such as screens/menu.png" })
export let TourSource = legacySource.extend({
    format: z.literal(tourFormat),
    version: z.literal(tourVersion),
    screens: z.array(screen.extend({ image: screenshot })).optional(),
}).meta({
    title: "Laneway tour source",
    description: "Its overview's goal, and its whys, points, ui, summaries, notes, and decisions, are GitHub Flavored Markdown",
})

export type TourSource = z.infer<typeof TourSource>

/** What a walk is written from: a tour's screens. A file holding only these fields is a walk's whole source. */
export let WalkSource = z.looseObject({
    overview: z.looseObject({ walkIntro: overview.shape.walkIntro }).optional(),
    screens: z.array(screen.extend({ image: screenshot })).min(1),
}).meta({ title: "Laneway walk source", description: "A tour.json, or a file with only its screens and its overview's walkIntro" })
export type WalkSource = z.infer<typeof WalkSource>
export type LegacySource = z.infer<typeof legacySource>
export type FocusEntry = z.infer<typeof focusEntry>

let sha = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/)
let commit = z.strictObject({ ref, sha })
let stat = z.strictObject({ added: z.int().nonnegative(), removed: z.int().nonnegative() })
let fileKey = z.string().min(1)

let gap = z.strictObject({
    side: z.enum(["additions", "deletions"]),
    lineNumber: z.int().nonnegative(),
    hidden: z.int().nonnegative(),
    changed: z.int().nonnegative(),
}).meta({ description: "Lines a focused diff hides after one of its hunks: `hidden` of the file as it is now, `changed` of them changed" })

let excerpt = z.strictObject({
    patch: z.string(),
    lead: z.strictObject({ hidden: z.int().nonnegative(), changed: z.int().nonnegative() }),
    gaps: z.array(gap),
    lines: z.array(z.int().positive()).meta({ description: "The new file's lines it shows" }),
    deleted: z.array(z.int().positive()).meta({ description: "The old file's deleted lines it shows" }),
})

let view = z.strictObject({
    file: fileKey,
    focus: excerpt.optional().meta({ description: "Only the lines that matter; without it the file shows whole" }),
})

let file = z.strictObject({
    path,
    pr: entry.optional(),
    sha,
    url: https.optional(),
    status: z.enum(["added", "modified", "deleted", "unchanged"]),
    binary: z.boolean().optional(),
    stat: stat.optional(),
    patch: z.string().optional().meta({ description: "The pull request's diff of the file, with three lines of context" }),
    hunkLines: z.array(z.int().positive()).meta({ description: "The new file's lines its patch shows" }),
    contents: z.string().optional().meta({ description: "An unchanged file's text" }),
})

export let Tour = z.strictObject({
    format: z.literal(tourFormat),
    version: z.literal(1),
    title: text,
    repository: z.strictObject({ url: https.optional() }),
    base: commit,
    stack: z.array(z.strictObject({
        number: number.optional(),
        title: text,
        head: commit,
        base: commit.meta({ description: "Where it forks from what it's built on" }),
        url: https.optional(),
        side: text.optional(),
        note: text.optional(),
        stat: stat.extend({ files: z.int().nonnegative() }),
    })).min(1),
    overview,
    documents: z.array(document.omit({ path: true, pr: true }).extend({ file: fileKey, url: https.optional(), markdown: z.string(), view })),
    lanes: z.array(lane).min(1),
    seam: seam.optional(),
    nodes: z.array(node.omit({ focus: true }).extend({ pr: entry.optional(), file: fileKey, view })).min(1),
    edges: z.array(edge),
    stops: z.array(stop.omit({ focus: true }).extend({ pr: entry.optional(), views: z.record(id, view) })).min(1),
    otherFiles: z.array(otherFile.omit({ focus: true }).extend({ pr: entry.optional(), file: fileKey, view })),
    screens: z.array(screen.extend({
        hotspots: z.array(hotspot.extend({ to: id.optional() })).optional(),
        image: screenshot,
        width: z.int().positive(),
        height: z.int().positive(),
    })),
    files: z.record(fileKey, file),
    symbols: z.record(z.string().min(1), z.array(z.strictObject({ file: fileKey, line: z.int().positive() }))).meta({
        description: "Where each name the tour shows is defined, on lines it can show",
    }),
}).meta({ title: "Laneway tour" })

export type Tour = z.infer<typeof Tour>

let resolution = z.strictObject({
    sourceHash: z.int(),
    repository: Tour.shape.repository,
    base: sha,
    stack: z.array(z.strictObject({ head: sha, base: sha, url: https.optional(), stat: Tour.shape.stack.element.shape.stat })),
    documents: z.array(Tour.shape.documents.element.pick({ markdown: true, view: true })),
    nodes: z.array(view),
    stops: z.array(Tour.shape.stops.element.shape.views),
    otherFiles: z.array(view),
    screens: z.array(Tour.shape.screens.element.pick({ width: true, height: true })),
    files: Tour.shape.files,
    symbols: Tour.shape.symbols,
})
export type Resolution = z.infer<typeof resolution>
let tourDocument = TourSource.extend({ resolved: resolution })
export type TourDocument = z.infer<typeof tourDocument>
/** A stack entry as a tour names it: its pull request's number, or its head for a branch without one. */
export type StackKey = number | string
export type StackEntry = Tour["stack"][number]

export function stackKey(entry: { number?: number; head: string | { ref: string } }): StackKey {
    return entry.number ?? (typeof entry.head == "string" ? entry.head : entry.head.ref)
}

/** How a stack entry is shown: `#12` for a pull request, its branch otherwise. */
export function stackLabel(key: StackKey) {
    return typeof key == "number" ? `#${key}` : key
}
export type TourFile = Tour["files"][string]
export type TourView = z.infer<typeof view>
export type TourExcerpt = z.infer<typeof excerpt>

export type Parsed<T> = { ok: true; value: T } | { ok: false; problems: string[] }

/** Rebuilding replaces even an incomplete or outdated resolution. Every authored key is still checked. */
export function parseSource(input: unknown): Parsed<TourSource | LegacySource> {
    if (input && typeof input == "object" && "format" in input) {
        if (input.format == "laneway-tour-source")
            return parse(input, legacySource, "laneway-tour-source", 1, "tour source")
        if (input.format == tourFormat && "version" in input && input.version === 1)
            return { ok: false, problems: ["This is a version 1 snapshot. Build the editable tour.json or the original tour-source.json instead."] }
    }
    if (input && typeof input == "object" && "resolved" in input)
        input = without(input, "resolved")
    return parse(input, TourSource, tourFormat, tourVersion, "tour")
}

export function parseWalkSource(input: unknown): Parsed<WalkSource> {
    let result = WalkSource.safeParse(input)
    return result.success ? { ok: true, value: result.data } : { ok: false, problems: problems(result.error) }
}

/** Detect accidental edits between builds before pairing authored and generated arrays by position. */
export function sourceHash(source: TourSource) {
    let json = JSON.stringify(source)
    let hash = 2166136261
    for (let index = 0; index < json.length; index++)
        hash = Math.imul(hash ^ json.charCodeAt(index), 16777619)
    return hash
}

/** The builder needs the failing fields, even when only generated data is invalid. */
export function parseTour(input: unknown, purpose: "read" | "build" = "read"): Parsed<Tour> {
    let header = input && typeof input == "object" ? input as { format?: unknown; version?: unknown } : {}
    if (header.version == 1)
        return parse(input, Tour, tourFormat, 1, "tour")
    if (header.format == tourFormat && header.version != undefined && header.version != tourVersion)
        return { ok: false, problems: [`This tour is version ${String(header.version)}. This reader supports versions 1 and ${tourVersion}.`] }
    let parsed = parse(input, tourDocument, tourFormat, tourVersion, "tour")
    if (!parsed.ok) {
        if (purpose == "read" && header.format == tourFormat && parseSource(input).ok)
            return { ok: false, problems: ["This tour needs to be built. Run laneway-tour build tour.json."] }
        return parsed
    }
    let { resolved, ...source } = parsed.value
    if (sourceHash(source) != resolved.sourceHash || !matchesSource(source, resolved))
        return { ok: false, problems: ["This tour has changed since it was built. Run laneway-tour build tour.json again."] }

    return { ok: true, value: snapshot(source, resolved) }
}

function matchesSource(source: TourSource, resolved: Resolution) {
    let arrays = ["stack", "documents", "nodes", "stops", "otherFiles", "screens"] as const
    if (arrays.some(key => (source[key]?.length ?? 0) != resolved[key].length))
        return false

    let matches = (item: { path: string; pr?: StackKey | null }, view: TourView) => {
        let file = resolved.files[view.file]
        return view.file == `${item.pr ?? "unchanged"}:${item.path}` && file?.path == item.path && file.pr === (item.pr ?? undefined)
    }
    let nodes = new Map(source.nodes.map(node => [node.id, node]))
    return source.nodes.every((node, i) => matches(node, resolved.nodes[i]!))
        && resolved.documents.every(({ view }, i) => matches(source.documents![i]!, view))
        && resolved.otherFiles.every((view, i) => matches(source.otherFiles![i]!, view))
        && resolved.stops.every((views, i) => {
            let stop = source.stops[i]!
            return Object.keys(views).length == Object.keys(stop.focus ?? {}).length && Object.entries(views).every(([id, view]) => {
                let node = nodes.get(id)
                return node && stop.nodes.includes(id) && stop.focus?.[id] && matches(node, view)
            })
        })
}

function snapshot(source: TourSource, resolved: Resolution): Tour {
    let nodeById = new Map(source.nodes.map(node => [node.id, node]))
    let laneOrder = new Map(source.lanes.map((lane, index) => [lane.id, index]))
    let byFlow = (a: string, b: string) => {
        let one = nodeById.get(a)
        let other = nodeById.get(b)
        return !one || !other ? 0 : (laneOrder.get(one.lane) ?? 0) - (laneOrder.get(other.lane) ?? 0) || one.row - other.row
    }

    return {
        format: tourFormat,
        version: 1,
        title: source.title,
        repository: resolved.repository,
        base: { ref: source.base, sha: resolved.base },
        stack: source.stack.map(({ head, ...entry }, index) => {
            let result = resolved.stack[index]!
            return {
                ...entry,
                ...result,
                head: { ref: head, sha: result.head },
                base: { ref: source.stack[index - 1]?.head ?? source.base, sha: result.base },
            }
        }),
        overview: source.overview,
        documents: (source.documents ?? []).map(({ title, label }, index) => {
            let result = resolved.documents[index]!
            let file = result.view.file
            return { title, label, ...result, file, url: resolved.files[file]?.url }
        }),
        lanes: source.lanes,
        seam: source.seam,
        edges: source.edges ?? [],
        nodes: source.nodes.map((node, index) => {
            let view = resolved.nodes[index]!
            return { ...defined(without(node, "focus")), file: view.file, view }
        }),
        stops: source.stops.map((stop, index) => ({
            ...defined(without(stop, "focus")),
            nodes: [...stop.nodes].sort(byFlow),
            views: resolved.stops[index]!,
        })),
        otherFiles: (source.otherFiles ?? []).map((other, index) => {
            let view = resolved.otherFiles[index]!
            return { ...defined(without(other, "focus")), file: view.file, view }
        }),
        screens: (source.screens ?? []).map(({ hotspots, ...screen }, index) => ({
            ...screen,
            ...resolved.screens[index]!,
            hotspots: hotspots?.map(defined),
        })),
        files: resolved.files,
        symbols: resolved.symbols,
    }
}

function without<T extends object, K extends keyof T>(value: T, key: K) {
    let copy = { ...value }
    delete copy[key]
    return copy
}

function defined<T extends object>(value: T) {
    return Object.fromEntries(Object.entries(value).filter(([, field]) => field != null)) as { [K in keyof T]: Exclude<T[K], null> }
}

function parse<T>(input: unknown, schema: z.ZodType<T>, format: string, version: number, name: string): Parsed<T> {
    let header = input && typeof input == "object" ? input as { format?: unknown; version?: unknown } : {}
    if (header.format != format)
        return { ok: false, problems: [`This isn't a Laneway ${name}: its format should be "${format}".`] }
    if (header.version == undefined)
        return { ok: false, problems: [`This ${name} has no version.`] }
    if (header.version != version)
        return { ok: false, problems: [`This ${name} is version ${String(header.version)}; this reads version ${version}.`] }
    let result = schema.safeParse(input)
    return result.success ? { ok: true, value: result.data } : { ok: false, problems: problems(result.error) }
}

function problems(error: z.ZodError) {
    return error.issues.map(issue => `${issuePath(issue.path)}: ${issue.message}`)
}

function issuePath(path: PropertyKey[]) {
    return path.reduce<string>((text, part) => typeof part == "number" ? `${text}[${part}]` : text ? `${text}.${String(part)}` : String(part), "") || "(top)"
}

/** The JSON Schema of the authored fields, the complete built tour.json, or the fields a walk is written from. */
export function jsonSchema(kind: "source" | "tour" | "walk") {
    return z.toJSONSchema({ source: TourSource, tour: tourDocument, walk: WalkSource }[kind], { target: "draft-2020-12" })
}
