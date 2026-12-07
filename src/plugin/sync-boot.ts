// The entry of the synchronous hosts' worker (Node): it installs the reply and failure signalling before anything
// else, then loads the implementation (sync-worker) inside `try`. It imports nothing of ours, so a failure while
// loading the implementation, a later uncaught error or `process.exit` still reaches the waiting caller. The message
// types are sync.ts's.

import { type MessagePort, workerData } from "node:worker_threads";

interface BootData {
    port: MessagePort;
    cell: SharedArrayBuffer;
    root: string;
    config: string | undefined;
}

type Handler = (request: unknown) => Promise<unknown>;

const data = workerData as BootData;
const cell = new Int32Array(data.cell);
const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Posts a reply, then wakes the caller blocked in Atomics.wait (the reply is already queued on its port). */
function signal(message: unknown): void {
    data.port.postMessage(message);
    Atomics.store(cell, 0, 1);
    Atomics.notify(cell, 0);
}

/** A failure that ends this worker: the caller discards it and reports `error`. */
const fatal = (error: string): void => signal({ fatal: error });

process.on("uncaughtException", (e) => fatal(`the Pen Icons worker failed: ${describe(e)}`));
process.on("unhandledRejection", (e) => fatal(`the Pen Icons worker failed: ${describe(e)}`));
process.on("exit", (code) => fatal(`the Pen Icons worker exited (exit code ${code})`));

// test hooks: PEN_ICONS_SYNC_TEST=load makes the implementation fail to load, =exit exits on the first request
const hook = process.env.PEN_ICONS_SYNC_TEST;
const ext = import.meta.url.endsWith(".ts") ? "ts" : "js";
const implementation = new URL(
    hook === "load" ? `./sync-worker-missing.${ext}` : `./sync-worker.${ext}`,
    import.meta.url,
).href;

async function start(): Promise<Handler | undefined> {
    try {
        const mod = (await import(implementation)) as {
            createHandler(opts: { root: string; config: string | undefined }): Handler;
        };
        return mod.createHandler({ root: data.root, config: data.config });
    } catch (e) {
        fatal(`the Pen Icons worker could not load: ${describe(e)}`);
        return undefined;
    }
}

const handler = start();

data.port.on("message", (message: { id: number; request: unknown }) => {
    if (hook === "exit") process.exit(1);
    void handler.then(async (handle) => {
        if (handle === undefined) return;
        signal({ id: message.id, reply: await handle(message.request) });
    });
});
