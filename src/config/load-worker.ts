// Runs in a fresh worker per config load: evaluates one config module and posts back its default export.

import { parentPort, workerData } from "node:worker_threads";
import { createJiti } from "jiti";

export type WorkerReply = { ok: true; value: unknown } | { ok: false; error: string };

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

async function run(file: string): Promise<WorkerReply> {
    let mod: unknown;
    try {
        const jiti = createJiti(import.meta.url, { fsCache: false, moduleCache: false });
        mod = await jiti.import(file);
    } catch (e) {
        return { ok: false, error: describe(e) };
    }
    if (typeof mod !== "object" || mod === null || !("default" in mod))
        return { ok: false, error: "it has no default export" };
    return { ok: true, value: mod.default };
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
            error: `its default export must be plain data (objects, lists, strings, numbers): ${describe(e)}`,
        } satisfies WorkerReply);
    }
}
