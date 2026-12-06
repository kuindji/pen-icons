// Runs in a fresh worker per config load: evaluates one config module and posts back its default export, and the
// local files it resolved on the way.

import { readFileSync, realpathSync } from "node:fs";
import * as nodeModule from "node:module";
import { dirname, extname, isAbsolute, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { MessageChannel, type MessagePort, parentPort, workerData } from "node:worker_threads";
import { createJiti } from "jiti";
import { ConfigError } from "./errors.js";
import { toPlainData } from "./plain.js";

export type WorkerReply =
    | { ok: true; value: unknown }
    /** `path` is set when the export loaded but is not plain data there. */
    | { ok: false; error: string; path?: string };

/** Each local file the config resolves, as it resolves it, then one reply. */
export type WorkerMessage = { dependency: string } | WorkerReply;

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * Under Node, jiti loads a CommonJS dependency (`.cjs`, or `.js` outside a `"type": "module"` package) with a
 * native `import()`, whose default is the whole `module.exports`; Bun, and TypeScript's and Babel's interop, give
 * `exports.default` when `module.exports` is marked `__esModule` (compiled TypeScript, Babel, esbuild, tsup). So
 * that a `.ts` config means the same on both, each module jiti transpiles gets a `jitiImport` that turns such a
 * module into a namespace like Bun's: `default` is `exports.default`, the other keys are copied from
 * `module.exports`, and it is frozen. (Bun has further special cases, e.g. for some bundled packages in
 * node_modules; those are not followed.) ES modules, and modules jiti transpiles itself, are untouched. (A config
 * that Node loads natively, `.mjs` or ESM `.js`, keeps Node's own semantics: jiti does not transform it.)
 */
const INTEROP_MODULE = "pen-icons:cjs-interop";

const isObjectLike = (v: unknown): v is object =>
    (typeof v === "object" && v !== null) || typeof v === "function";

/** The package type that governs a `.js` file: the nearest package.json's `type`. */
function packageType(file: string): string | undefined {
    for (let dir = dirname(file); ; dir = dirname(dir)) {
        try {
            const manifest: unknown = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
            return isObjectLike(manifest) && "type" in manifest && typeof manifest.type === "string"
                ? manifest.type
                : undefined;
        } catch {
            // no (readable) package.json here: look further up
        }
        if (dirname(dir) === dir) return undefined;
    }
}

/** Whether the module at a resolved URL is CommonJS, judged by the file Node loads (symlinks resolved). */
function isCommonJs(resolved: unknown): boolean {
    let file: string;
    try {
        file = realpathSync(
            fileURLToPath(resolved instanceof URL || typeof resolved === "string" ? resolved : ""),
        );
    } catch {
        return false;
    }
    const ext = extname(file);
    if (ext === ".cjs") return true;
    return ext === ".js" && packageType(file) !== "module";
}

/** One namespace per `module.exports`, so repeated imports of a module give the same object (as Bun does). */
const namespaces = new WeakMap<object, object>();

/** A frozen namespace snapshot of `module.exports` whose `default` is `exports.default`, as Bun builds it. */
function esModuleNamespace(exports: object): object {
    const known = namespaces.get(exports);
    if (known !== undefined) return known;
    const ns: Record<PropertyKey, unknown> = Object.create(null) as Record<PropertyKey, unknown>;
    for (const key of Object.getOwnPropertyNames(exports))
        if (key !== "default" && key !== "__esModule")
            Object.defineProperty(ns, key, { enumerable: true, value: Reflect.get(exports, key) });
    Object.defineProperty(ns, "default", {
        enumerable: true,
        value: Reflect.get(exports, "default"),
    });
    // read by the generated interop helpers: the namespace is used as it is
    Object.defineProperty(ns, "__esModule", { value: true });
    Object.defineProperty(ns, Symbol.toStringTag, { value: "Module" });
    Object.freeze(ns);
    namespaces.set(exports, ns);
    return ns;
}

type Importer = (id: string, opts?: unknown) => Promise<unknown>;
type Require = ((id: string) => unknown) & { resolve(id: string): unknown };

/** `load` (a module's jitiImport) with CommonJS marked `__esModule` seen as Bun sees it. */
const interop =
    (load: Importer, resolve: (id: string) => unknown): Importer =>
    async (id, opts) => {
        const m = await load(id, opts);
        if (!isObjectLike(m) || Reflect.get(m, Symbol.toStringTag) !== "Module") return m;
        let commonJs = false;
        try {
            commonJs = isCommonJs(resolve(id));
        } catch {
            // unresolvable here: leave it as loaded
        }
        // the namespace's own `default` (module.exports), not what jiti's proxy unwraps it to
        const exported: unknown = commonJs
            ? Object.getOwnPropertyDescriptor(m, "default")?.value
            : undefined;
        return isObjectLike(exported) && Reflect.get(exported, "__esModule") === true
            ? esModuleNamespace(exported)
            : m;
    };

/** Records what `resolve` makes of `id` (nothing when it cannot resolve it: loading then reports that). */
function recordResolution(resolve: (id: string) => unknown, id: string): void {
    try {
        record(resolve(id));
    } catch {
        // the load that follows fails with its own error
    }
}

/**
 * A transpiled module's `jitiImport` and `require`, each recording what it resolves before loading it, the import
 * also seeing CommonJS as Bun does (see interop).
 */
function transpiledModuleHooks(
    jitiImport: Importer,
    jitiESMResolve: (id: string) => unknown,
    require: Require,
): { jitiImport: Importer; require: Require } {
    const load = interop(jitiImport, jitiESMResolve);
    return {
        jitiImport: (id, opts) => {
            recordResolution(jitiESMResolve, id);
            return load(id, opts);
        },
        require: new Proxy(require, {
            apply(target, self, args: unknown[]) {
                const [id] = args;
                if (typeof id === "string") recordResolution((i) => target.resolve(i), id);
                return Reflect.apply(target, self, args);
            },
        }),
    };
}

// a block comment ends at its first `*/` (no backtracking past it)
const COMMENT_OR_SPACE = String.raw`(?:\s+|\/\/[^\n]*(?:\n|$)|\/\*[^*]*\*+(?:[^/*][^*]*\*+)*\/)*`;
// escapes include a line continuation (backslash, newline)
const STRING = String.raw`(?:"(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*')`;
/** An optional `#!` line, then directives (each ended by `;`, as the transform prints them) amid comments. */
const PROLOGUE = new RegExp(
    String.raw`^(?:#![^\n]*\n)?` +
        COMMENT_OR_SPACE +
        `(?:${STRING}${COMMENT_OR_SPACE};${COMMENT_OR_SPACE})*`,
);

/**
 * The transpiled module with `jitiImport` and `require` rebound right after its directive prologue, so the module
 * stays strict. The statement names only the wrapper's own parameters (`require`, `jitiImport`, `jitiESMResolve`),
 * which a module's top-level `let`/`const`/`class` cannot redeclare, so no binding of the module is read early.
 */
function withModuleHooks(code: string): string {
    const end = PROLOGUE.exec(code)?.[0].length ?? 0;
    return `${code.slice(0, end)}({jitiImport,require}=require(${JSON.stringify(INTEROP_MODULE)})(jitiImport,jitiESMResolve,require));${code.slice(end)}`;
}

// ---- the local files the config resolves ----
//
// Every file the config's evaluation resolves, by any way a config can load code, is posted as it is resolved (before
// it loads, so one that then fails still counts): jiti's own resolutions, through the hooks each transpiled module
// gets (above); native ES modules through a resolve hook (Node's `module.register`, run in its own thread, or a
// `Bun.plugin` `onResolve` under Bun, where Node's hooks do nothing); native CommonJS, `createRequire` included,
// through a wrapper around `Module._resolveFilename` (Node drops a module that throws from `require.cache`, so the
// cache cannot tell).

const port = parentPort;
const configFile: unknown = workerData;
const recorded = new Set<string>();
let ownFile: string | undefined;

/** Posts a resolved module (a path or file URL) once, when it is a local file other than the config itself. */
function record(resolved: unknown): void {
    let path: string;
    try {
        if (resolved instanceof URL) path = fileURLToPath(resolved);
        else if (typeof resolved !== "string") return;
        else path = resolved.startsWith("file:") ? fileURLToPath(resolved) : resolved;
        if (!isAbsolute(path)) return;
        path = realpathSync(path);
    } catch {
        return;
    }
    if (path === ownFile || recorded.has(path) || path.split(sep).includes("node_modules")) return;
    recorded.add(path);
    port?.postMessage({ dependency: path } satisfies WorkerMessage);
}

/** Runs in Node's module hooks thread: posts every `file:` URL resolved, and answers a flush with its token. */
const NODE_HOOKS = `let port;
export function initialize(data) {
    port = data.port;
    port.on("message", (token) => port.postMessage({ flushed: token }));
    port.unref();
}
export async function resolve(specifier, context, next) {
    const result = await next(specifier, context);
    if (result.url.startsWith("file:")) port.postMessage(result.url);
    return result;
}
`;

interface BunRuntime {
    plugin(plugin: {
        name: string;
        setup(build: {
            onResolve(
                options: { filter: RegExp },
                callback: (args: { path: string; importer: string }) => undefined,
            ): void;
        }): void;
    }): void;
    resolveSync(specifier: string, from: string): string;
}

/** Installs the ES module hook; resolves to a function that waits until every resolution so far is recorded. */
function trackNativeModules(): () => Promise<void> {
    const bun: unknown = Reflect.get(globalThis, "Bun");
    if (process.versions.bun !== undefined && isObjectLike(bun)) {
        const runtime = bun as BunRuntime;
        let inResolveSync = false;
        runtime.plugin({
            name: "pen-icons:config-dependencies",
            setup(build) {
                build.onResolve({ filter: /.*/ }, ({ path, importer }) => {
                    // resolveSync consults this plugin too
                    if (inResolveSync || importer === "") return undefined;
                    inResolveSync = true;
                    try {
                        recordResolution((id) => runtime.resolveSync(id, dirname(importer)), path);
                    } finally {
                        inResolveSync = false;
                    }
                    return undefined;
                });
            },
        });
        return async () => {};
    }
    const { port1, port2 }: { port1: MessagePort; port2: MessagePort } = new MessageChannel();
    try {
        nodeModule.register(`data:text/javascript,${encodeURIComponent(NODE_HOOKS)}`, {
            data: { port: port2 },
            transferList: [port2],
        });
    } catch {
        return async () => {};
    }
    let flushed: (() => void) | undefined;
    port1.on("message", (message: unknown) => {
        if (typeof message === "string") record(message);
        else flushed?.();
    });
    port1.unref();
    // the hooks thread posts each URL before its resolution returns, and a port delivers in order: once the flush
    // comes back, every resolution before it has been recorded
    return () =>
        new Promise((done) => {
            flushed = () => {
                port1.unref();
                done();
            };
            port1.ref();
            port1.postMessage(0);
        });
}

type ResolveFilename = (this: unknown, ...args: unknown[]) => unknown;

/** Wraps `Module._resolveFilename`, which every CommonJS `require` (also from `createRequire`) goes through. */
function trackCommonJs(): void {
    const Module: unknown = Reflect.get(nodeModule, "Module") ?? nodeModule.default;
    if (!isObjectLike(Module)) return;
    const original: unknown = Reflect.get(Module, "_resolveFilename");
    if (typeof original !== "function") return;
    const resolveFilename = original as ResolveFilename;
    const wrapped: ResolveFilename = function (this: unknown, ...args) {
        const resolved = Reflect.apply(resolveFilename, this, args);
        record(resolved);
        return resolved;
    };
    Reflect.set(Module, "_resolveFilename", wrapped);
}

async function run(file: string): Promise<WorkerReply> {
    try {
        ownFile = realpathSync(file);
    } catch {
        ownFile = file;
    }
    const flush = trackNativeModules();
    trackCommonJs();
    let mod: unknown;
    try {
        const options = { fsCache: false, moduleCache: false };
        // jiti's own transform, with each transpiled module's imports unwrapped the way Bun and
        // TypeScript do it (see interop) and recorded
        const base = createJiti(import.meta.url, options);
        const jiti = createJiti(import.meta.url, {
            ...options,
            transform: (opts) => ({ code: withModuleHooks(base.transform(opts)) }),
            virtualModules: { [INTEROP_MODULE]: transpiledModuleHooks },
        });
        mod = await jiti.import(file);
    } catch (e) {
        await flush();
        return { ok: false, error: describe(e) };
    }
    await flush();
    if (typeof mod !== "object" || mod === null || !("default" in mod))
        return { ok: false, error: "it has no default export" };
    // copied here, before structured cloning would turn a Map or a class instance into something
    // else; the checked copy is what is posted
    try {
        return { ok: true, value: toPlainData(mod.default) };
    } catch (e) {
        if (e instanceof ConfigError) return { ok: false, error: e.reason, path: e.path };
        return { ok: false, error: `its default export cannot be read: ${describe(e)}` };
    }
}

if (port !== null && typeof configFile === "string") {
    const reply = await run(configFile);
    try {
        port.postMessage(reply);
    } catch (e) {
        port.postMessage({
            ok: false,
            error: `its default export cannot be passed on: ${describe(e)}`,
        } satisfies WorkerReply);
    }
}
