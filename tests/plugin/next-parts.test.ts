// `pen-icons/next`'s notice records and the cache-module pattern its Turbopack query rule uses.

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OutputError } from "../../src/generate/write.js";
import {
    cacheModulePattern,
    noticeRoot,
    readRecords,
    removeRecords,
    writeRecord,
} from "../../src/plugin/next-parts.js";

const temps: string[] = [];
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});
function project(): string {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-next-parts-"));
    temps.push(dir);
    return dir;
}

describe("notice records", () => {
    test("each compiler's record is read back as the union; only records are read and removed", async () => {
        const root = project();
        const folder = join(root, "node_modules/.cache/pen-icons/next-notice-1-2");
        await writeRecord(root, folder, "client", ["tabler-filled"]);
        await writeRecord(root, folder, "server", ["lucide", "custom"]);
        await writeRecord(root, folder, "edge-server", []);
        writeFileSync(join(folder, "mine.json"), JSON.stringify(["tabler"]));
        writeFileSync(join(folder, "broken.json"), "{");
        mkdirSync(join(folder, "dir.json"));
        const { packs, files } = await readRecords(folder);
        expect(packs).toEqual(["lucide", "tabler-filled", "custom"]);
        expect(files).toEqual(["client.json", "edge-server.json", "server.json"]);
        await removeRecords(folder, files);
        expect(readdirSync(folder).sort()).toEqual(["broken.json", "dir.json", "mine.json"]);
    });

    test("a record never replaces a file; an absent folder has no records; an empty one is removed", async () => {
        const root = project();
        const folder = join(root, "records");
        await writeRecord(root, folder, "client", ["lucide"]);
        await expect(writeRecord(root, folder, "client", [])).rejects.toThrow(OutputError);
        expect((await readRecords(folder)).packs).toEqual(["lucide"]);
        expect(await readRecords(join(root, "absent"))).toEqual({ packs: [], files: [] });
        await removeRecords(folder, ["client.json"]);
        expect(readdirSync(root)).toEqual([]);
    });

    test("a notice is checked for symlinks from the project when the project holds distDir", () => {
        expect(noticeRoot("/app", "/app/.next")).toBe("/app");
        expect(noticeRoot("/app", "/elsewhere/build")).toBe("/elsewhere/build");
    });
});

describe("cacheModulePattern", () => {
    test("matches the cache folder's modules, also at the project's root", () => {
        const nested = cacheModulePattern("/app", "/app/node_modules/.cache/pen-icons");
        expect(nested.test("/app/node_modules/.cache/pen-icons/0123456789abcdef.mjs")).toBe(true);
        expect(nested.test("node_modules/.cache/pen-icons/0123456789abcdef.mjs")).toBe(true);
        expect(nested.test("/app/src/0123456789abcdef.mjs")).toBe(false);
        const atRoot = cacheModulePattern("/app", "/app");
        expect(atRoot.test("/app/0123456789abcdef.mjs")).toBe(true);
        expect(atRoot.test("0123456789abcdef.mjs")).toBe(true);
        const outside = cacheModulePattern("/ws/apps/web", "/ws/node_modules/.cache/pen-icons");
        expect(outside.test("/ws/node_modules/.cache/pen-icons/0123456789abcdef.mjs")).toBe(true);
    });
});
