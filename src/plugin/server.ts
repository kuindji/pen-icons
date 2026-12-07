// The icon server every bundler adapter runs on (Node): it loads the config, opens packs on demand, draws icons with
// plan 1's drawIcon and keeps the served modules in memory, checking on each load that nothing they came from changed.

import { realpath, stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { ConfigError } from "../config/errors.js";
import {
    type ConfigDiscovery,
    findConfigFile,
    inConfigFile,
    loadPluginConfig,
    type PluginConfig,
} from "../config/load.js";
import { type IconLists, requireIcons } from "../config/schema.js";
import { type DrawnIcon, drawIcon } from "../draw.js";
import { noticeText, type OutputContext } from "../generate/outputs.js";
import { drawRequestFor } from "../generate/request.js";
import {
    checkConfiguredIcons,
    failureLine,
    inSource,
    openConfiguredPacks,
} from "../generate/run.js";
import { npmPackage, openPack, type Pack } from "../packs/index.js";
import { PACK_IDS, type PackId } from "../packs/ids.js";
import {
    barrelModule,
    iconModule,
    licenceComment,
    markupFor,
    type ModuleFormat,
    svgAsset,
    svgModule,
} from "./modules.js";
import { type ComponentTarget, moduleKey, type ParsedImport } from "./specifier.js";

export interface IconServerOptions {
    /** The bundler's root: the config is looked up here. */
    root: string;
    /** A config file, relative to `root`. */
    config?: string;
    /** Where the one-line notes go; default console.warn. */
    log?: (line: string) => void;
    /**
     * Check on each load that the config, the custom SVGs and the custom folder's listing are unchanged (default
     * true). `false` keeps the config, packs and drawings the server first saw: the synchronous hosts' snapshot.
     */
    revalidate?: boolean;
    /** Reads an icon's SVG; default `pack.read(name)`. For tests. */
    read?: (pack: Pack, name: string) => Promise<string>;
}

/**
 * The paths a served module depends on (absolute). `dirs` are watched for their listing; `missing` are paths whose
 * appearance would change the result.
 */
export interface WatchInputs {
    files: string[];
    dirs: string[];
    missing: string[];
}

/** A served module, or (for `svg` with `url`) the asset whose URL the adapter's module exports. */
export type Served =
    | { code: string; watch: WatchInputs }
    | { asset: { name: string; source: string; licence: string }; watch: WatchInputs };

/** An import that cannot be served; the message starts with the specifier. */
export class IconLoadError extends Error {
    readonly specifier: string;
    /** The inputs of the failed module, so an adapter can rebuild once they are fixed. */
    readonly watch: WatchInputs;

    constructor(specifier: string, reason: string, watch: WatchInputs) {
        super(`${specifier}: ${reason}`);
        this.name = "IconLoadError";
        this.specifier = specifier;
        this.watch = watch;
    }
}

export interface IconServer {
    /** The module for an import of ours; rejects with an IconLoadError. */
    load(specifier: string, parsed: ParsedImport, format: ModuleFormat): Promise<Served>;
    /** A file the bundler saw change: the config (reloaded), a custom SVG (its modules dropped), or neither. */
    fileChanged(path: string): "config" | "icon" | "none";
    /** The licence notice for these packs; undefined for none. */
    noticeFor(packs: readonly PackId[]): Promise<string | undefined>;
    /** The config in use; rejects with its ConfigError. */
    config(): Promise<PluginConfig>;
}

const SITE = "https://pen-icons.bearingkind.com";

// one line per process, however many servers
let noConfigLogged = false;

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Which file is at `path` and its last change; "absent" when there is none. */
async function stampOf(path: string): Promise<string> {
    try {
        const s = await stat(path, { bigint: true });
        return `${s.dev}:${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`;
    } catch {
        return "absent";
    }
}

/** Watch inputs with every list de-duplicated. */
function mergeWatch(...parts: Partial<WatchInputs>[]): WatchInputs {
    const files = new Set<string>();
    const dirs = new Set<string>();
    const missing = new Set<string>();
    for (const p of parts) {
        for (const f of p.files ?? []) files.add(f);
        for (const d of p.dirs ?? []) dirs.add(d);
        for (const m of p.missing ?? []) missing.add(m);
    }
    return { files: [...files], dirs: [...dirs], missing: [...missing] };
}

/**
 * Where Node looks for package `pkg` from `baseDir`: each `node_modules/<pkg>/package.json` up to the one that
 * resolves (that one, and its real path, in `files`; those before it in `missing`).
 */
async function npmLookup(pkg: string, baseDir: string): Promise<WatchInputs> {
    const missing: string[] = [];
    for (let dir = resolve(baseDir); ; dir = dirname(dir)) {
        if (basename(dir) !== "node_modules") {
            const candidate = join(dir, "node_modules", pkg, "package.json");
            if ((await stampOf(candidate)) !== "absent") {
                const real = await realpath(candidate).catch(() => candidate);
                return mergeWatch({ files: [candidate, real], missing });
            }
            missing.push(candidate);
        }
        if (dirname(dir) === dir) return { files: [], dirs: [], missing };
    }
}

/** A module that cannot be served: the reason (without the specifier) and its inputs. */
class Unservable extends Error {
    readonly watch: WatchInputs;

    constructor(reason: string, watch: WatchInputs) {
        super(reason);
        this.watch = watch;
    }
}

interface ConfigState {
    result: { ok: true; config: PluginConfig } | { ok: false; error: Error };
    discovery: ConfigDiscovery;
    /** The selected config file and its dependencies, with their stamps when loaded. */
    stamps: Map<string, string>;
    /** What the config depends on: the file used, its dependencies, the candidates above it. */
    watch: WatchInputs;
}

interface DrawnEntry {
    icon: DrawnIcon;
    licence: string;
    /** The SVG drawn and its stamp when it was read. */
    source: string;
    stamp: string;
    watch: WatchInputs;
    /** Served modules by format and module key. */
    modules: Map<string, Served>;
}

interface IconEntry {
    state: ConfigState;
    drawn: Promise<DrawnEntry>;
}

interface BarrelEntry {
    state: ConfigState;
    served: Served;
    /** The custom folder and its stamp, when `icons` lists `custom: "*"`. */
    listing: { dir: string; stamp: string } | undefined;
}

export function createIconServer(opts: IconServerOptions): IconServer {
    const root = resolve(opts.root);
    const log = opts.log ?? ((line: string) => console.warn(line));
    const revalidate = opts.revalidate ?? true;
    const read = opts.read ?? ((pack: Pack, name: string) => pack.read(name));

    // every cache below belongs to `state`: a reload replaces it and clears them, and a load that started under an
    // older state never stores what it drew
    let state: ConfigState | undefined;
    const packs = new Map<PackId, Promise<Pack>>();
    const icons = new Map<string, IconEntry>();
    const barrels = new Map<string, BarrelEntry>();
    let queue: Promise<unknown> = Promise.resolve();

    function reset(): void {
        state = undefined;
        packs.clear();
        icons.clear();
        barrels.clear();
    }

    async function loadState(): Promise<ConfigState> {
        const discovery = await findConfigFile(root, opts.config);
        const stamps = new Map<string, string>();
        if (discovery.selected !== undefined)
            stamps.set(discovery.selected, await stampOf(discovery.selected));
        let result: ConfigState["result"];
        let dependencies: readonly string[] = [];
        try {
            const config = await loadPluginConfig(root, opts.config);
            dependencies = config.dependencies;
            result = { ok: true, config };
        } catch (e) {
            if (e instanceof ConfigError) dependencies = e.dependencies;
            result = { ok: false, error: e instanceof Error ? e : new Error(describe(e)) };
        }
        for (const dep of dependencies) stamps.set(dep, await stampOf(dep));
        const selected = discovery.selected;
        const present = selected !== undefined && stamps.get(selected) !== "absent";
        const watch = mergeWatch({
            files: [...(present ? [selected] : []), ...dependencies],
            missing: [
                ...discovery.missing,
                ...(selected !== undefined && !present ? [selected] : []),
            ],
        });
        return { result, discovery, stamps, watch };
    }

    async function stale(st: ConfigState): Promise<boolean> {
        const now = await findConfigFile(root, opts.config);
        if (now.selected !== st.discovery.selected) return true;
        for (const [path, stamp] of st.stamps) if ((await stampOf(path)) !== stamp) return true;
        return false;
    }

    /** The current config state, reloaded first when anything it came from changed. One check at a time. */
    function current(): Promise<ConfigState> {
        const run = async (): Promise<ConfigState> => {
            if (state !== undefined && (!revalidate || !(await stale(state)))) return state;
            reset();
            const next = await loadState();
            state = next;
            return next;
        };
        const next = queue.then(run, run);
        queue = next.catch(() => undefined);
        return next;
    }

    const configOf = (st: ConfigState): PluginConfig => {
        if (!st.result.ok) throw new Unservable(st.result.error.message, st.watch);
        return st.result.config;
    };

    function customDirOf(c: PluginConfig): string | undefined {
        return c.path === undefined || c.config.customDir === undefined
            ? undefined
            : resolve(c.baseDir, c.config.customDir);
    }

    async function packFor(st: ConfigState, id: PackId): Promise<Pack> {
        const c = configOf(st);
        let opened = st === state ? packs.get(id) : undefined;
        if (opened === undefined) {
            const customDir = customDirOf(c);
            if (id === "custom" && customDir === undefined)
                throw new Error("custom icons need a config with custom.dir");
            opened = openPack(
                id,
                customDir === undefined
                    ? { baseDir: c.baseDir }
                    : { baseDir: c.baseDir, customDir },
            );
            const entry = opened;
            if (st === state) packs.set(id, entry);
            entry.catch(() => {
                if (packs.get(id) === entry) packs.delete(id);
            });
        }
        return opened;
    }

    /** The lookup chain of a pack's npm package (nothing for custom). */
    const lookupOf = async (c: PluginConfig, id: PackId): Promise<WatchInputs> => {
        const pkg = npmPackage(id);
        return pkg === null ? mergeWatch() : npmLookup(pkg, c.baseDir);
    };

    async function drawFresh(st: ConfigState, id: PackId, name: string): Promise<DrawnEntry> {
        const c = configOf(st);
        let watch = mergeWatch(st.watch, await lookupOf(c, id));
        let pack: Pack;
        try {
            pack = await packFor(st, id);
        } catch (e) {
            const customDir = customDirOf(c);
            if (id === "custom" && customDir !== undefined)
                watch = mergeWatch(watch, { missing: [join(customDir, `${name}.svg`)] });
            throw new Unservable(describe(e), watch);
        }
        const source = pack.file(name);
        const stamp = await stampOf(source);
        watch = mergeWatch(watch, stamp === "absent" ? { missing: [source] } : { files: [source] });
        let svg: string;
        try {
            svg = await read(pack, name);
        } catch (e) {
            throw new Unservable(describe(e), watch);
        }
        let icon: DrawnIcon;
        try {
            icon = drawIcon(drawRequestFor(c.config, id, name, svg));
        } catch (e) {
            throw new Unservable(inSource(pack, name, c.baseDir, describe(e)), watch);
        }
        const origin =
            pack.npm === null || pack.version === null || pack.license === null
                ? null
                : { npm: pack.npm, version: pack.version, spdx: pack.license.spdx };
        return {
            icon,
            licence: licenceComment(id, origin),
            source,
            stamp,
            watch,
            modules: new Map(),
        };
    }

    /** The drawing of one icon, shared by every target, query and format. */
    async function drawn(st: ConfigState, id: PackId, name: string): Promise<DrawnEntry> {
        const key = `${id}/${name}`;
        const cached = icons.get(key);
        if (cached !== undefined && cached.state === st) {
            try {
                const d = await cached.drawn;
                if (!revalidate || (await stampOf(d.source)) === d.stamp) return d;
            } catch {
                // a failure is not kept: draw again
            }
            if (icons.get(key) === cached) icons.delete(key);
        }
        const entry: IconEntry = { state: st, drawn: drawFresh(st, id, name) };
        if (st === state) icons.set(key, entry);
        entry.drawn.catch(() => {
            if (icons.get(key) === entry) icons.delete(key);
        });
        return entry.drawn;
    }

    function serveIcon(
        parsed: Exclude<ParsedImport, { kind: "barrel" }>,
        format: ModuleFormat,
        d: DrawnEntry,
    ): Served {
        const key = `${format}:${moduleKey(parsed)}`;
        const cached = d.modules.get(key);
        if (cached !== undefined) return cached;
        let served: Served;
        if (parsed.kind === "icon")
            served = {
                code: iconModule(d.icon, parsed.target, { format, licence: d.licence }),
                watch: d.watch,
            };
        else {
            const markup = markupFor(d.icon, parsed.size);
            served = parsed.url
                ? {
                      asset: {
                          name: `${parsed.pack}-${parsed.name}${parsed.size === undefined ? "" : `.${parsed.size}`}.svg`,
                          source: svgAsset(markup, d.licence),
                          licence: d.licence,
                      },
                      watch: d.watch,
                  }
                : { code: svgModule(markup, { format, licence: d.licence }), watch: d.watch };
        }
        d.modules.set(key, served);
        return served;
    }

    async function barrel(
        st: ConfigState,
        target: ComponentTarget,
        format: ModuleFormat,
    ): Promise<Served> {
        const key = `${format}:${target}`;
        const cached = barrels.get(key);
        if (
            cached !== undefined &&
            cached.state === st &&
            (!revalidate ||
                cached.listing === undefined ||
                (await stampOf(cached.listing.dir)) === cached.listing.stamp)
        )
            return cached.served;
        const c = configOf(st);
        const purpose = `the ${target} barrel`;
        let lists: IconLists;
        try {
            lists =
                c.path === undefined
                    ? requireIcons(c.config, purpose)
                    : inConfigFile(c.path, () => requireIcons(c.config, purpose));
        } catch (e) {
            const reason =
                c.path === undefined
                    ? `${describe(e)} (a config with icons is needed; there is no config file in ${root})`
                    : describe(e);
            throw new Unservable(reason, st.watch);
        }
        const customDir = customDirOf(c);
        const listing =
            lists.custom === "*" && customDir !== undefined
                ? { dir: customDir, stamp: await stampOf(customDir) }
                : undefined;
        const configured = await openConfiguredPacks(c.config, lists, c.baseDir);
        const dirs: string[] = listing === undefined ? [] : [listing.dir];
        const lookups: WatchInputs[] = [];
        for (const id of PACK_IDS) {
            if (lists[id] === undefined) continue;
            lookups.push(await lookupOf(c, id));
            const pack = configured.packs.get(id);
            if (id !== "custom" && lists[id] === "*" && pack !== undefined)
                dirs.push(dirname(pack.file("x")));
        }
        const watch = mergeWatch(st.watch, ...lookups, { dirs });
        const checks = checkConfiguredIcons(c.config, configured, {
            targets: undefined,
            components: true,
            strayOverrides: false,
        });
        const problems = [
            ...configured.failures.map(failureLine),
            ...[...checks.byIcon].map(([icon, why]) => `${icon}: ${why}`),
        ];
        if (problems.length > 0) throw new Unservable(problems.join("; "), watch);
        const served: Served = { code: barrelModule(target, configured.wanted, format), watch };
        if (st === state) barrels.set(key, { state: st, served, listing });
        return served;
    }

    return {
        async load(specifier, parsed, format) {
            try {
                const st = await current();
                const c = configOf(st);
                if (c.path === undefined && !noConfigLogged) {
                    noConfigLogged = true;
                    log(
                        `Pen Icons (${SITE}): no pen-icons.config.ts in ${root}; drawing with the default seed. A config with a seed of your own makes the set yours.`,
                    );
                }
                if (parsed.kind === "barrel") return await barrel(st, parsed.target, format);
                return serveIcon(parsed, format, await drawn(st, parsed.pack, parsed.name));
            } catch (e) {
                if (e instanceof Unservable) throw new IconLoadError(specifier, e.message, e.watch);
                throw e;
            }
        },

        fileChanged(path) {
            const st = state;
            if (st === undefined) return "none";
            const p = resolve(path);
            if (st.stamps.has(p) || st.discovery.missing.includes(p)) {
                reset();
                return "config";
            }
            if (!st.result.ok) return "none";
            const customDir = customDirOf(st.result.config);
            if (customDir === undefined || dirname(p) !== customDir || !p.endsWith(".svg"))
                return "none";
            let dropped = icons.delete(`custom/${basename(p, ".svg")}`);
            for (const [key, b] of barrels)
                if (b.listing !== undefined) dropped = barrels.delete(key) || dropped;
            return dropped ? "icon" : "none";
        },

        async noticeFor(ids) {
            if (ids.length === 0) return undefined;
            const st = await current();
            if (!st.result.ok) throw st.result.error;
            const entries: OutputContext["packs"] = {};
            for (const id of PACK_IDS) {
                if (!ids.includes(id)) continue;
                if (id === "custom") {
                    entries[id] = { version: null, license: null };
                    continue;
                }
                const pack = await packFor(st, id);
                entries[id] = { version: pack.version, license: pack.license };
            }
            return noticeText(entries);
        },

        async config() {
            const st = await current();
            if (!st.result.ok) throw st.result.error;
            return st.result.config;
        },
    };
}
