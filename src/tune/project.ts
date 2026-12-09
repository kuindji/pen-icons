// A TuneContext over a user's project (Node): its config file, installed packs and custom icons, and saving the
// tuned config back to the file.

import { createHash, randomBytes } from "node:crypto";
import { chmod, link, lstat, open, readFile, rename, unlink } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { CONFIG_FILES, findConfigFile, loadConfig } from "../config/load.js";
import { configHashInput } from "../config/hash.js";
import { canonicalJson, type ResolvedConfig, resolveConfig } from "../config/schema.js";
import { type ConfigFormat, configFormatOf, configSource, withTuned } from "../config/source.js";
import { tunePayload } from "../config/url.js";
import { type Pack, type PackId, openPack, PACK_IDS } from "../packs/index.js";
import type {
    ConfigText,
    ConfigTextRequest,
    IconSet,
    PackInfo,
    SaveRequest,
    SaveResult,
    TuneInitial,
} from "../tune-protocol.js";
import { PACKAGE_VERSION } from "../version.js";
import { ApiError, type TuneContext } from "./api.js";

/** Test-only points inside loading and saving. */
export interface ProjectHooks {
    /** In a save, after the temp file and backup are written, before the last check and the commit. */
    beforeCommit?(): Promise<void>;
    /** In a save, after the commit, before the new revision is read. */
    afterCommit?(): Promise<void>;
    /** In each checked load, after the files are first read and before the config is loaded again. */
    checkedPass?(): Promise<void>;
}

/** The config as one checked pass saw it. */
interface Snapshot {
    /** The config file's absolute path; null when there is none (the defaults apply). */
    path: string | null;
    /** Where a save writes: `path`, or `pen-icons.config.ts` in the project when there is none. */
    target: string;
    baseDir: string;
    config: ResolvedConfig;
    /** The config file's bytes, which the revision covers; null when there is none. */
    bytes: Buffer | null;
    /** "" when there is no config file. */
    revision: string;
}

const LOAD_ATTEMPTS = 3;
const MAX_BACKUPS = 1000;

const CHANGED =
    "the config file changed since the page loaded it; reload the page to start from the file";

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const errno = (e: unknown): string | undefined =>
    e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : undefined;

async function readOrNull(path: string): Promise<Buffer | null> {
    try {
        return await readFile(path);
    } catch (e) {
        if (errno(e) === "ENOENT") return null;
        throw e;
    }
}

const sameBytes = (a: Buffer | null, b: Buffer | null | undefined): boolean =>
    a === null || b === null || b === undefined ? a === b : a.equals(b);

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
    a.length === b.length && a.every((x, i) => x === b[i]);

/**
 * SHA-256 hex over the config's path and bytes, each dependency's path and bytes (in order), and the loaded values,
 * each part length-prefixed (a missing dependency is a marker of its own).
 */
function revisionOf(
    path: string,
    files: readonly { path: string; bytes: Buffer | null }[],
    config: ResolvedConfig,
): string {
    const h = createHash("sha256");
    const part = (data: string | Buffer | null): void => {
        if (data === null) {
            h.update("-;");
            return;
        }
        const b = typeof data === "string" ? Buffer.from(data, "utf8") : data;
        h.update(`${b.length}:`);
        h.update(b);
    };
    part(path);
    for (const f of files) {
        if (f.path !== path) part(f.path);
        part(f.bytes);
    }
    part(
        canonicalJson({
            config: configHashInput(config),
            outDir: config.out.dir ?? null,
            types: config.types,
        }),
    );
    return h.digest("hex");
}

/**
 * The config, loaded so that its values and its revision describe the same bytes: a first load finds the files it
 * imports; then those files are read, the config loaded again and the files read again. A different set of files or
 * any changed byte starts over (at most LOAD_ATTEMPTS times).
 */
async function checkedLoad(
    cwd: string,
    configFile: string | undefined,
    hooks: ProjectHooks,
): Promise<Snapshot> {
    for (let attempt = 0; attempt < LOAD_ATTEMPTS; attempt++) {
        const { selected } = await findConfigFile(cwd, configFile);
        if (selected === undefined)
            return {
                path: null,
                target: resolve(cwd, CONFIG_FILES[0]),
                baseDir: resolve(cwd),
                config: resolveConfig({}),
                bytes: null,
                revision: "",
            };
        const first = await loadConfig(cwd, selected);
        const paths = [selected, ...first.dependencies];
        const before = await Promise.all(paths.map(readOrNull));
        await hooks.checkedPass?.();
        const second = await loadConfig(cwd, selected);
        const after = await Promise.all(paths.map(readOrNull));
        if (!sameList(first.dependencies, second.dependencies)) continue;
        if (!before.every((b, i) => sameBytes(b, after[i]))) continue;
        // a config file that takes precedence may have appeared meanwhile (a branch checkout)
        if ((await findConfigFile(cwd, configFile)).selected !== selected) continue;
        const bytes = before[0] ?? null;
        if (bytes === null) continue;
        const files = paths.map((path, i) => ({ path, bytes: before[i] ?? null }));
        return {
            path: selected,
            target: selected,
            baseDir: second.baseDir,
            config: second.config,
            bytes,
            revision: revisionOf(selected, files, second.config),
        };
    }
    throw new Error("the config kept changing while loading");
}

const wantsCustom = (custom: readonly string[] | "*"): boolean =>
    custom === "*" || custom.length > 0;

const NO_CUSTOM_DIR =
    "custom icons are selected but the config has no custom.dir; add it to the config by hand";

const formatOf = (s: Snapshot): ConfigFormat => configFormatOf(s.target);

/** The text a save of `req` over `s` writes. */
const tunedText = (s: Snapshot, req: ConfigTextRequest): string =>
    configSource(withTuned(s.config, req.payload, req.custom), formatOf(s));

/** Mode bits for a new config: what the process's umask gives a new file. */
function newFileMode(): number {
    try {
        return 0o666 & ~process.umask();
    } catch {
        return 0o644;
    }
}

/** Removes `path`, ignoring a file that is already gone. */
async function remove(path: string | null): Promise<void> {
    if (path === null) return;
    try {
        await unlink(path);
    } catch (e) {
        if (errno(e) !== "ENOENT") throw e;
    }
}

/**
 * Writes `data` to a new file at `path`, mode 0o600, flushed to disk; false when something is already there. A file it
 * created and could not finish is removed.
 */
async function writeNew(path: string, data: string | Buffer): Promise<boolean> {
    let handle;
    try {
        handle = await open(path, "wx", 0o600);
    } catch (e) {
        if (errno(e) === "EEXIST") return false;
        throw e;
    }
    try {
        await handle.writeFile(data);
        await handle.sync();
        await handle.close();
    } catch (e) {
        await handle.close().catch(() => undefined);
        await remove(path).catch(() => undefined);
        throw e;
    }
    return true;
}

/** `data` in the first free one of `<file>.bak`, `<file>.bak-2`, …; its path. Never replaces a file. */
async function writeBackup(file: string, data: Buffer): Promise<string> {
    for (let n = 1; n <= MAX_BACKUPS; n++) {
        const path = n === 1 ? `${file}.bak` : `${file}.bak-${n}`;
        if (await writeNew(path, data)) return path;
    }
    throw new Error(`no free backup name for ${file} (${MAX_BACKUPS} exist)`);
}

async function isSymlink(path: string): Promise<boolean> {
    try {
        return (await lstat(path)).isSymbolicLink();
    } catch (e) {
        if (errno(e) === "ENOENT") return false;
        throw e;
    }
}

/**
 * The project in `cwd` as a TuneContext: `configFile` (relative to `cwd`) or the first config file there, or the
 * defaults when there is none and none is named. Rejects when a named file is missing or the config does not load.
 */
export async function projectContext(
    cwd: string,
    configFile?: string,
    hooks: ProjectHooks = {},
): Promise<TuneContext> {
    const load = (): Promise<Snapshot> => checkedLoad(cwd, configFile, hooks);
    /** The config initial() last loaded and the packs opened for it, replaced together. */
    interface View {
        state: Snapshot;
        opened: Map<PackId, Promise<Pack>>;
    }
    let view: View = { state: await load(), opened: new Map() };

    /** The pack, opened once per loaded config; a failed open is tried again next time. */
    const pack = (v: View, id: PackId): Promise<Pack> => {
        const known = v.opened.get(id);
        if (known !== undefined) return known;
        const { baseDir, config } = v.state;
        const next = openPack(
            id,
            config.customDir === undefined ? { baseDir } : { baseDir, customDir: config.customDir },
        );
        v.opened.set(id, next);
        next.catch(() => {
            if (v.opened.get(id) === next) v.opened.delete(id);
        });
        return next;
    };

    /** A checked load for a request made against `revision`; an ApiError 409 when the config changed. */
    const current = async (revision: string): Promise<Snapshot> => {
        let s: Snapshot;
        try {
            s = await load();
        } catch (e) {
            throw new ApiError(409, `${CHANGED} (${describe(e)})`);
        }
        if (s.revision !== revision) throw new ApiError(409, CHANGED);
        return s;
    };

    const changed = (message = CHANGED): SaveResult => ({ ok: false, reason: "changed", message });

    async function commitSave(req: SaveRequest): Promise<SaveResult> {
        // 1. a symlinked config is the user's to save
        const { selected } = await findConfigFile(cwd, configFile);
        const target = selected ?? resolve(cwd, CONFIG_FILES[0]);
        if (await isSymlink(target))
            return {
                ok: false,
                reason: "invalid",
                message: "the config file is a symlink; save it by hand",
            };
        // 2. the file and the text are what the user saw
        let s: Snapshot;
        try {
            s = await current(req.revision);
        } catch (e) {
            if (e instanceof ApiError) return changed(e.message);
            throw e;
        }
        if (s.target !== target) return changed();
        if (wantsCustom(req.custom) && s.config.customDir === undefined)
            return { ok: false, reason: "invalid", message: NO_CUSTOM_DIR };
        if (tunedText(s, req) !== req.text) return changed();
        // 3. stage
        const dir = dirname(target);
        const temp = join(dir, `.${basename(target)}.${randomBytes(6).toString("hex")}.tmp`);
        let staged = false;
        let backup: string | null = null;
        let committed = false;
        try {
            if (!(await writeNew(temp, req.text)))
                throw new Error(`cannot stage the config: ${temp} already exists`);
            staged = true;
            // 4. back up the bytes the revision covered
            if (s.bytes !== null) backup = await writeBackup(target, s.bytes);
            // 5. a last look
            await hooks.beforeCommit?.();
            let again: Snapshot | undefined;
            try {
                again = await load();
            } catch {
                again = undefined;
            }
            if (again === undefined || again.revision !== req.revision || again.target !== target)
                return changed();
            let mode: number;
            try {
                const st = await lstat(target);
                if (st.isSymbolicLink()) return changed();
                mode = st.mode & 0o7777;
            } catch (e) {
                if (errno(e) !== "ENOENT" || s.path !== null) return changed();
                mode = newFileMode();
            }
            await chmod(temp, mode);
            // 6. commit
            if (s.path !== null) {
                await rename(temp, target);
                committed = true;
            } else {
                try {
                    await link(temp, target);
                } catch (e) {
                    if (errno(e) === "EEXIST") return changed();
                    throw e;
                }
                committed = true;
                await remove(temp).catch(() => undefined);
            }
        } finally {
            if (!committed) {
                if (staged) await remove(temp).catch(() => undefined);
                await remove(backup).catch(() => undefined);
            }
        }
        // the new revision, only when the file read back is the text just written (not a later writer's)
        let revision: string | null = null;
        try {
            await hooks.afterCommit?.();
            const back = await load();
            if (back.target === target && back.bytes?.equals(Buffer.from(req.text, "utf8")))
                revision = back.revision;
        } catch {
            revision = null;
        }
        return { ok: true, path: target, backup, revision };
    }

    let saving: Promise<unknown> = Promise.resolve();

    /** The last load's view, when `revision` (the page's) is its revision or not given; else an ApiError 409. */
    const loadedFor = (revision: string | undefined): View => {
        const v = view;
        // the packs (and custom folder) are the last load's: a page from before it must reload
        if (revision !== undefined && revision !== v.state.revision)
            throw new ApiError(
                409,
                "the project's config was loaded again (it changed, or another tab reloaded): reload this page",
            );
        return v;
    };

    return {
        async initial(): Promise<TuneInitial> {
            const state = await load();
            view = { state, opened: new Map() };
            const { config, path } = state;
            return {
                payload: tunePayload(config),
                custom: config.icons?.custom ?? [],
                customDir: config.customDir ?? null,
                overrides: config.overrides,
                idPrefix: config.out.idPrefix,
                targets: config.out.targets ?? ["svg"],
                file:
                    path === null
                        ? null
                        : {
                              name: relative(cwd, path),
                              format: formatOf(state),
                              revision: state.revision,
                          },
                canSave: true,
                generator: `pen-icons@${PACKAGE_VERSION}`,
            };
        },

        async packs(revision?: string): Promise<PackInfo[]> {
            const v = loadedFor(revision);
            const out: PackInfo[] = [];
            const ids = PACK_IDS.filter(
                (id) => id !== "custom" || v.state.config.customDir !== undefined,
            );
            for (const id of ids) {
                let p: Pack | undefined;
                try {
                    p = await pack(v, id);
                    out.push({
                        id,
                        version: p.version,
                        license: p.license,
                        names: await p.list(),
                        error: null,
                    });
                } catch (e) {
                    out.push({
                        id,
                        version: p?.version ?? null,
                        license: p?.license ?? null,
                        names: [],
                        error: describe(e),
                    });
                }
            }
            return out;
        },

        async sets(revision?: string): Promise<IconSet[]> {
            const v = loadedFor(revision);
            const icons: IconSet["icons"] = [];
            const lists = v.state.config.icons ?? {};
            for (const id of PACK_IDS) {
                const list = lists[id];
                if (list === undefined) continue;
                let names: readonly string[] = [];
                if (list !== "*") names = list;
                else {
                    try {
                        names = await (await pack(v, id)).list();
                    } catch {
                        // a pack that cannot be listed contributes nothing
                    }
                }
                for (const name of names) icons.push({ pack: id, name });
            }
            return [{ id: "config", label: "This config", icons }];
        },

        async svg(id: PackId, name: string, revision?: string): Promise<string> {
            return (await pack(loadedFor(revision), id)).read(name);
        },

        async configText(req: ConfigTextRequest): Promise<ConfigText> {
            const s = await current(req.revision);
            if (wantsCustom(req.custom) && s.config.customDir === undefined)
                throw new ApiError(400, NO_CUSTOM_DIR);
            const old = s.bytes === null ? null : s.bytes.toString("utf8");
            return {
                text: tunedText(s, req),
                old,
                replaces: old !== null && old !== configSource(s.config, formatOf(s)),
            };
        },

        save(req: SaveRequest): Promise<SaveResult> {
            const run = saving.then(() => commitSave(req));
            saving = run.catch(() => undefined);
            return run;
        },
    };
}
