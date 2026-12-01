import { base64url, fromBase64url } from "./sessions"

// Tours are encrypted at rest (ADR 0040). Each has a random key of its own, which encrypts its tour.json and
// screenshots, and which is kept only sealed: encrypted under a key derived from a commit's tree on GitHub, which only
// the repository's readers can read, and from the instance's own tours key. So the instance opens a tour only while it
// serves one of them, who reads the commit with their own token; storage holds nothing that opens it, and a copy of
// storage opens nothing without the app's settings too, even where a commit's tree is public.

let encoder = new TextEncoder()

/** A tour's key, sealed under a commit's tree. */
export interface Seal {
    commit: string
    /** Random, so tours sealed under the same commit get different sealing keys. */
    salt: string
    /** The tour's key, encrypted. */
    key: string
}

export interface TourSealer {
    seal(tourKey: Uint8Array<ArrayBuffer>, tourId: string, commit: string, tree: string): Promise<Seal>
    /** The tour's key, or nothing when the tree isn't the commit's it was sealed under, or the tours key has changed. */
    unseal(seal: Seal, tourId: string, tree: string): Promise<Uint8Array<ArrayBuffer> | undefined>
}

/** Seals tours' keys under commits' trees and the instance's tours key, 32 bytes given as base64. */
export function createTourSealer(toursKeyBase64: string): TourSealer {
    let toursKey = Uint8Array.from(atob(toursKeyBase64), char => char.charCodeAt(0))
    if (toursKey.length != 32)
        throw new Error("The tours key must be 32 bytes, given as base64.")
    let sealingKey = (tree: string, salt: Uint8Array<ArrayBuffer>, tourId: string, commit: string) => {
        // The tours key is a fixed length, so it and the tree can't run into each other.
        let material = new Uint8Array([...toursKey, ...encoder.encode(tree)])
        return crypto.subtle.importKey("raw", material, "HKDF", false, ["deriveKey"]).then(imported =>
            crypto.subtle.deriveKey(
                { name: "HKDF", hash: "SHA-256", salt, info: encoder.encode(`laneway-tour ${tourId} ${commit}`) },
                imported,
                { name: "AES-GCM", length: 256 },
                false,
                ["encrypt", "decrypt"],
            )
        )
    }
    return {
        async seal(tourKey, tourId, commit, tree) {
            let salt = crypto.getRandomValues(new Uint8Array(16))
            let sealing = await sealingKey(tree, salt, tourId, commit)
            return { commit, salt: base64url(salt), key: base64url(await encryptWith(sealing, encoder.encode(tourId), tourKey)) }
        },
        async unseal(seal, tourId, tree) {
            let sealing = await sealingKey(tree, fromBase64url(seal.salt), tourId, seal.commit)
            return decryptWith(sealing, encoder.encode(tourId), fromBase64url(seal.key))
        },
    }
}

export function newTourKey() {
    return crypto.getRandomValues(new Uint8Array(32))
}

/** One of a tour's stored objects, encrypted under its key and bound to its name, so none can stand in for another. */
export async function encryptObject(tourKey: Uint8Array<ArrayBuffer>, name: string, plain: Uint8Array<ArrayBuffer>) {
    return encryptWith(await objectKey(tourKey), encoder.encode(name), plain)
}

export async function decryptObject(tourKey: Uint8Array<ArrayBuffer>, name: string, sealed: Uint8Array<ArrayBuffer>) {
    let plain = await decryptWith(await objectKey(tourKey), encoder.encode(name), sealed)
    if (!plain)
        throw new Error(`${name} doesn't open with its tour's key`)
    return plain
}

function objectKey(tourKey: Uint8Array<ArrayBuffer>) {
    return crypto.subtle.importKey("raw", tourKey, "AES-GCM", false, ["encrypt", "decrypt"])
}

async function encryptWith(key: CryptoKey, bound: Uint8Array<ArrayBuffer>, plain: Uint8Array<ArrayBuffer>) {
    let iv = crypto.getRandomValues(new Uint8Array(12))
    let cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: bound }, key, plain))
    let joined = new Uint8Array(iv.length + cipher.length)
    joined.set(iv)
    joined.set(cipher, iv.length)
    return joined
}

async function decryptWith(key: CryptoKey, bound: Uint8Array<ArrayBuffer>, sealed: Uint8Array<ArrayBuffer>) {
    try {
        return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: sealed.subarray(0, 12), additionalData: bound }, key, sealed.subarray(12)))
    } catch {
        return undefined
    }
}
