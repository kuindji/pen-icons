// Runs in a fresh worker per config load: evaluates one config module and posts back its default export.

import { readFileSync, realpathSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parentPort, workerData } from "node:worker_threads";
import { createJiti } from "jiti";
import { ConfigError } from "./errors.js";
import { toPlainData } from "./plain.js";

export type WorkerReply =
    | { ok: true; value: unknown }
    /** `path` is set when the export loaded but is not plain data there. */
    | { ok: false; error: string; path?: string };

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
 * The transpiled module with `jitiImport` rebound right after its directive prologue, so the module stays strict.
 * The statement names only the wrapper's own parameters (`require`, `jitiImport`, `jitiESMResolve`), which a
 * module's top-level `let`/`const`/`class` cannot redeclare, so no binding of the module is read early.
 */
function withCjsInterop(code: string): string {
    const end = PROLOGUE.exec(code)?.[0].length ?? 0;
    return `${code.slice(0, end)}jitiImport=require(${JSON.stringify(INTEROP_MODULE)})(jitiImport,jitiESMResolve);${code.slice(end)}`;
}

async function run(file: string): Promise<WorkerReply> {
    let mod: unknown;
    try {
        const options = { fsCache: false, moduleCache: false };
        // jiti's own transform, with each transpiled module's imports unwrapped the way Bun and
        // TypeScript do it (see interop)
        const base = createJiti(import.meta.url, options);
        const jiti = createJiti(import.meta.url, {
            ...options,
            transform: (opts) => ({ code: withCjsInterop(base.transform(opts)) }),
            virtualModules: { [INTEROP_MODULE]: interop },
        });
        mod = await jiti.import(file);
    } catch (e) {
        return { ok: false, error: describe(e) };
    }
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

const port = parentPort;
const file: unknown = workerData;
if (port !== null && typeof file === "string") {
    const reply = await run(file);
    try {
        port.postMessage(reply);
    } catch (e) {
        port.postMessage({
            ok: false,
            error: `its default export cannot be passed on: ${describe(e)}`,
        } satisfies WorkerReply);
    }
}
