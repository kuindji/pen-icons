// A reader for the stored (uncompressed) zips `zipFiles` writes: name → UTF-8 text, from the central directory.

export function readZip(zip: Uint8Array): Map<string, string> {
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    const end = zip.byteLength - 22;
    if (view.getUint32(end, true) !== 0x06054b50) throw new Error("no end of central directory");
    const count = view.getUint16(end + 10, true);
    let at = view.getUint32(end + 16, true);
    const utf8 = new TextDecoder();
    const out = new Map<string, string>();
    for (let i = 0; i < count; i++) {
        if (view.getUint32(at, true) !== 0x02014b50) throw new Error("bad central entry");
        if (view.getUint16(at + 10, true) !== 0) throw new Error("not stored");
        const size = view.getUint32(at + 24, true);
        const nameLength = view.getUint16(at + 28, true);
        const extra = view.getUint16(at + 30, true);
        const comment = view.getUint16(at + 32, true);
        const local = view.getUint32(at + 42, true);
        const name = utf8.decode(zip.subarray(at + 46, at + 46 + nameLength));
        const data =
            local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
        out.set(name, utf8.decode(zip.subarray(data, data + size)));
        at += 46 + nameLength + extra + comment;
    }
    return out;
}
