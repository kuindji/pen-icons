// Runs in a fresh worker per config load: evaluates one config module and posts back its default export.

import { readFileSync } from "node:fs";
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
 * that a config means the same on both, each transpiled module's `jitiImport` hands such a module's
 * `module.exports` to the generated interop helpers, which then pick `exports.default`. ES modules, and jiti's own
 * transpiled modules (not native namespaces), are untouched.
 */
const INTEROP = Symbol.for("pen-icons.cjs-interop");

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

function isCommonJs(resolved: unknown): boolean {
    let file: string;
    try {
        file = fileURLToPath(
            resolved instanceof URL || typeof resolved === "string" ? resolved : "",
        );
    } catch {
        return false;
    }
    const ext = extname(file);
    if (ext === ".cjs") return true;
    return ext === ".js" && packageType(file) !== "module";
}

type Importer = (id: string, opts?: unknown) => Promise<unknown>;

Object.defineProperty(globalThis, INTEROP, {
    value:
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
            const exported: unknown = commonJs ? Reflect.get(m, "default") : undefined;
            return isObjectLike(exported) && Reflect.get(exported, "__esModule") === true
                ? exported
                : m;
        },
});

const COMMENT_OR_SPACE = String.raw`(?:\s+|\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*`;
/** An optional `#!` line, then directives (the transform prints each with its `;`) amid comments. */
const PROLOGUE = new RegExp(
    String.raw`^(?:#![^\n]*\n)?` +
        COMMENT_OR_SPACE +
        String.raw`(?:(["'])[^"'\\\n]*\1;` +
        COMMENT_OR_SPACE +
        ")*",
);

/** The transpiled module with `jitiImport` rebound right after its directive prologue (so it stays strict). */
function withCjsInterop(code: string): string {
    const end = PROLOGUE.exec(code)?.[0].length ?? 0;
    return `${code.slice(0, end)}jitiImport=globalThis[Symbol.for("pen-icons.cjs-interop")](jitiImport,jitiESMResolve);${code.slice(end)}`;
}

async function run(file: string): Promise<WorkerReply> {
    let mod: unknown;
    try {
        const options = { fsCache: false, moduleCache: false };
        // jiti's own transform, with each transpiled module's imports unwrapped the way Bun and
        // TypeScript do it (see INTEROP)
        const base = createJiti(import.meta.url, options);
        const jiti = createJiti(import.meta.url, {
            ...options,
            transform: (opts) => ({ code: withCjsInterop(base.transform(opts)) }),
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
