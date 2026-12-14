import { IconButton } from "@laneway/ui/controls"
import { ChevronDownIcon } from "@laneway/ui/icons"
import { Button } from "@laneway/ui/kit/Button"
import { ProgressCircle } from "@laneway/ui/kit/ProgressCircle"
import { useState } from "react"
import type { TourGeneration, Tours } from "./tours"
import { useSnapshot } from "./use-snapshot"

/**
 * The tours being generated, each a small card at the window's corner: that it's under way, what the agent is
 * thinking or saying while that isn't hidden, and a way to cancel it.
 */
export function TourGenerations({ tours }: { tours: Tours }) {
    let generations = useSnapshot(tours.generations)
    if (generations.length == 0)
        return null
    return (
        <div className="tour-generations">
            {generations.map(generation => (
                <TourGenerationCard
                    key={generation.id}
                    generation={generation}
                    onCancel={() => tours.cancelGeneration(generation.id)}
                />
            ))}
        </div>
    )
}

function TourGenerationCard({ generation, onCancel }: { generation: TourGeneration; onCancel(): void }) {
    let [thinkingShown, setThinkingShown] = useState(true)
    let { trace, cancelling } = generation
    let title = cancelling ? "Cancelling tour…" : "Generating tour…"
    return (
        <section className="tour-generation" aria-label="Tour generation">
            <header className="tour-generation-header">
                <ProgressCircle aria-label={title} isIndeterminate />
                <span className="tour-generation-title">{title}</span>
                <Button variant="quiet" isDisabled={cancelling} onPress={onCancel}>Cancel</Button>
                <IconButton
                    small
                    className="tour-generation-toggle"
                    label={thinkingShown ? "Hide thinking" : "Show thinking"}
                    aria-expanded={thinkingShown}
                    onPress={() => setThinkingShown(!thinkingShown)}
                >
                    <ChevronDownIcon />
                </IconButton>
            </header>
            {thinkingShown && (
                // Only the end of a long one shows, as it's the agent's latest.
                <div className="tour-generation-trace">
                    <p>{trace || "Starting the agent…"}</p>
                </div>
            )}
        </section>
    )
}
