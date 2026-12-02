import { sectionNotes } from "./changelog"

export interface PublishedRelease {
    tag_name: string
    draft: boolean
    published_at: string | null
}

/** Keep nightlies between the checked-in alpha and the next manually prepared alpha. */
export function nightlyVersion(version: string, runNumber: string, runAttempt: string) {
    if (!/^\d+\.\d+\.\d+-alpha\.\d+$/.test(version))
        return undefined
    if (![runNumber, runAttempt].every(value => /^[1-9]\d*$/.test(value)))
        throw new Error("A nightly needs a positive GitHub run number and attempt.")
    return `${version}.nightly.${runNumber}.${runAttempt}`
}

/** Drafts are unfinished uploads, so they must not prevent the next attempt. */
export function latestPublishedRelease(releases: PublishedRelease[]) {
    return releases
        .filter(release => !release.draft && release.published_at && /^v\d+\.\d+\.\d+(-alpha\.\d+(\.nightly\.\d+\.\d+)?)?$/.test(release.tag_name))
        .sort((left, right) => right.published_at!.localeCompare(left.published_at!))[0]
}

export function nightlyReleaseNotes(changelog: string, version: string, commit: string) {
    let notes = sectionNotes(changelog, "Unreleased")
    return [
        `Nightly build **${version}** from [${commit.slice(0, 12)}](https://github.com/soxtoby/Laneway/commit/${commit}).`,
        "An automated alpha build. The notes below are cumulative changes since the last manually prepared release.",
        notes || "No changelog entries yet.",
    ].join("\n\n")
}
