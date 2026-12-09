import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ZipLimitError, zipFiles } from "../src/index.js";
import { zipSize } from "../src/zip.js";

const temps: string[] = [];
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

const hasUnzip = spawnSync("unzip", ["-v"]).status === 0;

const u32 = (b: Uint8Array, at: number): number =>
    new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(at, true);
const u16 = (b: Uint8Array, at: number): number =>
    new DataView(b.buffer, b.byteOffset, b.byteLength).getUint16(at, true);

describe("zipFiles", () => {
    const files = new Map<string, string | Uint8Array>([
        ["a.txt", "hello"],
        ["d/ü.svg", new TextEncoder().encode("<svg/>")],
    ]);

    test("a stored zip: local header, CRC-32, UTF-8 names, fixed date", () => {
        const zip = zipFiles(files);
        expect([...zip.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
        expect(u16(zip, 6) & 0x0800).toBe(0x0800); // UTF-8 names
        expect(u16(zip, 8)).toBe(0); // stored
        expect(u16(zip, 10)).toBe(0); // time
        expect(u16(zip, 12)).toBe(0x0021); // 1980-01-01
        expect(u32(zip, 14)).toBe(0x3610a686);
        expect(u32(zip, 18)).toBe(5);
        expect(u32(zip, 22)).toBe(5);
    });

    test("same input, same bytes", () => {
        expect(zipFiles(files)).toEqual(zipFiles(files));
    });

    test.skipIf(!hasUnzip)("unzip lists and extracts both entries", () => {
        const dir = mkdtempSync(join(tmpdir(), "pen-icons-zip-"));
        temps.push(dir);
        const file = join(dir, "icons.zip");
        writeFileSync(file, zipFiles(files));
        const list = spawnSync("unzip", ["-Z1", file], { encoding: "utf8" });
        expect(list.status).toBe(0);
        expect(list.stdout.trim().split("\n")).toEqual(["a.txt", "d/ü.svg"]);
        const a = spawnSync("unzip", ["-p", file, "a.txt"], { encoding: "utf8" });
        expect(a.stdout).toBe("hello");
        const svg = spawnSync("unzip", ["-p", file, "d/ü.svg"], { encoding: "utf8" });
        expect(svg.stdout).toBe("<svg/>");
        const t = spawnSync("unzip", ["-t", file], { encoding: "utf8" });
        expect(t.status).toBe(0);
    });

    test("an empty map is the 22-byte end record alone", () => {
        const zip = zipFiles(new Map());
        expect(zip.length).toBe(22);
        expect(u32(zip, 0)).toBe(0x06054b50);
    });

    test("65 535 entries zip, 65 536 throw before writing", () => {
        const entries = (n: number): Map<string, string> =>
            new Map(Array.from({ length: n }, (_, i) => [`${i}`, "x"]));
        const zip = zipFiles(entries(65_535));
        expect(u16(zip, zip.length - 22 + 10)).toBe(65_535);
        expect(() => zipFiles(entries(65_536))).toThrow(ZipLimitError);
    });

    test("the whole archive must stay within 4 GiB, checked from the lengths alone", () => {
        // one entry: 30 + name + data, then 46 + name, then the 22-byte end record
        const fits = 0xffffffff - (30 + 100 + 46 + 100 + 22);
        expect(zipSize([{ name: 100, data: fits }])).toBe(0xffffffff);
        expect(() => zipSize([{ name: 100, data: fits + 1 }])).toThrow(ZipLimitError);
        expect(() => zipSize([{ name: 0x10000, data: 0 }])).toThrow(ZipLimitError);
        expect(zipSize([])).toBe(22);
    });
});
