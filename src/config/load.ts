// Finding and loading a config file (Node): evaluated in a fresh worker, then resolved and hashed.

import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { ConfigError } from "./errors.js";
import type { WorkerReply } from "./load-worker.js";
import { canonicalJson, type ResolvedConfig, resolveConfig } from "./schema.js";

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
}

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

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

/**
 * The default export of a config module, evaluated in a new worker (so its own module cache is new).
 * Rejects with a ConfigError at the key path when the export is not plain data there.
 */
function evaluate(file: string, timeoutMs: number): Promise<unknown> {
    return new Promise((done, fail) => {
        const worker = new Worker(WORKER, { workerData: file });
        let settled = false;
        const finish = (f: () => void): void => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            void worker.terminate();
            f();
        };
        const timer = setTimeout(
            () =>
                finish(() =>
                    fail(new Error(`it did not finish evaluating within ${timeoutMs / 1000} s`)),
                ),
            timeoutMs,
        );
        worker.once("message", (reply: WorkerReply) =>
            finish(() => {
                if (reply.ok) done(reply.value);
                else if (reply.path !== undefined) fail(new ConfigError(reply.path, reply.error));
                else fail(new Error(reply.error));
            }),
        );
        worker.once("error", (e) => finish(() => fail(e)));
        worker.once("exit", (code) =>
            finish(() =>
                fail(new Error(`the loader stopped (exit code ${code}) without a result`)),
            ),
        );
    });
}

async function read(file: string, timeoutMs: number): Promise<unknown> {
    if (extname(file) === ".json") return JSON.parse(await readFile(file, "utf8"));
    return evaluate(file, timeoutMs);
}

export interface LoadOptions {
    /** How long a `.ts`/`.mjs`/`.js` config may take to evaluate, in ms (1 to 2^31-1); default CONFIG_TIMEOUT_MS. */
    timeoutMs?: number;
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
    let path: string | undefined;
    if (file !== undefined) {
        path = resolve(cwd, file);
        if (!(await isFile(path))) throw new ConfigError("", `config file ${path} not found`);
    } else {
        for (const name of CONFIG_FILES) {
            const candidate = resolve(cwd, name);
            if (await isFile(candidate)) {
                path = candidate;
                break;
            }
        }
        if (path === undefined)
            throw new ConfigError(
                "",
                `no config file in ${resolve(cwd)} (looked for ${CONFIG_FILES.join(", ")})`,
            );
    }
    let config: ResolvedConfig;
    try {
        let raw: unknown;
        try {
            raw = await read(path, timeoutMs);
        } catch (e) {
            if (e instanceof ConfigError) throw e;
            throw new ConfigError("", `cannot load ${path}: ${describe(e)}`);
        }
        config = resolveConfig(raw);
    } catch (e) {
        // every config error names the file, keeping its key path ("" for the whole config)
        if (e instanceof ConfigError && !e.reason.startsWith(`cannot load ${path}:`))
            throw new ConfigError(
                e.path,
                e.path === "" ? `${path}: ${e.reason}` : `${e.reason} (in ${path})`,
            );
        throw e;
    }
    return { config, path, baseDir: dirname(path), hash: configHash(config) };
}

/** SHA-256 hex of the canonical JSON of every field that changes output; unset `sizes` and `customDir` are null. */
export function configHash(c: ResolvedConfig): string {
    const fields = {
        style: c.style.name,
        settings: c.style.settings,
        seed: c.seed,
        sizes: c.sizes ?? null,
        icons: c.icons,
        overrides: c.overrides,
        idPrefix: c.out.idPrefix,
        targets: c.out.targets,
        customDir: c.customDir ?? null,
    };
    return createHash("sha256").update(canonicalJson(fields)).digest("hex");
}
