// Writing a generated file set into `out.dir` without touching anything that is not ours (Node).

import { randomBytes } from "node:crypto";
import {
    lstat,
    mkdir,
    readdir,
    readFile,
    realpath,
    stat,
    rename,
    unlink,
    writeFile,
} from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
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
    | {
          kind: "file";
          content: string;
          /** The last segment is an exact entry of its directory. */
          leafSpelled: boolean;
          /** Every directory segment is an exact entry of its parent. */
          parentsSpelled: boolean;
          /** The file's name as its directory lists it. */
          actual: string;
          /** The directory entry itself (its directory's identity and the listed name): two paths that differ
           * only in case name one entry on a case-insensitive volume; hard links are separate entries. */
          entry: string;
      };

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
    let parentStat: Stats = await lstat(outDir);
    let parentsSpelled = true;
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
        const spelled = names.includes(seg);
        const lower = seg.toLowerCase();
        const actual = spelled ? seg : (names.find((n) => n.toLowerCase() === lower) ?? seg);
        const last = i === segments.length - 1;
        if (!last) {
            if (!s.isDirectory()) return { kind: "not-a-file", at: here };
            if (!spelled) parentsSpelled = false;
            parentStat = s;
            continue;
        }
        if (!s.isFile()) return { kind: "not-a-file", at: here };
        return {
            kind: "file",
            content: await readFile(at, "utf8"),
            leafSpelled: spelled,
            parentsSpelled,
            actual,
            entry: `${parentStat.dev}:${parentStat.ino}/${actual}`,
        };
    }
    return { kind: "absent" };
}

/** The previous manifest's file list, when it is ours and readable; else empty. */
async function previousFiles(
    outDir: string,
    listings: Map<string, string[] | undefined>,
): Promise<string[]> {
    let found: Found;
    try {
        found = await find(outDir, MANIFEST_FILE, listings);
    } catch {
        return [];
    }
    if (found.kind !== "file" || !found.leafSpelled || !isGenerated(MANIFEST_FILE, found.content))
        return [];
    const m: unknown = JSON.parse(found.content);
    if (typeof m !== "object" || m === null || !("files" in m) || !Array.isArray(m.files))
        return [];
    return m.files.filter((f: unknown): f is string => typeof f === "string");
}

/** The files the previous run wrote into `outDir` (its manifest's list and the manifest), as absolute paths. */
export async function ownedOutputs(outDir: string): Promise<string[]> {
    const files = await previousFiles(outDir, new Map());
    return files.length === 0 ? [] : [...files, MANIFEST_FILE].map((f) => join(outDir, f));
}

interface Plan {
    /** Paths to write; `renameFrom` is the entry's current name when only its case changes. */
    writes: { path: string; content: string; renameFrom?: string }[];
    removes: string[];
    skipped: string[];
}

/** The longest file name common volumes hold (ext4, APFS, NTFS: 255). */
export const MAX_NAME_BYTES = 255;

/** A set no volume can hold: two paths equal after case folding, or a file where another needs a directory. */
function checkDestinations(paths: readonly string[]): void {
    const folded = new Map<string, string>();
    for (const path of paths) {
        if (!CANONICAL.test(path))
            throw new OutputError(path, "outside", `${path} is not a plain path inside out.dir`);
        const key = path.toLowerCase();
        const other = folded.get(key);
        if (other !== undefined)
            throw new RangeError(`the outputs ${other} and ${path} differ only in case`);
        const long = path
            .split("/")
            .find((seg) => new TextEncoder().encode(seg).length > MAX_NAME_BYTES);
        if (long !== undefined)
            throw new RangeError(
                `the output ${path} has a name longer than ${MAX_NAME_BYTES} bytes`,
            );
        folded.set(key, path);
    }
    for (const path of paths) {
        const segments = path.toLowerCase().split("/");
        for (let i = 1; i < segments.length; i++) {
            const dir = folded.get(segments.slice(0, i).join("/"));
            if (dir !== undefined)
                throw new RangeError(`the output ${path} needs ${dir} to be a directory`);
        }
    }
}

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

async function plan(outDir: string, files: Map<string, string>): Promise<Plan> {
    const paths = [...files.keys()].sort(byCodeUnit);
    checkDestinations(paths);
    const listings = new Map<string, string[] | undefined>();
    const out = await lstatOrUndefined(outDir);
    if (out?.isSymbolicLink())
        throw new OutputError(outDir, "symlink", `the output directory ${outDir} is a symlink`);
    if (out !== undefined && !out.isDirectory())
        throw new OutputError(outDir, "not-a-file", `${outDir} is not a directory`);
    if (out === undefined) {
        // the nearest existing ancestor must be a directory, or a symlink (the user's) to one
        let ancestor = dirname(outDir);
        for (;;) {
            const s = await lstatOrUndefined(ancestor);
            if (s === undefined && dirname(ancestor) !== ancestor) {
                ancestor = dirname(ancestor);
                continue;
            }
            let isDir = s?.isDirectory() === true;
            if (s?.isSymbolicLink() === true)
                isDir = await stat(ancestor).then(
                    (t) => t.isDirectory(),
                    () => false,
                );
            if (!isDir)
                throw new OutputError(
                    outDir,
                    "not-a-file",
                    `${ancestor} is not a directory, so ${outDir} cannot be created`,
                );
            break;
        }
    }
    const root = out === undefined ? undefined : await realpath(outDir);
    const writes: Plan["writes"] = [];
    // the directory entries of new paths already on disk: a stale path naming one of them is not removed
    const kept = new Set<string>();
    for (const path of paths) {
        const content = files.get(path) ?? "";
        if (root === undefined) {
            writes.push({ path, content });
            continue;
        }
        let found: Found;
        try {
            found = await find(outDir, path, listings);
        } catch (e) {
            throw new OutputError(path, "unmanaged", `${path} cannot be inspected: ${describe(e)}`);
        }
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
        kept.add(found.entry);
        // a file spelled differently takes the new spelling; a directory keeps its own
        if (!found.leafSpelled) writes.push({ path, content, renameFrom: found.actual });
        else if (found.content !== content) writes.push({ path, content });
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
            let found: Found;
            try {
                found = await find(outDir, path, listings);
            } catch {
                // not provably ours
                skipped.push(path);
                continue;
            }
            if (found.kind === "absent") continue;
            if (found.kind === "file" && kept.has(found.entry)) continue;
            if (
                found.kind !== "file" ||
                !found.leafSpelled ||
                !found.parentsSpelled ||
                !isGenerated(path, found.content)
            )
                skipped.push(path);
            else removes.push(path);
        }
    }
    return { writes, removes, skipped };
}

// short and fixed-length, so any name the destination can have leaves room for it
const tempName = (target: string): string =>
    join(dirname(target), `.pen-icons-${randomBytes(6).toString("hex")}.tmp`);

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

/** What is at an owned file's path: nothing, or a regular file whose first line is the writer's header. */
export type OwnedFileState = { kind: "absent" } | { kind: "owned"; content: string };

/**
 * Inspects the path of a file the tools own (see applyOwnedFile): `path` must be inside `root`; neither it nor any
 * existing folder between `root` and it may be a symlink; an existing file must be a regular file whose first line
 * is `header`. Anything else is an OutputError.
 */
export async function inspectOwnedFile(
    root: string,
    path: string,
    header: string,
): Promise<OwnedFileState> {
    const base = resolve(root);
    const target = resolve(base, path);
    const rel = relative(base, target);
    if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))
        throw new OutputError(target, "outside", `${target} is not inside ${base}`);
    const segments = rel.split(sep);
    let at = base;
    for (let i = 0; i < segments.length; i++) {
        at = join(at, segments[i] ?? "");
        const s = await lstatOrUndefined(at);
        if (s === undefined) return { kind: "absent" };
        if (s.isSymbolicLink())
            throw new OutputError(
                target,
                "symlink",
                `${target}: ${at} is a symlink; Pen Icons never writes through one`,
            );
        const last = i === segments.length - 1;
        if (!last && !s.isDirectory())
            throw new OutputError(target, "not-a-file", `${target}: ${at} is not a directory`);
        if (last && !s.isFile())
            throw new OutputError(target, "not-a-file", `${target} exists and is not a file`);
    }
    const content = await readFile(target, "utf8");
    const nl = content.indexOf("\n");
    if ((nl < 0 ? content : content.slice(0, nl)) !== header)
        throw new OutputError(
            target,
            "unmanaged",
            `${target} exists and was not written by Pen Icons; move it away or choose another path`,
        );
    return { kind: "owned", content };
}

/**
 * Writes one file the tools own outside `out.dir` (the declaration file, the notice) when it is absent or differs;
 * true when it does (with `check`, nothing is written). `path` must be inside `root`; neither it nor any existing
 * folder between `root` and it may be a symlink; an existing file is replaced only when its first line is `header`,
 * the line the writer puts first. An OutputError means nothing was written.
 */
export async function applyOwnedFile(
    root: string,
    path: string,
    content: string,
    opts: { check: boolean; header: string },
): Promise<boolean> {
    const target = resolve(root, path);
    const state = await inspectOwnedFile(root, target, opts.header);
    const existing = state.kind === "owned";
    if (existing && state.content === content) return false;
    if (opts.check) return true;
    await mkdir(dirname(target), { recursive: true });
    if (!existing) {
        // created exclusively: a file that appeared since the check is never replaced
        try {
            await writeFile(target, content, { flag: "wx" });
        } catch (e) {
            if (errno(e) !== "EEXIST") throw e;
            throw new OutputError(
                target,
                "unmanaged",
                `${target} appeared while Pen Icons was writing it; nothing was written`,
            );
        }
        return true;
    }
    const temp = tempName(target);
    await writeFile(temp, content, { flag: "wx" });
    try {
        await rename(temp, target);
    } catch (e) {
        await unlink(temp).catch(() => undefined);
        throw e;
    }
    return true;
}

/** Removes an owned file (see inspectOwnedFile) when it is there; true when it was. Anything not owned stays. */
export async function removeOwnedFile(
    root: string,
    path: string,
    header: string,
): Promise<boolean> {
    let state: OwnedFileState;
    try {
        state = await inspectOwnedFile(root, path, header);
    } catch (e) {
        if (e instanceof OutputError) return false;
        throw e;
    }
    if (state.kind === "absent") return false;
    await unlink(resolve(root, path));
    return true;
}
