// Finding and loading a config file (Node): evaluated in a fresh worker, then resolved and hashed.

import { createHash } from "node:crypto";
import { statSync } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { MessageChannel, Worker } from "node:worker_threads";
import { configRealPath, localDependency } from "./dependency.js";
import { ConfigError } from "./errors.js";
import { workerExecArgv } from "./exec-argv.js";
import type { WorkerInput, WorkerMessage, WorkerReply } from "./load-worker.js";
import { isPlainRecord } from "./plain.js";
import { canonicalJson, DEFAULT_TYPES, type ResolvedConfig, resolveConfig } from "./schema.js";

export const CONFIG_FILES = [
    "pen-icons.config.ts",
    "pen-icons.config.mjs",
    "pen-icons.config.js",
    "pen-icons.config.json",
] as const;

export interface LoadedConfig {
    config: ResolvedConfig;
    /** The config file's absolute path. */
    path: string;
    /** Its directory: `out.dir`, `custom.dir` and pack lookup are relative to it. */
    baseDir: string;
    /** SHA-256 hex over every field that changes output. */
    hash: string;
    /** The local files (absolute, outside node_modules) the config file imported, sorted. */
    dependencies: string[];
    /** One-line notes for whoever writes the declaration file (each printed once). */
    notes: string[];
}

/** A config for the bundler plugins: a loaded config file, or the defaults when there is none. */
export interface PluginConfig {
    config: ResolvedConfig;
    /** The config file's absolute path; undefined when there is none and the defaults apply. */
    path: string | undefined;
    baseDir: string;
    hash: string;
    dependencies: string[];
    notes: string[];
}

/** Which config file a load would use, found without evaluating anything. */
export interface ConfigDiscovery {
    /** The file named, resolved (even when absent), or the first of CONFIG_FILES present. */
    selected: string | undefined;
    /** Every candidate ranked above `selected` (all of them when none is present): creating one changes the config. */
    missing: string[];
}

/** The note when a config does not set `types` and the default declaration would sit inside `out.dir`. */
export const DEFAULT_TYPES_INSIDE_OUT_NOTE = `no declaration: the default ${DEFAULT_TYPES} is inside out.dir; set types to write one`;

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function isFileSync(path: string): boolean {
    try {
        return statSync(path).isFile();
    } catch {
        return false;
    }
}

async function isFile(path: string): Promise<boolean> {
    try {
        return (await stat(path)).isFile();
    } catch {
        return false;
    }
}

// the worker beside this module: `.ts` when run from source (Bun), `.js` when built
const WORKER = fileURLToPath(
    new URL(
        import.meta.url.endsWith(".ts") ? "./load-worker.ts" : "./load-worker.js",
        import.meta.url,
    ),
);

/** How long a config module may take to evaluate before the load fails. */
export const CONFIG_TIMEOUT_MS = 30_000;
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

type Evaluated = { dependencies: string[] } & (
    | { ok: true; value: unknown }
    /** `path` is set when the export loaded but is not plain data there. */
    | { ok: false; error: string; path?: string }
);

/** How long to wait for Node's hooks thread to deliver what it resolved once the config has loaded. */
const HOOKS_FLUSH_MS = 2_000;

/**
 * The default export of a config module, evaluated in a new worker (so its own module cache is new), with the local
 * files it reached, also when it fails.
 */
function evaluate(file: string, timeoutMs: number): Promise<Evaluated> {
    return new Promise((done) => {
        // Node's hooks thread (module.register) posts resolved URLs here directly; the worker closes its end when
        // it tracks ES modules another way
        const { port1: hooks, port2: hooksPort } = new MessageChannel();
        const workerData: WorkerInput = { file, hooksPort };
        const worker = new Worker(WORKER, {
            workerData,
            transferList: [hooksPort],
            execArgv: workerExecArgv(),
        });
        const config = configRealPath(file);
        const dependencies = new Set<string>();
        const add = (path: string | undefined): void => {
            if (path !== undefined && !settled) dependencies.add(path);
        };
        let settled = false;
        let hooksClosed = false;
        let flushed: (() => void) | undefined;
        hooks.on("message", (message: unknown) => {
            if (typeof message === "string") add(localDependency(message, config));
            else flushed?.();
        });
        hooks.once("close", () => {
            hooksClosed = true;
            flushed?.();
        });
        const finish = (result: WorkerReply): void => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            hooks.close();
            void worker.terminate();
            done({ ...result, dependencies: [...dependencies].sort(byCodeUnit) });
        };
        /** Every URL the hooks thread posted before this is delivered (a port keeps order); then `then`. */
        const afterHooks = (then: () => void): void => {
            if (hooksClosed) return then();
            const guard = setTimeout(then, HOOKS_FLUSH_MS);
            flushed = () => {
                clearTimeout(guard);
                then();
            };
            hooks.postMessage(0);
        };
        const timer = setTimeout(
            () =>
                finish({
                    ok: false,
                    error: `it did not finish evaluating within ${timeoutMs / 1000} s`,
                }),
            timeoutMs,
        );
        // the worker may exit by itself after replying, while the hooks are flushed: its reply stands
        let reply: WorkerReply | undefined;
        worker.on("message", (message: WorkerMessage) => {
            if ("dependency" in message) add(message.dependency);
            else if (reply === undefined) {
                reply = message;
                afterHooks(() => finish(message));
            }
        });
        worker.once("error", (e) => finish(reply ?? { ok: false, error: describe(e) }));
        worker.once("exit", (code) =>
            finish(
                reply ?? {
                    ok: false,
                    error: `the loader stopped (exit code ${code}) without a result`,
                },
            ),
        );
    });
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export interface LoadOptions {
    /** How long a `.ts`/`.mjs`/`.js` config may take to evaluate, in ms (1 to 2^31-1); default CONFIG_TIMEOUT_MS. */
    timeoutMs?: number;
}

/** The config file a load would use: `file` resolved against `root`, or the first of CONFIG_FILES in `root`. */
export async function findConfigFile(root: string, file?: string): Promise<ConfigDiscovery> {
    return findConfigFileSync(root, file);
}

/** findConfigFile, synchronously. */
export function findConfigFileSync(root: string, file?: string): ConfigDiscovery {
    if (file !== undefined) return { selected: resolve(root, file), missing: [] };
    const missing: string[] = [];
    for (const name of CONFIG_FILES) {
        const candidate = resolve(root, name);
        if (isFileSync(candidate)) return { selected: candidate, missing };
        missing.push(candidate);
    }
    return { selected: undefined, missing };
}

const isWithin = (inner: string, outer: string): boolean =>
    inner === outer || inner.startsWith(outer.endsWith(sep) ? outer : outer + sep);

/** `path` with its longest existing ancestor's symlinks resolved (the rest may not exist yet). */
async function realLocation(path: string): Promise<string> {
    let rest = "";
    for (let dir = path; ; dir = dirname(dir)) {
        try {
            return join(await realpath(dir), rest);
        } catch {
            if (dirname(dir) === dir) return path;
            rest = join(basename(dir), rest);
        }
    }
}

/** Whether either path is inside the other (or they are one), ignoring case. */
const overlap = (a: string, b: string): boolean => {
    const [x, y] = [a.toLowerCase(), b.toLowerCase()];
    return isWithin(x, y) || isWithin(y, x);
};

/**
 * The config with `types` checked against its directory: inside it, and apart from `out.dir` (compared ignoring
 * case, as written and with symlinks resolved). A default `types` that would overlap `out.dir` becomes null, with a
 * note.
 */
async function placeDeclaration(
    config: ResolvedConfig,
    baseDir: string,
    typesSet: boolean,
    notes: string[],
): Promise<ResolvedConfig> {
    if (config.types === null) return config;
    const declaration = resolve(baseDir, config.types);
    const rel = relative(baseDir, declaration);
    if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))
        throw new ConfigError("types", "must be a file inside the config file's directory");
    if (config.out.dir !== undefined) {
        const out = resolve(baseDir, config.out.dir);
        if (
            overlap(declaration, out) ||
            overlap(await realLocation(declaration), await realLocation(out))
        ) {
            if (!typesSet) {
                notes.push(DEFAULT_TYPES_INSIDE_OUT_NOTE);
                return { ...config, types: null };
            }
            throw new ConfigError(
                "types",
                `must not overlap out.dir (${config.out.dir}): generate owns that folder`,
            );
        }
    }
    return config;
}

/** A ConfigError naming the config file `path`, keeping its key path ("" for the whole config). */
function namingFile(e: ConfigError, path: string, dependencies: readonly string[]): ConfigError {
    const reason = e.reason.startsWith(`cannot load ${path}:`)
        ? e.reason
        : e.path === ""
          ? `${path}: ${e.reason}`
          : `${e.reason} (in ${path})`;
    return new ConfigError(e.path, reason, dependencies);
}

/** `f()`, with a ConfigError it throws naming the config file `path` (a check made after loading). */
export function inConfigFile<T>(path: string, f: () => T): T {
    try {
        return f();
    } catch (e) {
        if (e instanceof ConfigError) throw namingFile(e, path, e.dependencies);
        throw e;
    }
}

/** The config at `file` (relative to `cwd`), or the first of CONFIG_FILES in `cwd`. */
export async function loadConfig(
    cwd: string,
    file?: string,
    opts: LoadOptions = {},
): Promise<LoadedConfig> {
    const timeoutMs: unknown = opts.timeoutMs === undefined ? CONFIG_TIMEOUT_MS : opts.timeoutMs;
    // setTimeout runs anything outside 1..2^31-1 ms after 1 ms
    if (
        typeof timeoutMs !== "number" ||
        !Number.isInteger(timeoutMs) ||
        timeoutMs < 1 ||
        timeoutMs > MAX_TIMEOUT_MS
    )
        throw new RangeError(`timeoutMs must be an integer from 1 to ${MAX_TIMEOUT_MS}`);
    const { selected: path } = await findConfigFile(cwd, file);
    if (path === undefined)
        throw new ConfigError(
            "",
            `no config file in ${resolve(cwd)} (looked for ${CONFIG_FILES.join(", ")})`,
        );
    if (!(await isFile(path))) throw new ConfigError("", `config file ${path} not found`);
    const baseDir = dirname(path);
    let config: ResolvedConfig;
    let dependencies: string[] = [];
    const notes: string[] = [];
    try {
        let raw: unknown;
        if (extname(path) === ".json") {
            try {
                raw = JSON.parse(await readFile(path, "utf8"));
            } catch (e) {
                throw new ConfigError("", `cannot load ${path}: ${describe(e)}`);
            }
        } else {
            const evaluated = await evaluate(path, timeoutMs);
            dependencies = evaluated.dependencies;
            if (!evaluated.ok) {
                if (evaluated.path !== undefined)
                    throw new ConfigError(evaluated.path, evaluated.error);
                throw new ConfigError("", `cannot load ${path}: ${evaluated.error}`);
            }
            raw = evaluated.value;
        }
        config = resolveConfig(raw);
        // resolveConfig accepted it, so it is a plain object
        const typesSet = isPlainRecord(raw) && Object.hasOwn(raw, "types");
        config = await placeDeclaration(config, baseDir, typesSet, notes);
    } catch (e) {
        // every config error names the file, keeping its key path ("" for the whole config)
        if (!(e instanceof ConfigError)) throw e;
        throw namingFile(e, path, dependencies);
    }
    return { config, path, baseDir, hash: configHash(config), dependencies, notes };
}

/**
 * The config the plugins use: `file` (relative to `root`) exactly as loadConfig loads it; without `file`, the first of
 * CONFIG_FILES in `root`, or else the defaults based in `root`.
 */
export async function loadPluginConfig(
    root: string,
    file?: string,
    opts: LoadOptions = {},
): Promise<PluginConfig> {
    if (file !== undefined) return loadConfig(root, file, opts);
    const { selected } = await findConfigFile(root);
    if (selected !== undefined) return loadConfig(root, selected, opts);
    const config = resolveConfig({});
    return {
        config,
        path: undefined,
        baseDir: resolve(root),
        hash: configHash(config),
        dependencies: [],
        notes: [],
    };
}

/** The declaration file's absolute path; undefined for `types: false` (or a default that would sit in out.dir). */
export function declarationPath(c: PluginConfig): string | undefined {
    return c.config.types === null ? undefined : resolve(c.baseDir, c.config.types);
}

/**
 * SHA-256 hex of the canonical JSON of every field that changes output; unset `sizes`, `customDir`, `icons` and
 * `out.targets` are null. `out.dir` and `types` are not hashed.
 */
export function configHash(c: ResolvedConfig): string {
    const fields = {
        style: c.style.name,
        settings: c.style.settings,
        seed: c.seed,
        sizes: c.sizes ?? null,
        icons: c.icons ?? null,
        overrides: c.overrides,
        idPrefix: c.out.idPrefix,
        targets: c.out.targets ?? null,
        customDir: c.customDir ?? null,
    };
    return createHash("sha256").update(canonicalJson(fields)).digest("hex");
}
