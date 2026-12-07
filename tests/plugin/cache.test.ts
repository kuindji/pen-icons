import { afterAll, describe, expect, test } from "bun:test";
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OutputError } from "../../src/generate/write.js";
import {
    cacheFileName,
    defaultCacheDir,
    makeCacheFolder,
    writeCacheFile,
    writeCacheFileSync,
} from "../../src/plugin/cache.js";

const temps: string[] = [];
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

function project(): string {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-cache-"));
    temps.push(dir);
    mkdirSync(join(dir, "node_modules"));
    return dir;
}

describe("the cache folder", () => {
    test("defaultCacheDir is node_modules/.cache/pen-icons under the root", () => {
        expect(defaultCacheDir("/app")).toBe(join("/app", "node_modules/.cache/pen-icons"));
    });

    test("cacheFileName is 16 hex digits of the content's SHA-256 and the extension", () => {
        // sha256("x") = 2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881
        expect(cacheFileName("x", "mjs")).toBe("2d711642b726b044.mjs");
        expect(cacheFileName("x", "cjs")).toBe("2d711642b726b044.cjs");
        expect(cacheFileName("y", "svg")).not.toBe("2d711642b726b044.svg");
    });

    test("writes a file once, by content; creates the folder; touches nothing else", async () => {
        const root = project();
        const dir = defaultCacheDir(root);
        expect(existsSync(dir)).toBe(false);
        const first = await writeCacheFile(root, dir, "x", "mjs");
        expect(first).toBe(join(dir, cacheFileName("x", "mjs")));
        expect(readFileSync(first, "utf8")).toBe("x");
        const mtime = statSync(first).mtimeMs;
        await Bun.sleep(20);
        expect(await writeCacheFile(root, dir, "x", "mjs")).toBe(first);
        expect(statSync(first).mtimeMs).toBe(mtime);
        const other = writeCacheFileSync(root, dir, "z", "mjs");
        expect(other).not.toBe(first);
        expect(readFileSync(other, "utf8")).toBe("z");
        expect(writeCacheFileSync(root, dir, "x", "mjs")).toBe(first);
        expect(statSync(first).mtimeMs).toBe(mtime);
        expect(readdirSync(dir).sort()).toEqual(
            [cacheFileName("x", "mjs"), cacheFileName("z", "mjs")].sort(),
        );
        expect(readdirSync(join(root, "node_modules"))).toEqual([".cache"]);
        expect(readdirSync(join(root, "node_modules/.cache"))).toEqual(["pen-icons"]);
    });

    test("a symlinked node_modules/.cache is refused and nothing is written through it", async () => {
        const root = project();
        const elsewhere = mkdtempSync(join(tmpdir(), "pen-icons-cache-elsewhere-"));
        temps.push(elsewhere);
        symlinkSync(elsewhere, join(root, "node_modules/.cache"));
        const dir = defaultCacheDir(root);
        const refused = (f: () => unknown): void => {
            let error: unknown;
            try {
                f();
            } catch (e) {
                error = e;
            }
            expect(error).toBeInstanceOf(OutputError);
            expect((error as OutputError).reason).toBe("symlink");
        };
        refused(() => writeCacheFileSync(root, dir, "x", "cjs"));
        await expect(writeCacheFile(root, dir, "x", "cjs")).rejects.toMatchObject({
            reason: "symlink",
        });
        expect(readdirSync(elsewhere)).toEqual([]);
    });

    test("the cache folder itself as a symlink is refused", async () => {
        const root = project();
        const elsewhere = mkdtempSync(join(tmpdir(), "pen-icons-cache-elsewhere-"));
        temps.push(elsewhere);
        mkdirSync(join(root, "node_modules/.cache"));
        symlinkSync(elsewhere, join(root, "node_modules/.cache/pen-icons"));
        await expect(writeCacheFile(root, defaultCacheDir(root), "x", "svg")).rejects.toMatchObject(
            { reason: "symlink" },
        );
        expect(readdirSync(elsewhere)).toEqual([]);
    });

    test("a symlink at the cache file's name is refused, live or dangling", async () => {
        const root = project();
        const dir = defaultCacheDir(root);
        mkdirSync(dir, { recursive: true });
        const elsewhere = mkdtempSync(join(tmpdir(), "pen-icons-cache-elsewhere-"));
        temps.push(elsewhere);
        writeFileSync(join(elsewhere, "other.mjs"), "other");
        symlinkSync(join(elsewhere, "other.mjs"), join(dir, cacheFileName("x", "mjs")));
        await expect(writeCacheFile(root, dir, "x", "mjs")).rejects.toMatchObject({
            reason: "symlink",
        });
        expect(() => writeCacheFileSync(root, dir, "x", "mjs")).toThrow(OutputError);
        symlinkSync(join(elsewhere, "absent.mjs"), join(dir, cacheFileName("y", "mjs")));
        await expect(writeCacheFile(root, dir, "y", "mjs")).rejects.toMatchObject({
            reason: "symlink",
        });
        expect(() => writeCacheFileSync(root, dir, "y", "mjs")).toThrow(OutputError);
        expect(readdirSync(elsewhere)).toEqual(["other.mjs"]);
        expect(readFileSync(join(elsewhere, "other.mjs"), "utf8")).toBe("other");
    });

    test("makeCacheFolder creates a folder once, reuses a real one, refuses symlinks and files", async () => {
        const root = project();
        const dir = join(defaultCacheDir(root), "next-notice-1-2");
        expect(await makeCacheFolder(root, dir)).toBe(dir);
        writeFileSync(join(dir, "client.json"), "[]");
        expect(await makeCacheFolder(root, dir)).toBe(dir);
        expect(readdirSync(dir)).toEqual(["client.json"]);
        const elsewhere = project();
        symlinkSync(elsewhere, join(defaultCacheDir(root), "linked"));
        await expect(makeCacheFolder(root, join(defaultCacheDir(root), "linked"))).rejects.toThrow(
            OutputError,
        );
        writeFileSync(join(defaultCacheDir(root), "file"), "x");
        await expect(makeCacheFolder(root, join(defaultCacheDir(root), "file"))).rejects.toThrow(
            "is not a folder",
        );
        const other = project();
        symlinkSync(elsewhere, join(other, "node_modules", ".cache"));
        await expect(makeCacheFolder(other, join(defaultCacheDir(other), "x"))).rejects.toThrow(
            "is a symlink",
        );
        expect(readdirSync(join(elsewhere, "node_modules"))).toEqual([]);
    });
});
