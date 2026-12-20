// Whether a tour shows a file as text, decided only from what its commits hold: Git's own test for binary content,
// and the `.gitattributes` files beside it that turn diffs off. A reader with the same commits decides the same, so a
// file a tour calls binary, and shows no diff for, can be checked.

/** Whether Git would call these bytes binary: a NUL in the first 8000 bytes. */
export function looksBinary(bytes: Uint8Array) {
    return bytes.subarray(0, 8000).includes(0)
}

/** The folders whose `.gitattributes` apply to a path, from the root down: "" for the root, then "src", "src/app". */
export function attributeFolders(path: string) {
    let parts = path.split("/").slice(0, -1)
    return ["", ...parts.map((_, index) => parts.slice(0, index + 1).join("/"))]
}

export function attributesPath(folder: string) {
    return folder ? `${folder}/.gitattributes` : ".gitattributes"
}

/**
 * Whether `.gitattributes` files, by the folder they're in, unset the `diff` attribute for a path, as `-diff` and
 * `binary` do. Later lines win over earlier ones, and deeper files over shallower ones, as in Git.
 */
export function diffUnset(path: string, files: Map<string, string>) {
    let unset = false
    for (let folder of attributeFolders(path)) {
        let text = files.get(folder)
        if (text == undefined)
            continue
        let relative = folder ? path.slice(folder.length + 1) : path
        for (let line of text.split("\n")) {
            let [pattern, ...attributes] = line.trim().split(/\s+/)
            if (!pattern || pattern.startsWith("#") || pattern.startsWith("[attr]") || !matches(pattern, relative))
                continue
            for (let attribute of attributes) {
                if (attribute == "binary" || attribute == "-diff")
                    unset = true
                else if (attribute == "diff" || attribute == "!diff" || attribute.startsWith("diff="))
                    unset = false
            }
        }
    }
    return unset
}

// A pattern without a slash matches a name in any folder below its file; one with a slash matches from its file's
// folder. A pattern for a folder matches nothing in `.gitattributes`.
function matches(pattern: string, path: string) {
    if (pattern.endsWith("/"))
        return false
    let anchored = pattern.includes("/")
    let glob = pattern.startsWith("/") ? pattern.slice(1) : pattern
    return globPattern(glob).test(anchored ? path : path.slice(path.lastIndexOf("/") + 1))
}

function globPattern(glob: string) {
    let source = ""
    for (let index = 0; index < glob.length; index++) {
        let char = glob[index]!
        if (glob.startsWith("**/", index) && (index == 0 || glob[index - 1] == "/")) {
            source += "(?:.*/)?"
            index += 2
        } else if (glob.startsWith("**", index) && index == glob.length - 2 && glob[index - 1] == "/") {
            source += ".*"
            index++
        } else if (char == "*")
            source += "[^/]*"
        else if (char == "?")
            source += "[^/]"
        else if (char == "[") {
            let end = glob.indexOf("]", index + 2)
            if (end < 0) {
                source += "\\["
                continue
            }
            let set = glob.slice(index + 1, end)
            source += `[${set.startsWith("!") ? `^${set.slice(1)}` : set.replace(/\\/g, "\\\\")}]`
            index = end
        } else if (char == "\\" && index + 1 < glob.length) {
            source += escape(glob[index + 1]!)
            index++
        } else {
            source += escape(char)
        }
    }
    return new RegExp(`^${source}$`)
}

function escape(char: string) {
    return char.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")
}
