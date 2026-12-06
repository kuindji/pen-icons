// Writing a generated file set into `out.dir` without touching anything that is not ours (Node).

import { randomBytes } from "node:crypto";
import {
    lstat,
    mkdir,
    readdir,
    readFile,
    realpath,
    rename,
    unlink,
    writeFile,
} from "node:fs/promises";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { MANIFEST_FILE, NOTICE_FILE } from "./outputs.js";
import { HEADER_TEXT } from "./targets.js";

export type OutputErrorReason = "outside" | "symlink" | "unmanaged" | "not-a-file";

export class OutputError extends Error {
    /** The output path (relative to `out.dir`), or `out.dir` itself. */
    readonly path: string;
    readonly reason: OutputErrorReason;

    constructor(path: string, reason: OutputErrorReason, message: string) {
        super(message);
        this.name = "OutputError";
        this.path = path;
        this.reason = reason;
    }
}

export interface ApplyResult {
    /** Paths written (or, with `check`, that would be), sorted. */
    changed: string[];
    /** Stale paths removed (or that would be), sorted. */
    removed: string[];
    /** Stale paths left in place because they are not provably ours, sorted. */
    skipped: string[];
}

/** No `.`, `..`, empty or absolute segments, no segment ending in `.`. */
const CANONICAL =
    /^[A-Za-z0-9_-]([A-Za-z0-9._-]*[A-Za-z0-9_-])?(\/[A-Za-z0-9_-]([A-Za-z0-9._-]*[A-Za-z0-9_-])?)*$/;

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const errno = (e: unknown): string | undefined =>
    e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : undefined;

type Stats = Awaited<ReturnType<typeof lstat>>;

async function lstatOrUndefined(path: string): Promise<Stats | undefined> {
    try {
        return await lstat(path);
    } catch (e) {
        if (errno(e) === "ENOENT" || errno(e) === "ENOTDIR") return undefined;
        throw e;
    }
}

/** Whether `content` is a generated file of the kind its path names. */
function isGenerated(path: string, content: string): boolean {
    if (path === MANIFEST_FILE) {
        try {
            const m: unknown = JSON.parse(content);
            return (
                typeof m === "object" &&
                m !== null &&
                "generatedBy" in m &&
                m.generatedBy === HEADER_TEXT
            );
        } catch {
            return false;
        }
    }
    const nl = content.indexOf("\n");
    const first = nl < 0 ? content : content.slice(0, nl);
    const ext = extname(path);
    if (ext === ".svg" || basename(path) === NOTICE_FILE)
        return first === `<!-- ${HEADER_TEXT} -->`;
    if (ext === ".ts" || ext === ".tsx") return first === `// ${HEADER_TEXT}`;
    return false;
}

/** What is on disk at a relative path, walking it from `outDir` with `lstat`. */
type Found =
    | { kind: "absent" }
    | { kind: "symlink"; at: string }
    | { kind: "not-a-file"; at: string }
    | { kind: "file"; content: string; spelled: boolean; actual: string };

async function entries(dir: string, cache: Map<string, string[] | undefined>): Promise<string[]> {
    if (!cache.has(dir)) {
        let names: string[] | undefined;
        try {
            names = await readdir(dir);
        } catch {
            names = undefined;
        }
        cache.set(dir, names);
    }
    return cache.get(dir) ?? [];
}

async function find(
    outDir: string,
    rel: string,
    listings: Map<string, string[] | undefined>,
): Promise<Found> {
    const segments = rel.split("/");
    let at = outDir;
    let spelled = true;
    let actual = "";
    for (let i = 0; i < segments.length; i++) {
        const seg = segments[i] ?? "";
        const parent = at;
        at = join(at, seg);
        const here = segments.slice(0, i + 1).join("/");
        const s = await lstatOrUndefined(at);
        if (s === undefined) return { kind: "absent" };
        if (s.isSymbolicLink()) return { kind: "symlink", at: here };
        // the exact spelling as an entry of its parent; on a case-insensitive volume lstat also finds others
        const names = await entries(parent, listings);
        if (!names.includes(seg)) {
            spelled = false;
            const lower = seg.toLowerCase();
            actual = names.find((n) => n.toLowerCase() === lower) ?? seg;
        } else actual = seg;
        const last = i === segments.length - 1;
        if (!last && !s.isDirectory()) return { kind: "not-a-file", at: here };
        if (last && !s.isFile()) return { kind: "not-a-file", at: here };
    }
    return { kind: "file", content: await readFile(at, "utf8"), spelled, actual };
}

/** The previous manifest's file list, when it is ours and readable; else empty. */
async function previousFiles(
    outDir: string,
    listings: Map<string, string[] | undefined>,
): Promise<string[]> {
    const found = await find(outDir, MANIFEST_FILE, listings);
    if (found.kind !== "file" || !found.spelled || !isGenerated(MANIFEST_FILE, found.content))
        return [];
    const m: unknown = JSON.parse(found.content);
    if (typeof m !== "object" || m === null || !("files" in m) || !Array.isArray(m.files))
        return [];
    return m.files.filter((f: unknown): f is string => typeof f === "string");
}

interface Plan {
    /** Paths to write; `renameFrom` is the entry's current name when only its case changes. */
    writes: { path: string; content: string; renameFrom?: string }[];
    removes: string[];
    skipped: string[];
}

async function plan(outDir: string, files: Map<string, string>): Promise<Plan> {
    const listings = new Map<string, string[] | undefined>();
    const out = await lstatOrUndefined(outDir);
    if (out?.isSymbolicLink())
        throw new OutputError(outDir, "symlink", `the output directory ${outDir} is a symlink`);
    if (out !== undefined && !out.isDirectory())
        throw new OutputError(outDir, "not-a-file", `${outDir} is not a directory`);
    const root = out === undefined ? undefined : await realpath(outDir);
    const writes: Plan["writes"] = [];
    // new paths whose on-disk entry is spelled differently: they and the stale spelling are one entry
    const respelled = new Set<string>();
    for (const [path, content] of [...files].sort(([a], [b]) => byCodeUnit(a, b))) {
        if (!CANONICAL.test(path))
            throw new OutputError(path, "outside", `${path} is not a plain path inside out.dir`);
        if (root === undefined) {
            writes.push({ path, content });
            continue;
        }
        const found = await find(outDir, path, listings);
        if (found.kind === "symlink")
            throw new OutputError(
                path,
                "symlink",
                `${path}: ${found.at} is a symlink; generated files are never written through one`,
            );
        if (found.kind === "not-a-file")
            throw new OutputError(
                path,
                "not-a-file",
                found.at === path
                    ? `${path} exists and is not a file`
                    : `${path}: ${found.at} is not a directory`,
            );
        // containment: the deepest existing directory resolves inside out.dir
        let existing = dirname(join(outDir, path));
        while ((await lstatOrUndefined(existing)) === undefined) existing = dirname(existing);
        const real = await realpath(existing);
        if (real !== root && !real.startsWith(root + sep))
            throw new OutputError(path, "outside", `${path} resolves outside ${outDir}`);
        if (found.kind === "absent") {
            writes.push({ path, content });
            continue;
        }
        if (!isGenerated(path, found.content))
            throw new OutputError(
                path,
                "unmanaged",
                `${path} exists and was not generated by Pen Icons; move it away or change out.dir`,
            );
        if (!found.spelled) {
            respelled.add(path.toLowerCase());
            writes.push({ path, content, renameFrom: found.actual });
        } else if (found.content !== content) writes.push({ path, content });
    }
    const removes: string[] = [];
    const skipped: string[] = [];
    if (root !== undefined) {
        const stale = (await previousFiles(outDir, listings)).filter((f) => !files.has(f));
        for (const path of [...new Set(stale)].sort(byCodeUnit)) {
            if (!CANONICAL.test(path)) {
                skipped.push(path);
                continue;
            }
            if (respelled.has(path.toLowerCase())) continue;
            const found = await find(outDir, path, listings);
            if (found.kind === "absent") continue;
            if (found.kind !== "file" || !found.spelled || !isGenerated(path, found.content))
                skipped.push(path);
            else removes.push(path);
        }
    }
    return { writes, removes, skipped };
}

const tempName = (target: string): string =>
    join(dirname(target), `.${basename(target)}.${randomBytes(6).toString("hex")}.tmp`);

/**
 * Writes `files` (relative POSIX path → content) into `outDir` and removes the previous run's files that are no
 * longer generated. Every check runs before the first write; an OutputError means nothing changed. With `check`,
 * nothing on disk is touched and the result is what would change.
 */
export async function applyOutputs(
    outDir: string,
    files: Map<string, string>,
    opts: { check: boolean },
): Promise<ApplyResult> {
    const dir = resolve(outDir);
    const p = await plan(dir, files);
    const result: ApplyResult = {
        changed: p.writes.map((w) => w.path).sort(byCodeUnit),
        removed: [...p.removes],
        skipped: [...p.skipped],
    };
    if (opts.check) return result;
    // the manifest last: an interrupted run keeps the previous one
    const ordered = [...p.writes].sort(
        (a, b) => Number(a.path === MANIFEST_FILE) - Number(b.path === MANIFEST_FILE),
    );
    const manifest = ordered.at(-1)?.path === MANIFEST_FILE ? ordered.pop() : undefined;
    const write = async (w: Plan["writes"][number]): Promise<void> => {
        const target = join(dir, w.path);
        await mkdir(dirname(target), { recursive: true });
        const temp = tempName(target);
        await writeFile(temp, w.content, { flag: "wx" });
        try {
            // a case-only rename first: renaming over the old entry would keep its old spelling
            if (w.renameFrom !== undefined)
                await rename(join(dirname(target), w.renameFrom), target);
            await rename(temp, target);
        } catch (e) {
            await unlink(temp).catch(() => undefined);
            throw e;
        }
    };
    for (const w of ordered) await write(w);
    for (const path of p.removes) await unlink(join(dir, path));
    if (manifest !== undefined) await write(manifest);
    return result;
}
