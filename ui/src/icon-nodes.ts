import type { IconNode } from "@tabler/icons-react"

/** A Tabler icon's shapes, drawn on its 24-unit grid. */
export type CatalogNode = [tag: string, attributes: Record<string, string>][]

/**
 * Tabler's selector, which `ExpandAllIcon` draws, repeated for the diff's expand control: Pierre owns
 * that part of the page, so it is built without React.
 */
export let expandAllNode: CatalogNode = [["path", { d: "M8 9l4 -4l4 4" }], ["path", { d: "M16 15l-4 4l-4 -4" }]]

/** The selector's chevrons turned to face each other, as Tabler draws no collapse-all. */
export let collapseAllNode: IconNode = [["path", { d: "M8 5l4 4l4 -4", key: "svg-0" }], ["path", { d: "M16 19l-4 -4l-4 4", key: "svg-1" }]]

/** Publish's arrow with a second head, for a force publish, as Tabler draws none. */
export let forcePublishNode: IconNode = [["path", { d: "M12 10v10", key: "svg-0" }], ["path", { d: "M8 14l4 -4l4 4", key: "svg-1" }], ["path", {
    d: "M8 18l4 -4l4 4",
    key: "svg-2",
}], ["path", { d: "M4 4h16", key: "svg-3" }]]

/** Hand-drawn 16-unit strokes for concepts Tabler has no icon for. */
export let customIconPaths = {
    // A head with no branch line above it: the node and its history, cut off from any ref.
    detached: "M5.5 9a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M8 11.5V15M8 1.5v1M8 4.5v1.5",
} as const
