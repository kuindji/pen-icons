// Runs in a fresh worker per config load: evaluates one config module and posts back its default export, and the
// local files it resolved on the way.

import { readFileSync, realpathSync } from "node:fs";
import * as nodeModule from "node:module";
import { createRequire } from "node:module";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MessagePort, parentPort, workerData } from "node:worker_threads";
import { createJiti } from "jiti";
import { configRealPath, localDependency } from "./dependency.js";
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
// gets (above); native ES modules through a resolve hook: Node's `module.registerHooks` where Node has it (22.15,
// 23.5), which runs in this thread and also sees `require()` of an ES module; else Node's `module.register`, whose
// hooks thread posts straight to the loader (so a config stuck in a synchronous loop still delivers what it reached);
// under Bun, where Node's hooks do nothing, a `Bun.plugin` `onResolve` plus, after evaluation, every module Bun
// loaded (its `require.cache` lists ES modules too, and the imports `onResolve` never sees: packages, queries).
// Native CommonJS, `createRequire` included, goes through a wrapper around `Module._resolveFilename` (Node drops a
// module that throws from `require.cache`, so the cache alone cannot tell). Each is posted on `parentPort`, which
// delivers even while this thread is busy.
//
// Not seen: on Node before 22.15 (no registerHooks), the imports of an ES module loaded with `require()`.

const port = parentPort;
const input: unknown = workerData;
const recorded = new Set<string>();
let ownFile = "";

/** Posts a resolved module (a path or file URL) once, when it is a local file other than the config itself. */
function record(resolved: unknown): void {
    const path = localDependency(resolved, ownFile);
    if (path === undefined || recorded.has(path)) return;
    recorded.add(path);
    port?.postMessage({ dependency: path } satisfies WorkerMessage);
}

/** Runs in Node's module hooks thread (`module.register`): posts each `file:` URL resolved to the loader. */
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

interface ResolveResult {
    url: string;
}
type RegisterHooks = (hooks: {
    resolve(
        specifier: string,
        context: unknown,
        next: (specifier: string, context: unknown) => ResolveResult,
    ): ResolveResult;
}) => unknown;

const closePort = (p: MessagePort): void => {
    try {
        p.close();
    } catch {
        // already handed over
    }
};

/**
 * Installs the ES module hook. `hooksPort` reaches the loader directly: it goes to Node's hooks thread when
 * `module.register` is used, and is closed otherwise, which tells the loader there is nothing to flush.
 */
function trackNativeModules(hooksPort: MessagePort): void {
    const bun: unknown = Reflect.get(globalThis, "Bun");
    if (process.versions.bun !== undefined && isObjectLike(bun)) {
        closePort(hooksPort);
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
        return;
    }
    const registerHooks: unknown = Reflect.get(nodeModule, "registerHooks");
    if (typeof registerHooks === "function") {
        closePort(hooksPort);
        (registerHooks as RegisterHooks)({
            resolve(specifier, context, next) {
                const result = next(specifier, context);
                record(result.url);
                return result;
            },
        });
        return;
    }
    try {
        nodeModule.register(`data:text/javascript,${encodeURIComponent(NODE_HOOKS)}`, {
            data: { port: hooksPort },
            transferList: [hooksPort],
        });
    } catch {
        closePort(hooksPort);
    }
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

/** The module cache (under Bun: every module loaded, ES modules included). */
const loadedModules = (): string[] => Object.keys(createRequire(import.meta.url).cache);

async function run(file: string, hooksPort: MessagePort): Promise<WorkerReply> {
    ownFile = configRealPath(file);
    // what this worker loaded itself is not the config's
    const before = new Set(loadedModules());
    const recordLoaded = (): void => {
        for (const key of loadedModules()) if (!before.has(key)) record(key);
    };
    trackNativeModules(hooksPort);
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
        recordLoaded();
        return { ok: false, error: describe(e) };
    }
    recordLoaded();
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

/** What the loader passes: the config file, and a port for Node's hooks thread to post on. */
export interface WorkerInput {
    file: string;
    hooksPort: MessagePort;
}

const isInput = (v: unknown): v is WorkerInput =>
    isObjectLike(v) &&
    typeof Reflect.get(v, "file") === "string" &&
    Reflect.get(v, "hooksPort") instanceof MessagePort;

if (port !== null && isInput(input)) {
    const reply = await run(input.file, input.hooksPort);
    try {
        port.postMessage(reply);
    } catch (e) {
        port.postMessage({
            ok: false,
            error: `its default export cannot be passed on: ${describe(e)}`,
        } satisfies WorkerReply);
    }
}
