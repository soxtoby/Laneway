import { expect, test } from "bun:test"
import { isTestPath, testLanguage } from "../../src/renderer/diffs/test-files"
import { findTests } from "../../src/renderer/diffs/test-outline"

test("testLanguage names test files by their names and folders, and nothing else", () => {
    let result = [
        "src/cart.test.ts",
        "src/cart.spec.jsx",
        "src/__tests__/cart.js",
        "tests/test_cart.py",
        "cart_test.py",
        "cart_test.go",
        "tests/cart.rs",
        "src/test/java/CartTest.java",
        "CartTests.kt",
        "Shop.Tests/Checkout.cs",
        "spec/cart_spec.rb",
    ].map(path => testLanguage(path))

    expect(result).toEqual(["javascript", "javascript", "javascript", "python", "python", "go", "rust", "java", "kotlin", "csharp", "ruby"])
    expect(["src/cart.ts", "src/testing.ts", "src/latest.cs", "cart.go", "src/lib.rs", "README.md"].some(isTestPath)).toBe(false)
})

test("findTests in JavaScript names each test under its suites, from the comments above it to its closing line", () => {
    let source = [
        `import { describe, expect, test } from "bun:test"`,
        ``,
        `describe("cart", () => {`,
        `    // Totals ignore removed items.`,
        `    test("totals { items }", () => {`,
        '        expect(total(`${1}`)).toBe("}")',
        `    })`,
        ``,
        `    describe.each([[1], [2]])("with %i items", count => {`,
        `        it.skip('empties', () => expect(/[)]/.test("x")).toBe(false))`,
        `    })`,
        ``,
        `    test.todo("discounts")`,
        `})`,
    ].join("\n")

    let result = findTests(source, "javascript")

    expect(result).toEqual([{ names: ["cart", "totals { items }"], start: 4, end: 7 }, { names: ["cart", "with %i items", "empties"], start: 10, end: 10 }, {
        names: ["cart", "discounts"],
        start: 13,
        end: 13,
    }])
})

test("findTests in JavaScript ignores tests inside tests and calls that aren't tests", () => {
    let source = [
        `let it = items[0]`,
        `test.beforeEach(() => reset())`,
        `pattern.test("x")`,
        `test("outer", async () => {`,
        `    await test.step("inner", () => {})`,
        `    render(<p>{label} /</p>)`,
        `})`,
    ].join("\n")

    expect(findTests(source, "javascript")).toEqual([{ names: ["outer"], start: 4, end: 7 }])
})

test("findTests finds no tests where unpaired brackets hide where they end", () => {
    expect(findTests(`test("a", () => {\n`, "javascript")).toBeUndefined()
})

test("findTests in Python takes test functions and their classes, decorators, and indented lines", () => {
    let source = [
        `import pytest`,
        ``,
        `class TestCart:`,
        `    @pytest.mark.parametrize(`,
        `        "count", [1, 2]`,
        `    )`,
        `    def test_total(self, count):`,
        `        text = """`,
        `not indented`,
        `"""`,
        `        assert total(count)`,
        ``,
        `    # Not part of the test above.`,
        `    def helper(self):`,
        `        pass`,
        ``,
        `async def test_checkout(`,
        `    client,`,
        `):`,
        `    assert await client.checkout()`,
    ].join("\n")

    expect(findTests(source, "python")).toEqual([{ names: ["TestCart", "test_total"], start: 4, end: 11 }, { names: ["test_checkout"], start: 17, end: 20 }])
})

test("findTests in Go takes Test, Benchmark, and Example functions but not TestMain", () => {
    let source = [
        `func TestMain(m *testing.M) {}`,
        ``,
        `// Totals add up.`,
        `func TestTotal(t *testing.T) {`,
        "\tif got := total(`}`); got != 1 {",
        `\t\tt.Fatal("}")`,
        `\t}`,
        `}`,
        ``,
        `func BenchmarkTotal(b *testing.B) { for range b.N { total("") } }`,
    ].join("\n")

    expect(findTests(source, "go")).toEqual([{ names: ["TestTotal"], start: 3, end: 8 }, { names: ["BenchmarkTotal"], start: 10, end: 10 }])
})

test("findTests in Rust takes attributed test functions in their modules", () => {
    let source = [
        `fn helper<'a>(text: &'a str) -> &'a str { text }`,
        ``,
        `mod cart {`,
        `    #[test]`,
        `    fn totals() {`,
        `        assert_eq!(helper("}"), '}'.to_string());`,
        `    }`,
        ``,
        `    #[tokio::test]`,
        `    async fn checks_out() -> Result<(), Error> {`,
        `        Ok(())`,
        `    }`,
        `}`,
    ].join("\n")

    expect(findTests(source, "rust")).toEqual([{ names: ["cart", "totals"], start: 4, end: 7 }, { names: ["cart", "checks_out"], start: 9, end: 12 }])
})

test("findTests in Java and Kotlin takes annotated methods, named by their display names where they have them", () => {
    let java = [
        `class CartTest {`,
        `    @Test`,
        `    @DisplayName("totals items")`,
        `    void totals() throws Exception {`,
        `        assertEquals("}", total());`,
        `    }`,
        ``,
        `    void helper() {}`,
        `}`,
    ].join("\n")
    let kotlin = [
        `class CartTest {`,
        `    @Test`,
        "    fun `totals items`() = runTest {",
        `        assertEquals(1, total())`,
        `    }`,
        ``,
        `    @Test fun checksOut() =`,
        `        assertTrue(checkout())`,
        `}`,
    ].join("\n")

    expect(findTests(java, "java")).toEqual([{ names: ["CartTest", "totals items"], start: 2, end: 6 }])
    expect(findTests(kotlin, "kotlin")).toEqual([{ names: ["CartTest", "totals items"], start: 2, end: 5 }, {
        names: ["CartTest", "checksOut"],
        start: 7,
        end: 8,
    }])
})

test("findTests in C# takes methods with test attributes, with their braces on lines of their own", () => {
    let source = [
        `namespace Shop.Tests;`,
        ``,
        `public class CartTests`,
        `{`,
        `    [Theory, Trait("Category", "Fact")]`,
        `    [InlineData(1)]`,
        `    public async Task Totals_items(int count)`,
        `    {`,
        `        Assert.Equal(@"}""", await Total(count));`,
        `    }`,
        ``,
        `    [Fact] public void Checks_out() => Assert.True(Checkout());`,
        ``,
        `    private int Total(int count) => count;`,
        `}`,
    ].join("\n")

    expect(findTests(source, "csharp")).toEqual([{ names: ["CartTests", "Totals_items"], start: 5, end: 10 }, {
        names: ["CartTests", "Checks_out"],
        start: 12,
        end: 12,
    }])
})

test("findTests in Ruby takes examples under their groups, and Minitest's tests, to their ends", () => {
    let spec = [
        `RSpec.describe Cart do`,
        `  context "when empty" do`,
        `    it "totals nothing" do`,
        `      expect(cart.total).to eq(<<~TEXT)`,
        `none`,
        `      TEXT`,
        `    end`,
        ``,
        `    it { is_expected.to be_empty }`,
        `  end`,
        `end`,
    ].join("\n")
    let minitest = [`class CartTest < Minitest::Test`, `  def test_total`, `    assert_equal 0, Cart.new.total`, `  end`, `end`].join("\n")

    expect(findTests(spec, "ruby")).toEqual([{ names: ["Cart", "when empty", "totals nothing"], start: 3, end: 7 }, {
        names: ["Cart", "when empty", "{ is_expected.to be_empty }"],
        start: 9,
        end: 9,
    }])
    expect(findTests(minitest, "ruby")).toEqual([{ names: ["CartTest", "test_total"], start: 2, end: 4 }])
})
