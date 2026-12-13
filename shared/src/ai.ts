import { z } from "zod"

export let providerNames = { codex: "Codex", claude: "Claude Code" }

export let AISettingsSchema = z.object({
    provider: z.enum(["codex", "claude"]),
    model: z.string().min(1).optional(),
    effort: z.string().min(1).optional(),
    prompt: z.string().trim().min(1).optional(),
})
export type AISettings = z.infer<typeof AISettingsSchema>

export interface AIChoice {
    value: string
    name: string
}

export interface AIOptions {
    models: AIChoice[]
    efforts: AIChoice[]
}
