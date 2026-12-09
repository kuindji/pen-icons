// A stored (uncompressed) zip archive, byte-for-byte the same for the same files (core).

/** A zip this writer cannot make without ZIP64: too many entries, or a size or offset past 4 GiB. */
export class ZipLimitError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "ZipLimitError";
    }
}

const MAX_ENTRIES = 0xffff;
const MAX_U32 = 0xffffffff;
const MAX_NAME = 0xffff;

const LOCAL = 30;
const CENTRAL = 46;
const END = 22;

/** Language encoding flag: names are UTF-8. */
const UTF8_NAMES = 0x0800;
/** 1980-01-01 in DOS date form; the time is 00:00. */
const DOS_DATE = 0x0021;
const VERSION = 20;
/** Made by a Unix host (so names are not read as an MS-DOS code page), spec 2.0. */
const MADE_BY = (3 << 8) | VERSION;
/** A regular file, rw-r--r--, in the external attributes' high half. */
const FILE_MODE = 0o100644 * 0x10000;

let crcTable: Uint32Array | undefined;

function table(): Uint32Array {
    if (crcTable !== undefined) return crcTable;
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c >>> 0;
    }
    crcTable = t;
    return t;
}

function crc32(data: Uint8Array): number {
    const t = table();
    let c = 0xffffffff;
    for (const byte of data) c = (t[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

/**
 * A stored zip of `files` (name to text, written as UTF-8, or bytes), entries in map order, every entry dated
 * 1980-01-01 00:00. Throws ZipLimitError, before writing anything, past 65 535 entries or 4 GiB.
 */
export function zipFiles(files: ReadonlyMap<string, string | Uint8Array>): Uint8Array {
    if (files.size > MAX_ENTRIES)
        throw new ZipLimitError(`a zip holds at most ${MAX_ENTRIES} files, not ${files.size}`);
    const utf8 = new TextEncoder();
    const entries: { name: Uint8Array; data: Uint8Array; crc: number; offset: number }[] = [];
    let offset = 0;
    for (const [name, content] of files) {
        const nameBytes = utf8.encode(name);
        const data = typeof content === "string" ? utf8.encode(content) : content;
        if (nameBytes.length > MAX_NAME)
            throw new ZipLimitError(`a zip entry name is at most ${MAX_NAME} bytes`);
        if (data.length > MAX_U32 || offset > MAX_U32)
            throw new ZipLimitError("a zip without ZIP64 holds at most 4 GiB");
        entries.push({ name: nameBytes, data, crc: crc32(data), offset });
        offset += LOCAL + nameBytes.length + data.length;
    }
    const centralOffset = offset;
    let centralSize = 0;
    for (const e of entries) centralSize += CENTRAL + e.name.length;
    if (centralOffset > MAX_U32 || centralSize > MAX_U32)
        throw new ZipLimitError("a zip without ZIP64 holds at most 4 GiB");

    const out = new Uint8Array(centralOffset + centralSize + END);
    const view = new DataView(out.buffer);
    let at = 0;
    const u16 = (v: number): void => {
        view.setUint16(at, v, true);
        at += 2;
    };
    const u32 = (v: number): void => {
        view.setUint32(at, v, true);
        at += 4;
    };
    const bytes = (b: Uint8Array): void => {
        out.set(b, at);
        at += b.length;
    };
    /** The fields local and central headers share, from "version needed" to the extra field's length. */
    const common = (e: (typeof entries)[number]): void => {
        u16(VERSION);
        u16(UTF8_NAMES);
        u16(0); // stored
        u16(0); // time
        u16(DOS_DATE);
        u32(e.crc);
        u32(e.data.length);
        u32(e.data.length);
        u16(e.name.length);
        u16(0); // extra field
    };
    for (const e of entries) {
        u32(0x04034b50);
        common(e);
        bytes(e.name);
        bytes(e.data);
    }
    for (const e of entries) {
        u32(0x02014b50);
        u16(MADE_BY);
        common(e);
        u16(0); // comment
        u16(0); // disk
        u16(0); // internal attributes
        u32(FILE_MODE);
        u32(e.offset);
        bytes(e.name);
    }
    u32(0x06054b50);
    u16(0);
    u16(0);
    u16(entries.length);
    u16(entries.length);
    u32(centralSize);
    u32(centralOffset);
    u16(0); // comment
    return out;
}
