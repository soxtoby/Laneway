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

export function expired(kept: Kept, lastOpened: string | undefined, closed: Map<number, string>, now: number) {
    let published = Date.parse(kept.publishedAt)
    if (kept.closedWhenPublished && now - published > 30 * day)
        return true
    if (!kept.closedWhenPublished && kept.prs.length && kept.prs.every(pr => closed.has(pr))) {
        let last = Math.max(...kept.prs.map(pr => Date.parse(closed.get(pr)!)))
        if (now - last > 3 * day)
            return true
    }
    let seen = Math.max(published, lastOpened ? Date.parse(lastOpened) : 0)
    return now - seen > 30 * day
}
