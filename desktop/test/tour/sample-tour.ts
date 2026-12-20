import { parseTour, type Tour } from "../../src/tour/format"

// A made-up tour of two pull requests to a bakery's order code, written out whole so viewer tests need no Git.
//   #21 changes orders.ts and adds pricing.ts; #22 changes orders.ts again; labels.ts is shown unchanged.
//   `total` is defined once, at line 3 of orders.ts, which both pull requests show; `round` is defined in two places.

let sha = (digit: string) => digit.repeat(40)

let ordersPatch21 =
    'diff --git a/src/orders.ts b/src/orders.ts\n--- a/src/orders.ts\n+++ b/src/orders.ts\n@@ -1,6 +1,6 @@\n import { round } from "./pricing"\n \n export function total(items: number[]) {\n-    return items.length\n+    return round(items.reduce((sum, item) => sum + item, 0))\n }\n \n'
let ordersPatch22 =
    "diff --git a/src/orders.ts b/src/orders.ts\n--- a/src/orders.ts\n+++ b/src/orders.ts\n@@ -3,7 +3,8 @@\n export function total(items: number[]) {\n     return round(items.reduce((sum, item) => sum + item, 0))\n }\n \n export function round(value: number) {\n-    return value\n+    return Math.round(value)\n }\n+export let discount = 0\n"
let pricingPatch =
    "diff --git a/src/pricing.ts b/src/pricing.ts\nnew file mode 100644\n--- /dev/null\n+++ b/src/pricing.ts\n@@ -0,0 +1,3 @@\n+export function round(value: number) {\n+    return Math.round(value * 100) / 100\n+}\n"

export function sampleTour(): Tour {
    let tour = {
        format: "laneway-tour",
        version: 1,
        title: "Bakery: order totals",
        repository: { url: "https://github.com/example/bakery" },
        base: { ref: "main", sha: sha("a") },
        stack: [{
            number: 21,
            title: "Total orders",
            head: { ref: "totals", sha: sha("b") },
            base: { ref: "main", sha: sha("a") },
            side: "server",
            stat: { files: 2, added: 4, removed: 1 },
        }, {
            number: 22,
            title: "Round totals",
            head: { ref: "rounding", sha: sha("c") },
            base: { ref: "totals", sha: sha("b") },
            stat: { files: 1, added: 2, removed: 1 },
        }],
        overview: { goal: "Orders show their totals.", risk: "Low.", walkStart: "cart", walkIntro: "Open the cart." },
        documents: [],
        lanes: [{ id: "pages", label: "Pages" }, { id: "rules", label: "Rules" }],
        seam: { afterLane: "pages", left: "Client", right: "Server" },
        nodes: [{
            id: "orders",
            label: "orders.ts",
            path: "src/orders.ts",
            pr: 21,
            lane: "rules",
            row: 0,
            summary: "Totals an order.",
            file: "21:src/orders.ts",
            view: {
                file: "21:src/orders.ts",
                focus: {
                    patch:
                        "diff --git a/src/orders.ts b/src/orders.ts\n--- a/src/orders.ts\n+++ b/src/orders.ts\n@@ -3,3 +3,3 @@\n export function total(items: number[]) {\n-    return items.length\n+    return round(items.reduce((sum, item) => sum + item, 0))\n }\n",
                    lead: { hidden: 2, changed: 0 },
                    gaps: [{ side: "additions", lineNumber: 5, hidden: 1, changed: 0 }],
                    lines: [3, 4, 5],
                    deleted: [4],
                },
            },
        }, {
            id: "rounding",
            label: "orders.ts",
            path: "src/orders.ts",
            pr: 22,
            lane: "rules",
            row: 1,
            summary: "Rounds a total.",
            file: "22:src/orders.ts",
            view: { file: "22:src/orders.ts" },
        }, {
            id: "pricing",
            label: "pricing.ts",
            path: "src/pricing.ts",
            pr: 21,
            lane: "rules",
            row: 2,
            summary: "Rounds to cents.",
            file: "21:src/pricing.ts",
            view: { file: "21:src/pricing.ts" },
        }, {
            id: "labels",
            label: "labels.ts",
            path: "src/labels.ts",
            lane: "pages",
            row: 0,
            summary: "Shows a total.",
            file: "unchanged:src/labels.ts",
            view: { file: "unchanged:src/labels.ts" },
        }],
        edges: [{ from: "labels", to: "orders", label: "totals" }],
        stops: [{
            id: "totals",
            title: "Totals",
            tier: "core",
            pr: 21,
            why: "An order totals its items.",
            nodes: ["labels", "orders", "pricing"],
            key: ["orders"],
            notes: { labels: "Shows the total.", pricing: "Rounds to cents." },
            decisions: [{ choice: "Round at the end", why: "Fewer rounding errors.", tradeoff: "Line prices may not add up.", inferred: true }],
            views: {},
            screens: ["cart"],
        }, { id: "rounding", title: "Rounding", tier: "look", pr: 22, why: "Totals round to whole units.", nodes: ["rounding"], key: ["rounding"], views: {} }],
        otherFiles: [],
        screens: [{
            id: "cart",
            title: "Cart",
            short: "Cart",
            image: "screens/cart.png",
            col: 0,
            row: 0,
            width: 800,
            height: 465,
            hotspots: [{ x: 10, y: 10, w: 100, h: 40, label: "Pay", to: "paid" }],
        }, { id: "paid", title: "Paid", short: "Paid", image: "screens/paid.png", col: 1, row: 0, width: 800, height: 465, requests: ["POST /orders"] }],
        files: {
            "21:src/orders.ts": {
                path: "src/orders.ts",
                pr: 21,
                sha: sha("b"),
                status: "modified",
                stat: { added: 1, removed: 1 },
                patch: ordersPatch21,
                hunkLines: [1, 2, 3, 4, 5, 6],
            },
            "22:src/orders.ts": {
                path: "src/orders.ts",
                pr: 22,
                sha: sha("c"),
                status: "modified",
                stat: { added: 2, removed: 1 },
                patch: ordersPatch22,
                hunkLines: [3, 4, 5, 6, 7, 8, 9, 10],
            },
            "21:src/pricing.ts": {
                path: "src/pricing.ts",
                pr: 21,
                sha: sha("b"),
                status: "added",
                stat: { added: 3, removed: 0 },
                patch: pricingPatch,
                hunkLines: [1, 2, 3],
            },
            "unchanged:src/labels.ts": { path: "src/labels.ts", sha: sha("c"), status: "unchanged", hunkLines: [], contents: 'export let label = "Total"\n' },
        },
        symbols: {
            total: [{ file: "21:src/orders.ts", line: 3 }, { file: "22:src/orders.ts", line: 3 }],
            round: [{ file: "21:src/pricing.ts", line: 1 }, { file: "22:src/orders.ts", line: 7 }],
        },
    }
    let parsed = parseTour(tour)
    if (!parsed.ok)
        throw new Error(parsed.problems.join("\n"))
    return parsed.value
}

/** Preferences kept in memory, as a viewer with storage turned off keeps them. */
export function memoryPreferences(initial: Record<string, string> = {}) {
    let values = new Map(Object.entries(initial))
    return { values, get: (key: string) => values.get(key), set: (key: string, value: string) => void values.set(key, value) }
}
