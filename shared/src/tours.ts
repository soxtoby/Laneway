import { z } from "zod"
import { AISettingsSchema } from "./ai"
import { DiffSourceSchema } from "./changes"

export let TourSettingsSchema = z.object({
    ai: AISettingsSchema.omit({ prompt: true }).optional(),
})
export type TourSettings = z.infer<typeof TourSettingsSchema>

let diff = z.object({
    source: DiffSourceSchema,
    version: z.string().min(1),
    view: z.enum(["staged", "unstaged", "combined"]),
    includeIgnored: z.boolean(),
    provider: AISettingsSchema.shape.provider.optional(),
})
export let GenerateTourSchema = z.union([z.object({ regenerate: z.string().min(1), provider: AISettingsSchema.shape.provider }), diff])
export type TourDiff = z.infer<typeof diff>
export type GenerateTour = z.infer<typeof GenerateTourSchema>

/** What the agent generating a tour is thinking or saying, for the generation the renderer named as it asked for the tour. */
export interface TourProgress {
    generationId: string
    /** Its current thought or message so far, empty until it has one. */
    trace: string
}

/** A diff's tour, as main saved or generated it: the renderer checks its format. */
export type TourOpenResult =
    | { ok: true; tourId: string; tour: unknown }
    /** `output` is what the generating agent said as it ended without a tour. */
    | { ok: false; cancelled?: boolean; reason?: string; output?: string; needsProvider?: boolean }

/**
 * How an opened tour stands against its commits in the repository it's open in: checked, not checked because the
 * repository lacks some of them, or mismatched, with what doesn't match.
 */
export type TourCheckResult =
    | { ok: true; check: { state: "checked" } | { state: "unchecked"; missing: string[] } | { state: "mismatch"; problems: string[] } }
    | { ok: false; reason: string }

/** One of an opened tour's screenshots. */
export type TourImageResult = { ok: true; bytes: Uint8Array; mimeType: string } | { ok: false; reason: string }
