// Whole names score highest, then prefixes, then a word's prefix, then anywhere.
export function textScore(value: string, query: string) {
    let text = value.toLocaleLowerCase()
    if (text == query)
        return 4
    if (text.startsWith(query))
        return 3
    if (text.split(/[/_.-]+/).some(part => part.startsWith(query)))
        return 2
    return text.includes(query) ? 1 : 0
}
