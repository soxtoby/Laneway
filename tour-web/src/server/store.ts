// Where an instance keeps its tours: Blob Storage in Azure, or memory for tests and local runs. Each is a flat set of
// named objects, written whole.

export interface StoredObject {
    bytes: Uint8Array<ArrayBuffer>
    contentType: string
}

export interface Store {
    get(name: string): Promise<StoredObject | undefined>
    put(name: string, bytes: Uint8Array, contentType: string): Promise<void>
    delete(name: string): Promise<void>
    /** The names that start with a prefix. */
    list(prefix: string): Promise<string[]>
}

export function memoryStore(): Store & { names(): string[] } {
    let objects = new Map<string, StoredObject>()
    return {
        get: async name => objects.get(name),
        async put(name, bytes, contentType) {
            objects.set(name, { bytes: new Uint8Array(bytes), contentType })
        },
        async delete(name) {
            objects.delete(name)
        },
        list: async prefix => [...objects.keys()].filter(name => name.startsWith(prefix)).sort(),
        names: () => [...objects.keys()].sort(),
    }
}

export async function getJson<T>(store: Store, name: string): Promise<T | undefined> {
    let object = await store.get(name)
    return object && JSON.parse(new TextDecoder().decode(object.bytes)) as T
}

export function putJson(store: Store, name: string, value: unknown) {
    return store.put(name, new TextEncoder().encode(JSON.stringify(value)), "application/json")
}

export async function getText(store: Store, name: string) {
    let object = await store.get(name)
    return object && new TextDecoder().decode(object.bytes)
}

export function putText(store: Store, name: string, text: string) {
    return store.put(name, new TextEncoder().encode(text), "text/plain")
}
