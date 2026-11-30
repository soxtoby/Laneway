// How long a published tour is kept (ADR 0034): until three days after the last of its pull requests closes; for
// one published after they'd all closed, or of branches without pull requests alone, 30 days; and for any tour, until
// no one has opened it for 30 days, which also ends one whose closing GitHub's notice never told the instance of.
// Branches without pull requests in a stack with some don't count: only pull requests close.

let day = 24 * 60 * 60 * 1000

export interface Kept {
    publishedAt: string
    prs: number[]
    /** Whether every pull request had closed, or wasn't found, when the tour was published; so for a tour with none. */
    closedWhenPublished: boolean
}

/** When a tour stops being kept, as things stand. */
export function keptUntil(kept: Kept, lastOpened: string | undefined, closed: Map<number, string>) {
    let published = Date.parse(kept.publishedAt)
    let until = Math.max(published, lastOpened ? Date.parse(lastOpened) : 0) + 30 * day
    if (kept.closedWhenPublished)
        until = Math.min(until, published + 30 * day)
    else if (kept.prs.length && kept.prs.every(pr => closed.has(pr)))
        until = Math.min(until, Math.max(...kept.prs.map(pr => Date.parse(closed.get(pr)!))) + 3 * day)
    return until
}

export function expired(kept: Kept, lastOpened: string | undefined, closed: Map<number, string>, now: number) {
    return now > keptUntil(kept, lastOpened, closed)
}
