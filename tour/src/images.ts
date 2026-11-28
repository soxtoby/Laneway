// A screenshot's kind and size, read from its header: hotspots are placed in its pixels, so a viewer scales them with it.

export function imageSize(bytes: Uint8Array): { type: "png" | "jpg"; width: number; height: number } | undefined {
    let view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
    if (bytes.length >= 24 && png.every((byte, index) => bytes[index] == byte))
        return { type: "png", width: view.getUint32(16), height: view.getUint32(20) }
    if (bytes[0] != 0xff || bytes[1] != 0xd8)
        return undefined
    // A JPEG's size is in its first start-of-frame segment; other segments are skipped by their lengths.
    let at = 2
    while (at + 9 < bytes.length) {
        if (bytes[at] != 0xff) {
            at++
            continue
        }
        let marker = bytes[at + 1]!
        if (marker >= 0xc0 && marker <= 0xcf && marker != 0xc4 && marker != 0xc8 && marker != 0xcc)
            return { type: "jpg", width: view.getUint16(at + 7), height: view.getUint16(at + 5) }
        at += 2 + view.getUint16(at + 2)
    }
    return undefined
}
