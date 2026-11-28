// Opening a Laneway Tour in the desktop app: main reads the tour the reader chooses, and its screenshots.

/** A tour the reader chose, as its folder holds it: the renderer checks its format. */
export type TourOpenResult = { ok: true; tourId: string; tour: unknown } | { ok: false; cancelled?: boolean; reason?: string }

/** One of an opened tour's screenshots. */
export type TourImageResult = { ok: true; bytes: Uint8Array; mimeType: string } | { ok: false; reason: string }
