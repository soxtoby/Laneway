// Opening a Laneway Tour in the desktop app: main reads the tour the reader chooses, and its screenshots.

/** A tour the reader chose, as its folder holds it: the renderer checks its format. */
export type TourOpenResult = { ok: true; tourId: string; tour: unknown } | { ok: false; cancelled?: boolean; reason?: string }

/**
 * How an opened tour stands against its commits in the repository it's open in: checked, not checked because the
 * repository lacks some of them, or mismatched, with what doesn't match.
 */
export type TourCheckResult =
    | { ok: true; check: { state: "checked" } | { state: "unchecked"; missing: string[] } | { state: "mismatch"; problems: string[] } }
    | { ok: false; reason: string }

/** One of an opened tour's screenshots. */
export type TourImageResult = { ok: true; bytes: Uint8Array; mimeType: string } | { ok: false; reason: string }
