// UTF-8 text to and from standard base64 (with padding), without Buffer, so it runs in browsers.

/** Base64 of `s`'s UTF-8 bytes. */
export function utf8ToBase64(s: string): string {
    const bytes = new TextEncoder().encode(s);
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    return btoa(binary);
}

/** The UTF-8 text `b` encodes; throws on bad base64 or bytes that are not UTF-8. */
export function base64ToUtf8(b: string): string {
    const binary = atob(b);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
}
