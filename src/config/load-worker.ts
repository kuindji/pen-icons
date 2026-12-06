// Runs in a fresh worker per config load: evaluates one config module and posts back its default export.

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
 * Under Node, jiti loads a `.cjs` (or CommonJS `.js`) dependency with a native `import()`, whose default is the
 * whole `module.exports`; Bun, and TypeScript's own interop, give `exports.default` when the module is marked
 * `__esModule` (compiled TypeScript or Babel). So that a config means the same on both, each transpiled module
 * sees a `jitiImport` that hands such a namespace's `module.exports` to the generated interop helpers, which then
 * pick `exports.default`. Only a native namespace that exports `__esModule` (Node lists it for CommonJS marked
 * so) is changed: ES modules, and jiti's own transpiled modules, are untouched.
 */
const UNWRAP_CJS =
    "((load)=>async(id)=>{const m=await load(id);" +
    'return m!=null&&m[Symbol.toStringTag]==="Module"&&Object.prototype.hasOwnProperty.call(m,"__esModule")' +
    "&&m.default!=null&&m.default.__esModule===true?m.default:m;})";

/**
 * The transpiled module run inside an arrow function that takes the wrapped `jitiImport`: the module's own
 * directive prologue stays first in its body, and `this`, `arguments` and top-level `await` (async modules) mean
 * what they did. A leading `#!` line, kept by the transform, is commented out (jiti does the same).
 */
function withCjsInterop(code: string, async: boolean): string {
    const body = code.startsWith("#!") ? `//${code}` : code;
    return `return (${async ? "async " : ""}(jitiImport) => {${body}\n})(${UNWRAP_CJS}(jitiImport));`;
}

async function run(file: string): Promise<WorkerReply> {
    let mod: unknown;
    try {
        const options = { fsCache: false, moduleCache: false };
        // jiti's own transform, with each transpiled module's imports unwrapped the way Bun and
        // TypeScript do it (see UNWRAP_CJS)
        const base = createJiti(import.meta.url, options);
        const jiti = createJiti(import.meta.url, {
            ...options,
            transform: (opts) => ({
                code: withCjsInterop(base.transform(opts), opts.async === true),
            }),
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
