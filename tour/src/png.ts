import { deflateSync, inflateSync } from "node:zlib"

// A walkthrough marks its screenshots and keeps their hotspots' areas in them, and the tool runs on Node alone, so it reads
// and writes PNGs itself.

export interface Picture {
    width: number
    height: number
    /** Red, green, blue and alpha for each pixel, row by row. */
    pixels: Uint8Array
    /** The chunks that say how its colors and size are read, which a rewritten picture keeps. */
    kept: Chunk[]
}

interface Chunk {
    type: string
    data: Uint8Array
}

let signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
let keptTypes = ["sRGB", "gAMA", "cHRM", "iCCP", "pHYs"]
/** The samples each pixel has, by PNG color type: gray, color, palette index, gray with alpha, color with alpha. */
let samplesPerPixel: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

/** Throws what's wrong with a picture it can't read. */
export function decodePng(bytes: Uint8Array): Picture {
    let all = chunks(bytes)
    let header = all.find(chunk => chunk.type == "IHDR")?.data
    if (!header || header.length < 13)
        throw new Error("it isn't a PNG")
    let view = new DataView(header.buffer, header.byteOffset, header.byteLength)
    let [width, height] = [view.getUint32(0), view.getUint32(4)]
    let [depth, colorType, , , interlace] = header.subarray(8)
    let samples = samplesPerPixel[colorType!]
    if (depth != 8 || samples == undefined || interlace != 0)
        throw new Error("save it as an 8-bit PNG that isn't interlaced")

    let data = Buffer.concat(all.filter(chunk => chunk.type == "IDAT").map(chunk => chunk.data))
    let scanlines = unfiltered(inflateSync(data), width, height, samples)
    let palette = all.find(chunk => chunk.type == "PLTE")?.data
    let transparency = all.find(chunk => chunk.type == "tRNS")?.data
    let pixels = new Uint8Array(width * height * 4)
    for (let pixel = 0; pixel < width * height; pixel++)
        pixels.set(rgba(colorType!, scanlines, pixel * samples, palette, transparency), pixel * 4)

    return { width, height, pixels, kept: all.filter(chunk => keptTypes.includes(chunk.type)) }
}

/** `texts` are written as international text chunks before the image data, so a reader finds them without it. */
export function encodePng(picture: Picture, texts: Record<string, string> = {}): Uint8Array {
    let header = new Uint8Array(13)
    let view = new DataView(header.buffer)
    view.setUint32(0, picture.width)
    view.setUint32(4, picture.height)
    header.set([8, 6, 0, 0, 0], 8)

    return Uint8Array.from(Buffer.concat([
        Uint8Array.from(signature),
        chunk("IHDR", header),
        ...picture.kept.map(kept => chunk(kept.type, kept.data)),
        // A keyword is followed by flags saying its text is uncompressed, and an empty language and translation.
        ...Object.entries(texts).map(([keyword, text]) => chunk("iTXt", Buffer.from(`${keyword}\0\0\0\0\0${text}`, "utf8"))),
        chunk("IDAT", deflateSync(filtered(picture), { level: 9 })),
        chunk("IEND", new Uint8Array()),
    ]))
}

/** The international text a PNG holds under a keyword, if it's a PNG that holds one. */
export function pngText(bytes: Uint8Array, keyword: string) {
    let prefix = Buffer.from(`${keyword}\0`, "latin1")
    let data = chunks(bytes).find(chunk => chunk.type == "iTXt" && prefix.every((byte, index) => chunk.data[index] == byte))?.data
    if (!data)
        return undefined

    let compressed = data[prefix.length] == 1
    let translation = data.indexOf(0, prefix.length + 2) + 1
    let text = data.subarray(data.indexOf(0, translation) + 1)
    return Buffer.from(compressed ? inflateSync(text) : text).toString("utf8")
}

function chunks(bytes: Uint8Array) {
    let found: Chunk[] = []
    if (signature.every((byte, index) => bytes[index] == byte)) {
        let view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        let at = signature.length
        while (at + 12 <= bytes.length) {
            let length = view.getUint32(at)
            found.push({ type: String.fromCharCode(...bytes.subarray(at + 4, at + 8)), data: bytes.subarray(at + 8, at + 8 + length) })
            at += 12 + length
        }
    }
    return found
}

function unfiltered(data: Uint8Array, width: number, height: number, samples: number) {
    let stride = width * samples
    if (data.length < (stride + 1) * height)
        throw new Error("its image data is cut short")

    let scanlines = new Uint8Array(stride * height)
    for (let y = 0; y < height; y++) {
        let filter = data[y * (stride + 1)]!
        for (let x = 0; x < stride; x++) {
            let left = x >= samples ? scanlines[y * stride + x - samples]! : 0
            let up = y > 0 ? scanlines[(y - 1) * stride + x]! : 0
            let upLeft = x >= samples && y > 0 ? scanlines[(y - 1) * stride + x - samples]! : 0
            scanlines[y * stride + x] = data[y * (stride + 1) + 1 + x]! + predicted(filter, left, up, upLeft)
        }
    }
    return scanlines
}

function predicted(filter: number, left: number, up: number, upLeft: number) {
    switch (filter) {
        case 1:
            return left
        case 2:
            return up
        case 3:
            return (left + up) >> 1
        case 4:
            return paeth(left, up, upLeft)
        default:
            return 0
    }
}

function paeth(left: number, up: number, upLeft: number) {
    let estimate = left + up - upLeft
    let [toLeft, toUp, toUpLeft] = [Math.abs(estimate - left), Math.abs(estimate - up), Math.abs(estimate - upLeft)]
    return toLeft <= toUp && toLeft <= toUpLeft ? left : toUp <= toUpLeft ? up : upLeft
}

function rgba(colorType: number, samples: Uint8Array, at: number, palette?: Uint8Array, transparency?: Uint8Array) {
    let first = samples[at]!
    switch (colorType) {
        case 0:
            return [first, first, first, 255]
        case 2:
            return [first, samples[at + 1]!, samples[at + 2]!, 255]
        case 3:
            return [palette?.[first * 3] ?? 0, palette?.[first * 3 + 1] ?? 0, palette?.[first * 3 + 2] ?? 0, transparency?.[first] ?? 255]
        case 4:
            return [first, first, first, samples[at + 1]!]
        default:
            return [first, samples[at + 1]!, samples[at + 2]!, samples[at + 3]!]
    }
}

/** Each row as its difference from the row above, which leaves a screenshot's flat areas as runs of zeros. */
function filtered({ width, height, pixels }: Picture) {
    let stride = width * 4
    let rows = new Uint8Array((stride + 1) * height)
    for (let y = 0; y < height; y++) {
        rows[y * (stride + 1)] = 2
        for (let x = 0; x < stride; x++)
            rows[y * (stride + 1) + 1 + x] = pixels[y * stride + x]! - (y > 0 ? pixels[(y - 1) * stride + x]! : 0)
    }
    return rows
}

function chunk(type: string, data: Uint8Array) {
    let bytes = new Uint8Array(12 + data.length)
    let view = new DataView(bytes.buffer)
    view.setUint32(0, data.length)
    bytes.set([...type].map(character => character.charCodeAt(0)), 4)
    bytes.set(data, 8)
    view.setUint32(8 + data.length, checksum(bytes.subarray(4, 8 + data.length)))
    return bytes
}

// zlib.crc32 arrived in Node 20.15, and the tool runs on Node 20.0, so a chunk's checksum is worked out here.
function checksum(bytes: Uint8Array) {
    let value = 0xffffffff
    for (let byte of bytes)
        value = checksumTable[(value ^ byte) & 0xff]! ^ (value >>> 8)
    return (value ^ 0xffffffff) >>> 0
}

let checksumTable = Array.from({ length: 256 }, (_, index) => {
    let value = index
    for (let bit = 0; bit < 8; bit++)
        value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    return value >>> 0
})
