import { describe, expect, test } from "bun:test"
import { latestPublishedRelease, nightlyVersion } from "../scripts/nightly-release"

describe("nightlyVersion", () => {
    test("an alpha build advances through retries and runs, then yields to the next manual alpha and stable release", () => {
        let sut = nightlyVersion
        let versions = [
            "0.1.0-alpha.2",
            sut("0.1.0-alpha.2", "9", "1")!,
            sut("0.1.0-alpha.2", "9", "2")!,
            sut("0.1.0-alpha.2", "10", "1")!,
            "0.1.0-alpha.3",
            "0.1.0",
        ]

        expect(versions[1]).toBe("0.1.0-alpha.2.nightly.9.1")
        for (let index = 1; index < versions.length; index++)
            expect(Bun.semver.order(versions[index - 1]!, versions[index]!)).toBe(-1)
    })
})

describe("latestPublishedRelease", () => {
    test("a failed draft and unrelated tag leave the last successful nightly as the change baseline", () => {
        let sut = latestPublishedRelease
        let result = sut([
            { tag_name: "v0.1.0-alpha.2", draft: false, published_at: "2026-12-01T01:00:00Z" },
            { tag_name: "v0.1.0-alpha.2.nightly.10.1", draft: true, published_at: null },
            { tag_name: "docs-v2", draft: false, published_at: "2026-12-03T01:00:00Z" },
            { tag_name: "v0.1.0-alpha.2.nightly.9.1", draft: false, published_at: "2026-12-02T01:00:00Z" },
        ])

        expect(result?.tag_name).toBe("v0.1.0-alpha.2.nightly.9.1")
    })
})
