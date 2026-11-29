import { ManagedIdentityCredential } from "@azure/identity"
import { BlobServiceClient, type ContainerClient } from "@azure/storage-blob"
import type { Store } from "./store"

// Tours in a private Blob Storage container, reached with the app's managed identity. A connection string is for
// running against a local storage emulator only: the deployed account takes no shared keys.

export function blobStore(options: { serviceUrl?: string; connectionString?: string; container: string }): Store {
    let service = options.connectionString
        ? BlobServiceClient.fromConnectionString(options.connectionString)
        : new BlobServiceClient(options.serviceUrl!, new ManagedIdentityCredential())
    let container: ContainerClient = service.getContainerClient(options.container)
    return {
        async get(name) {
            try {
                let response = await container.getBlobClient(name).download()
                let chunks: Buffer[] = []
                for await (let chunk of response.readableStreamBody ?? [])
                    chunks.push(Buffer.from(chunk as Uint8Array))
                return { bytes: new Uint8Array(Buffer.concat(chunks)), contentType: response.contentType ?? "application/octet-stream" }
            } catch (error) {
                if ((error as { statusCode?: number }).statusCode == 404)
                    return undefined
                throw error
            }
        },
        async put(name, bytes, contentType) {
            await container.getBlockBlobClient(name).uploadData(bytes, { blobHTTPHeaders: { blobContentType: contentType } })
        },
        async delete(name) {
            await container.getBlobClient(name).deleteIfExists()
        },
        async list(prefix) {
            let names: string[] = []
            for await (let blob of container.listBlobsFlat({ prefix }))
                names.push(blob.name)
            return names
        },
    }
}
