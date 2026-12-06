import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import type { Store } from "../src/server/store"

// Where tour-web keeps its tours when running locally, so they outlast a restart: a folder on disk, each object a file
// under objects/, and its content type in the file of the same name under types/.
export function folderStore(folder: string): Store {
    let objects = join(folder, "objects")
    let path = (kind: string, name: string) => join(folder, kind, ...name.split("/"))
    let read = (file: string) => {
        try {
            return readFileSync(file)
        } catch {
            return undefined
        }
    }
    return {
        async get(name) {
            let [bytes, type] = [read(path("objects", name)), read(path("types", name))]
            return bytes && type ? { bytes: new Uint8Array(bytes), contentType: type.toString() } : undefined
        },
        async put(name, bytes, contentType) {
            for (let [kind, data] of [["types", contentType], ["objects", bytes]] as const) {
                mkdirSync(dirname(path(kind, name)), { recursive: true })
                writeFileSync(path(kind, name), data)
            }
        },
        async delete(name) {
            rmSync(path("objects", name), { force: true })
            rmSync(path("types", name), { force: true })
        },
        async list(prefix) {
            let entries
            try {
                entries = readdirSync(objects, { recursive: true, withFileTypes: true })
            } catch {
                return []
            }
            return entries
                .filter(entry => entry.isFile())
                .map(entry => relative(objects, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
                .filter(name => name.startsWith(prefix))
                .sort()
        },
    }
}
