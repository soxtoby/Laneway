import { type ChangedWorktrees, defaultAutoSnoozeDays, type RepositoryActivity } from "@laneway/shared"
import { createStore } from "../state/store"

/** Browsing changes the seen badge, never the activity clock. Only manual snoozes survive disabling the timer. */
export function createRepositorySnoozing(save: (id: string, activity: RepositoryActivity) => void, now = Date.now) {
    let records = new Map<string, RepositoryActivity>()
    let store = createStore<ReadonlySet<string>>(new Set())
    let days = defaultAutoSnoozeDays

    function refresh() {
        let cutoff = now() - days * 86_400_000
        let next = new Set<string>()
        for (let [id, record] of records) {
            if (record.snoozed || (days > 0 && record.lastActiveAt <= cutoff))
                next.add(id)
        }
        let previous = store.snapshot()
        if (previous.size != next.size || [...next].some(id => !previous.has(id)))
            store.publish(next)
    }

    function set(id: string, record: RepositoryActivity) {
        records.set(id, record)
        save(id, record)
    }

    function worked(id: string) {
        let record = records.get(id)
        if (record) {
            set(id, { lastActiveAt: now(), version: record.version, heads: record.heads })
            refresh()
        }
    }

    return {
        snapshot: store.snapshot,
        subscribe: store.subscribe,
        dispose: store.clear,
        refresh,
        worked,
        setDays(value = defaultAutoSnoozeDays) {
            if (days != value) {
                days = value
                refresh()
            }
        },
        retain(repositories: Array<{ id: string; activity?: RepositoryActivity }>) {
            records = new Map(repositories.map(({ id, activity }) => [id, records.get(id) ?? activity ?? { lastActiveAt: now() }]))
            refresh()
        },
        snooze(ids: string[]) {
            for (let id of ids) {
                let record = records.get(id)
                // Take a fresh baseline, so edits already present when Snooze was pressed don't wake it.
                if (record)
                    set(id, { lastActiveAt: record.lastActiveAt, snoozed: true })
            }
            refresh()
        },
        // Ignore a read that started before a manual snooze, operation or close.
        beginCheck(id: string) {
            let previous = records.get(id)
            return {
                heads: previous?.heads,
                observe(changes: ChangedWorktrees) {
                    if (!previous || previous != records.get(id))
                        return
                    let version = changes.activityVersion ?? changes.version
                    let heads = changes.heads
                    if (previous.version == version && JSON.stringify(previous.heads) == JSON.stringify(heads))
                        return
                    let local = previous.version && (previous.version != version || changes.committed)
                    set(id, local ? { lastActiveAt: now(), version, heads } : { ...previous, version, heads })
                    refresh()
                },
            }
        },
    }
}
