// Runs in a fresh worker per config load: evaluates one config module and posts back its default export.

import { parentPort, workerData } from "node:worker_threads";
import { createJiti } from "jiti";
import { plainDataProblem } from "./plain.js";

export type WorkerReply =
    | { ok: true; value: unknown }
    /** `path` is set when the export loaded but is not plain data there. */
    | { ok: false; error: string; path?: string };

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
    // checked here, before structured cloning turns a Map or a class instance into something else
    let problem: ReturnType<typeof plainDataProblem>;
    try {
        problem = plainDataProblem(mod.default);
    } catch (e) {
        return { ok: false, error: `its default export cannot be read: ${describe(e)}` };
    }
    if (problem !== undefined) return { ok: false, error: problem.message, path: problem.path };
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
            error: `its default export cannot be passed on: ${describe(e)}`,
        } satisfies WorkerReply);
    }
}
