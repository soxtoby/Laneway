import { IconButton } from "@laneway/ui/controls"
import { CloseIcon, GitHubIcon } from "@laneway/ui/icons"
import { Button } from "@laneway/ui/kit/Button"
import type { GitHub } from "./github"
import { useSnapshotValue } from "./use-snapshot"

/**
 * The offer to sign in to GitHub, a small card at the window's corner that shows when a repository on GitHub does
 * while Laneway is signed out. It shows once each run, and not at all once turned down for good.
 */
export function GitHubOffer({ github, onSignIn }: { github: GitHub; onSignIn(): void }) {
    let offering = useSnapshotValue(github, snapshot => snapshot.offering)
    if (!offering)
        return null
    return (
        <section className="github-offer" aria-label="Sign in to GitHub">
            <header className="github-offer-header">
                <GitHubIcon />
                <strong className="github-offer-title">This repository is on GitHub</strong>
                <IconButton small label="Not now" onPress={() => github.dismissOffer()}>
                    <CloseIcon />
                </IconButton>
            </header>
            <p className="github-offer-text">Sign in to see its pull requests in Laneway.</p>
            <div className="github-offer-actions">
                <Button variant="quiet" onPress={() => github.dismissOffer(true)}>Don't ask again</Button>
                <Button variant="accent" onPress={onSignIn}>Sign in</Button>
            </div>
        </section>
    )
}
