import { describe, expect, test } from "bun:test"
import { blockHeaders, blockLanguage } from "../../src/renderer/diffs/block-headers"

describe("blockHeaders", () => {
    test("on multiline signatures with separate braces, keeps only each first line at its file number", () => {
        let source = [
            "public class Orders",
            "{",
            "    public void Submit(",
            "        Order order)",
            "    {",
            "        if (order.Ready &&",
            "            order.Total > 0)",
            "        {",
            '            Log("}"); // }',
            "            Send(order);",
            "        }",
            "        Finish();",
            "    }",
            "}",
        ]
        let sut = blockHeaders(source.join("\r\n"), blockLanguage("Orders.cs")!, 40)

        expect(sut.get(49)).toEqual([{ line: 40, text: "public class Orders" }, { line: 42, text: "    public void Submit(" }, {
            line: 45,
            text: "        if (order.Ready &&",
        }])
        expect(sut.get(51)?.map(header => header.line)).toEqual([40, 42])
    })

    test("on adjacent branches, replaces the condition and ignores braces in regexes, strings and comments", () => {
        let sut = blockHeaders(
            [
                "const render = (value: string) => {",
                "    if (/}/.test(value)) {",
                "        /* { */ return `{`",
                "    } else {",
                "        return value",
                "    }",
                "}",
                "render('')",
            ].join("\n"),
            blockLanguage("view.tsx")!,
        )

        expect(sut.get(3)?.map(header => header.line)).toEqual([1, 2])
        expect(sut.get(5)?.map(header => header.line)).toEqual([1, 4])
        expect(sut.get(8)).toBeUndefined()
    })

    test("on Python code, keeps multiline declarations across continuations and drops them on dedent", () => {
        let sut = blockHeaders(
            [
                "class Orders:",
                "    def submit(",
                "        self, order",
                "    ):",
                "        if order.ready:",
                "            send(order)",
                "        return order",
                "finish()",
            ].join("\n"),
            "python",
        )

        expect(sut.get(6)?.map(header => header.line)).toEqual([1, 2, 5])
        expect(sut.get(7)?.map(header => header.line)).toEqual([1, 2])
        expect(sut.get(8)).toBeUndefined()
    })

    test("when the page ends inside a function, keeps its header through the last loaded line", () => {
        let sut = blockHeaders("function load() {\n    read()\n", "javascript")

        expect(sut.get(2)).toEqual([{ line: 1, text: "function load() {" }])
    })
})
