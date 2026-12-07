// What `pen-icons/next` keeps on disk between Next's processes, and the paths it hands Turbopack (Node): the notice
// records each webpack compiler writes and the owner reads, and the pattern of the cache modules a query must not reach.

import { lstat, readdir, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { OutputError } from "../generate/write.js";
import { PACK_IDS, type PackId } from "../packs/ids.js";
import { makeCacheFolder } from "./cache.js";
import { escapeRegExp, within } from "./core.js";

/** Marks a record file as one `pen-icons/next` wrote: anything else in the folder is never read or removed. */
const RECORD_KIND = "pen-icons-next-notice";

const isPackId = (v: unknown): v is PackId => PACK_IDS.some((p) => p === v);

const errno = (e: unknown): string | undefined =>
    e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : undefined;

/**
 * Writes one compiler's packs into the build's record folder (created below `base` like a cache folder) as
 * `<compiler>.json`. A file already there is never replaced.
 */
export async function writeRecord(
    base: string,
    folder: string,
    compiler: string | undefined,
    packs: readonly PackId[],
): Promise<void> {
    await makeCacheFolder(base, folder);
    const target = join(folder, `${compiler ?? "compiler"}.json`);
    try {
        await writeFile(target, JSON.stringify({ kind: RECORD_KIND, packs }), { flag: "wx" });
    } catch (e) {
        if (errno(e) !== "EEXIST") throw e;
        throw new OutputError(
            target,
            "unmanaged",
            `${target} already exists; Pen Icons never replaces a file it did not write`,
        );
    }
}

/** The union of the folder's records and the record files it read (none when the folder is absent). */
export async function readRecords(folder: string): Promise<{ packs: PackId[]; files: string[] }> {
    let names: string[];
    try {
        names = await readdir(folder);
    } catch (e) {
        if (errno(e) === "ENOENT") return { packs: [], files: [] };
        throw e;
    }
    const packs = new Set<PackId>();
    const files: string[] = [];
    for (const name of names.sort()) {
        if (!name.endsWith(".json")) continue;
        const path = join(folder, name);
        if (!(await lstat(path)).isFile()) continue;
        let record: unknown;
        try {
            record = JSON.parse(await readFile(path, "utf8"));
        } catch {
            continue;
        }
        if (
            typeof record !== "object" ||
            record === null ||
            !("kind" in record) ||
            record.kind !== RECORD_KIND ||
            !("packs" in record) ||
            !Array.isArray(record.packs)
        )
            continue;
        for (const p of record.packs as unknown[]) if (isPackId(p)) packs.add(p);
        files.push(name);
    }
    return { packs: PACK_IDS.filter((p) => packs.has(p)), files };
}

/** Removes the record files read, then the folder when nothing else is left in it. */
export async function removeRecords(folder: string, files: readonly string[]): Promise<void> {
    for (const name of files) await unlink(join(folder, name)).catch(() => undefined);
    await rmdir(folder).catch(() => undefined);
}

/** The folder a notice in `distDir` is checked from for symlinks: the project when it holds `distDir`. */
export const noticeRoot = (projectDir: string, distDir: string): string =>
    within(distDir, projectDir) ? projectDir : distDir;

/** The paths of the cache modules in `cacheDir`, as Turbopack's rule conditions see them (from the project). */
export function cacheModulePattern(projectDir: string, cacheDir: string): RegExp {
    const parts = relative(projectDir, cacheDir)
        .split(sep)
        .filter((p) => p !== ".." && p !== "" && p !== ".");
    const folder = parts.map((p) => `${escapeRegExp(p)}[\\\\/]`).join("");
    return new RegExp(`(?:^|[\\\\/])${folder}[0-9a-f]{16}\\.mjs$`);
}
