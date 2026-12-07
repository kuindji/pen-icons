// The cache folder Jest and Next write served modules into, named by content (Node). Nothing here deletes.

import { createHash, randomBytes } from "node:crypto";
import { lstatSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { lstat, mkdir, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { OutputError } from "../generate/write.js";

export type CacheExt = "mjs" | "cjs" | "svg";

/** `<root>/node_modules/.cache/pen-icons`. */
export function defaultCacheDir(root: string): string {
    return join(root, "node_modules", ".cache", "pen-icons");
}

/** The first 16 hex digits of the content's SHA-256, then `.<ext>`. */
export function cacheFileName(content: string, ext: CacheExt): string {
    return `${createHash("sha256").update(content).digest("hex").slice(0, 16)}.${ext}`;
}

const errno = (e: unknown): string | undefined =>
    e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : undefined;

/** `dir`, then each of its ancestors below `root` (only `dir` when it is not inside `root`), deepest first. */
function components(root: string, dir: string): string[] {
    const r = resolve(root);
    const d = resolve(dir);
    const rel = relative(r, d);
    if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || resolve(r, rel) !== d)
        return rel === "" ? [] : [d];
    const out: string[] = [];
    for (let at = d; at !== r; at = dirname(at)) out.push(at);
    return out;
}

const symlinkError = (at: string): OutputError =>
    new OutputError(
        at,
        "symlink",
        `${at} is a symlink; the Pen Icons cache is never written through one`,
    );

const tempName = (dir: string): string =>
    join(dir, `.pen-icons-${randomBytes(6).toString("hex")}.tmp`);

/**
 * Writes `content` into `dir` as `cacheFileName(content, ext)` unless that file exists, and returns its absolute
 * path. `dir` and each existing folder between `root` and it must not be a symlink.
 */
export async function writeCacheFile(
    root: string,
    dir: string,
    content: string,
    ext: CacheExt,
): Promise<string> {
    for (const at of components(root, dir)) {
        try {
            if ((await lstat(at)).isSymbolicLink()) throw symlinkError(at);
        } catch (e) {
            if (e instanceof OutputError) throw e;
            if (errno(e) !== "ENOENT") throw e;
        }
    }
    const target = join(resolve(dir), cacheFileName(content, ext));
    try {
        if ((await lstat(target)).isSymbolicLink()) throw symlinkError(target);
        return target;
    } catch (e) {
        if (e instanceof OutputError || errno(e) !== "ENOENT") throw e;
    }
    await mkdir(dirname(target), { recursive: true });
    const temp = tempName(dirname(target));
    await writeFile(temp, content, { flag: "wx" });
    try {
        await rename(temp, target);
    } catch (e) {
        await unlink(temp).catch(() => undefined);
        throw e;
    }
    return target;
}

/**
 * Creates the folder `dir` (its parents as needed) for files one build shares between processes, and returns it.
 * Like writeCacheFile, no existing folder between `root` and `dir` may be a symlink; `dir` itself may already exist
 * only as a real folder (another process of the same build made it).
 */
export async function makeCacheFolder(root: string, dir: string): Promise<string> {
    const target = resolve(dir);
    for (const at of components(root, dirname(target))) {
        try {
            if ((await lstat(at)).isSymbolicLink()) throw symlinkError(at);
        } catch (e) {
            if (e instanceof OutputError) throw e;
            if (errno(e) !== "ENOENT") throw e;
        }
    }
    await mkdir(dirname(target), { recursive: true });
    try {
        await mkdir(target);
    } catch (e) {
        if (errno(e) !== "EEXIST") throw e;
    }
    const s = await lstat(target);
    if (s.isSymbolicLink()) throw symlinkError(target);
    if (!s.isDirectory())
        throw new OutputError(target, "not-a-file", `${target} exists and is not a folder`);
    return target;
}

/** writeCacheFile, synchronously (for Jest's resolver). */
export function writeCacheFileSync(
    root: string,
    dir: string,
    content: string,
    ext: CacheExt,
): string {
    for (const at of components(root, dir)) {
        try {
            if (lstatSync(at).isSymbolicLink()) throw symlinkError(at);
        } catch (e) {
            if (e instanceof OutputError) throw e;
            if (errno(e) !== "ENOENT") throw e;
        }
    }
    const target = join(resolve(dir), cacheFileName(content, ext));
    try {
        if (lstatSync(target).isSymbolicLink()) throw symlinkError(target);
        return target;
    } catch (e) {
        if (e instanceof OutputError || errno(e) !== "ENOENT") throw e;
    }
    mkdirSync(dirname(target), { recursive: true });
    const temp = tempName(dirname(target));
    writeFileSync(temp, content, { flag: "wx" });
    try {
        renameSync(temp, target);
    } catch (e) {
        try {
            unlinkSync(temp);
        } catch {
            // already gone
        }
        throw e;
    }
    return target;
}
