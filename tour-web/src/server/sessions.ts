// Sealed cookies: a value encrypted and authenticated with the instance's session key, so a reader's GitHub token
// stays in their browser where no script can read it, and nothing else can forge or open a cookie.

export interface Sealer {
    seal(kind: string, value: object, lifetimeMs: number, now?: number): Promise<string>
    /** The value sealed as `kind`, or nothing for a cookie that's another kind, tampered with, or expired. */
    open<T>(kind: string, sealed: string | undefined, now?: number): Promise<T | undefined>
}

/** A sealer for a 32-byte key, given as base64. */
export async function createSealer(keyBase64: string): Promise<Sealer> {
    let raw = Uint8Array.from(atob(keyBase64), char => char.charCodeAt(0))
    if (raw.length != 32)
        throw new Error("The session key must be 32 bytes, given as base64.")
    let key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"])
    return {
        async seal(kind, value, lifetimeMs, now = Date.now()) {
            let iv = crypto.getRandomValues(new Uint8Array(12))
            let plain = new TextEncoder().encode(JSON.stringify({ kind, expires: now + lifetimeMs, value }))
            let cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain))
            let joined = new Uint8Array(iv.length + cipher.length)
            joined.set(iv)
            joined.set(cipher, iv.length)
            return base64url(joined)
        },
        async open<T>(kind: string, sealed: string | undefined, now = Date.now()) {
            if (!sealed)
                return undefined
            try {
                let bytes = fromBase64url(sealed)
                let plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.subarray(0, 12) }, key, bytes.subarray(12))
                let opened = JSON.parse(new TextDecoder().decode(plain)) as { kind: string; expires: number; value: T }
                return opened.kind == kind && opened.expires > now ? opened.value : undefined
            } catch {
                return undefined
            }
        },
    }
}

export function base64url(bytes: Uint8Array) {
    let text = ""
    for (let byte of bytes)
        text += String.fromCharCode(byte)
    return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export function fromBase64url(text: string) {
    let padded = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4)
    return Uint8Array.from(atob(padded), char => char.charCodeAt(0))
}

/** A cookie's value from a request's Cookie header. */
export function cookie(header: string | null, name: string) {
    for (let part of header?.split(";") ?? []) {
        let [key, ...value] = part.trim().split("=")
        if (key == name)
            return value.join("=")
    }
    return undefined
}

/** A Set-Cookie value for a cookie only this site's pages send, over HTTPS, that no script can read. */
export function setCookie(name: string, value: string, maxAgeSeconds: number) {
    return `${name}=${value}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=Lax`
}
