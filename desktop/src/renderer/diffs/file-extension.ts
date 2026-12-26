/** A path's extension in lower case, without its dot; empty when it has none. */
export function extension(path: string) {
    let dot = path.lastIndexOf(".")
    return dot < 0 ? "" : path.slice(dot + 1).toLowerCase()
}
