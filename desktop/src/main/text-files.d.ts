// Bun gives a Markdown file's text when it's imported `with { type: "text" }`.
declare module "*.md" {
    let text: string
    export default text
}
