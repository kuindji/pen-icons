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

async function run(file: string): Promise<WorkerReply> {
    let mod: unknown;
    try {
        const jiti = createJiti(import.meta.url, {
            fsCache: false,
            moduleCache: false,
            // default interop stays on: without it a .ts config cannot default-import compiled
            // CommonJS (`exports.default` with `__esModule`)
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
