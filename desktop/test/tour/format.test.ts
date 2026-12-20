import { describe, expect, test } from "bun:test"
import { parseSource, parseTour } from "../../src/tour/format"
import { imageSize } from "../../src/tour/images"
import { webRepository } from "../../src/tour/remote"
import { png, recipeSource } from "./fixtures"

describe("parseSource", () => {
    test("on a misspelt key, reports where it is rather than dropping it", () => {
        let source = { ...recipeSource(), stops: [{ ...recipeSource().stops[0]!, kye: ["menu"] }] }

        let result = parseSource(source)

        expect(result).toEqual({ ok: false, problems: [`stops[0]: Unrecognized key: "kye"`] })
    })

    test("on a version it doesn't know, refuses it whole", () => {
        expect(parseSource({ ...recipeSource(), version: 3, stack: "anything" })).toEqual({
            ok: false,
            problems: ["This tour is version 3; this reads version 2."],
        })
    })

    test("on a link that isn't https, reports it", () => {
        let source = recipeSource()
        source.stack[0] = { ...source.stack[0]!, url: "javascript:alert(1)" }

        let result = parseSource(source)

        expect(result.ok).toBe(false)
        expect(!result.ok && result.problems[0]).toStartWith("stack[0].url:")
    })

    test("on a head that could be read as an option, reports it", () => {
        let source = recipeSource()
        source.stack[0] = { ...source.stack[0]!, head: "--output=x" }

        expect(parseSource(source).ok).toBe(false)
    })
})

describe("parseTour", () => {
    test("on a version it doesn't know, refuses it", () => {
        expect(parseTour({ format: "laneway-tour", version: 3 })).toEqual({
            ok: false,
            problems: ["This tour is version 3. This reader supports versions 1 and 2."],
        })
    })

    test("on an unbuilt tour, tells the author how to build it", () => {
        expect(parseTour(recipeSource())).toMatchObject({ ok: false, problems: [expect.stringContaining("tour-tool build tour.json")] })
        expect(parseTour({ ...recipeSource(), resolved: {} })).toMatchObject({ ok: false, problems: [expect.stringContaining("tour-tool build tour.json")] })
    })

    test("on a missing version, gives the same error when building and opening", () => {
        let input = { format: "laneway-tour" }
        for (let result of [parseSource(input), parseTour(input)])
            expect(result).toEqual({ ok: false, problems: ["This tour has no version."] })
    })

    test("on invalid generated data, keeps the field name for the builder", () => {
        let result = parseTour({ ...recipeSource(), resolved: {} }, "build")

        expect(!result.ok && result.problems.some(problem => problem.startsWith("resolved.files:"))).toBe(true)
    })

    test("on unrelated version 2 JSON, reports the wrong format", () => {
        expect(parseTour({ version: 2 })).toMatchObject({ ok: false, problems: [expect.stringContaining("isn't a Laneway tour")] })
    })
})

describe("webRepository", () => {
    test("on each form of a GitHub remote, gives the repository's page", () => {
        let remotes = [
            "https://github.com/example/recipe-box.git",
            "https://someone:secret@github.com/example/recipe-box",
            "ssh://git@github.com:22/example/recipe-box.git",
            "git@github.com:example/recipe-box.git",
        ]

        expect(remotes.map(webRepository)).toEqual(remotes.map(() => "https://github.com/example/recipe-box"))
    })

    test("on another host or plain http, gives nothing", () => {
        expect(["https://gitlab.com/example/recipe-box.git", "http://github.com/example/recipe-box", "C:/repositories/recipe-box"].map(webRepository)).toEqual([
            undefined,
            undefined,
            undefined,
        ])
    })
})

describe("imageSize", () => {
    test("on a PNG, reads its size from its header", () => {
        expect(imageSize(png(800, 465))).toEqual({ type: "png", width: 800, height: 465 })
    })

    test("on a JPEG, reads its size from its frame, past other segments", () => {
        let jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0x01, 0xd1, 0x03, 0x20, 3, 0, 0, 0])

        expect(imageSize(jpeg)).toEqual({ type: "jpg", width: 800, height: 465 })
    })

    test("on anything else, gives nothing", () => {
        expect(imageSize(new TextEncoder().encode("GIF89a"))).toBeUndefined()
    })
})
