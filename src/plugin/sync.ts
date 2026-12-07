// Synchronous drawing for hosts that resolve synchronously (Metro, Jest) (Node): one worker thread per process and
// per root/config holds an icon server; a caller posts a request on a dedicated port and blocks in Atomics.wait
// until the worker has posted its reply and signalled a shared cell, then reads the reply with receiveMessageOnPort.

import { fileURLToPath } from "node:url";
import {
    MessageChannel,
    type MessagePort,
    receiveMessageOnPort,
    Worker,
} from "node:worker_threads";
import type { GenerateReport } from "../generate/run.js";
import type { ModuleFormat } from "./modules.js";
import type { ParsedImport } from "./specifier.js";

export interface SyncOptions {
    /** The host's root: the config is looked up here. */
    root: string;
    /** A config file, relative to `root`. */
    config?: string;
    /** Where the host writes cache files (Jest); the worker does not use it. */
    cacheDir?: string;
}

/** The served module, or (for `svg` with `url`) the asset as `Served` carries it; `error` is the failure's message. */
export type SyncResult =
    | { ok: true; code: string }
    | { ok: true; asset: { name: string; source: string; licence: string } }
    | { ok: false; error: string };

/** How long a caller waits for the worker's answer. */
export const SYNC_TIMEOUT_MS = 60_000;

export type SyncRequest =
    | { kind: "load"; specifier: string; parsed: ParsedImport; format: ModuleFormat }
    | { kind: "generate"; check: boolean; declaration: "write" | "check" | "skip" };

export type SyncReply =
    | { kind: "load"; result: SyncResult }
    | { kind: "generate"; ok: true; report: GenerateReport }
    | { kind: "generate"; ok: false; error: string };

/** What the worker posts: a reply to request `id`, or a failure that ends the worker. */
type WorkerPost = { id: number; reply: SyncReply } | { fatal: string };

// the boot beside this module: `.ts` when run from source (Bun), `.js` when built
const BOOT = fileURLToPath(
    new URL(import.meta.url.endsWith(".ts") ? "./sync-boot.ts" : "./sync-boot.js", import.meta.url),
);

interface Running {
    worker: Worker;
    port: MessagePort;
    cell: Int32Array;
}

const workers = new Map<string, Running>();
let nextId = 0;

const keyOf = (opts: SyncOptions): string => JSON.stringify([opts.root, opts.config ?? null]);

/**
 * The process's Node options for the worker, without `--input-type` (`node --input-type=module -e …`), which a worker
 * started from a file rejects before its first line runs: the caller, blocked in Atomics.wait, would only see the
 * timeout.
 */
function workerExecArgv(execArgv: readonly string[]): string[] {
    const out: string[] = [];
    for (let i = 0; i < execArgv.length; i++) {
        const arg = execArgv[i] ?? "";
        if (arg === "--input-type") i++;
        else if (!arg.startsWith("--input-type=")) out.push(arg);
    }
    return out;
}

function start(opts: SyncOptions): Running {
    const { port1, port2 } = new MessageChannel();
    const buffer = new SharedArrayBuffer(4);
    const worker = new Worker(BOOT, {
        workerData: { port: port2, cell: buffer, root: opts.root, config: opts.config },
        transferList: [port2],
        // a copy of the environment now (Bun's default is the one the process started with)
        env: { ...process.env },
        execArgv: workerExecArgv(process.execArgv),
    });
    worker.unref();
    // its failures arrive as fatal posts; the event would otherwise be an uncaught error of this process
    worker.on("error", () => undefined);
    return { worker, port: port1, cell: new Int32Array(buffer) };
}

function discard(key: string, running: Running): void {
    if (workers.get(key) === running) workers.delete(key);
    running.port.close();
    void running.worker.terminate();
}

/** The next post the worker queued, or undefined. */
function received(running: Running): WorkerPost | undefined {
    const got = receiveMessageOnPort(running.port);
    return got === undefined ? undefined : (got.message as WorkerPost);
}

/** Sends `request` and blocks until its reply; a bootstrap, transport, exit or timeout failure is `{ fatal }`. */
function call(opts: SyncOptions, request: SyncRequest): SyncReply | { fatal: string } {
    const key = keyOf(opts);
    let running = workers.get(key);
    // a worker that died while idle left its fatal post queued: start a new one
    if (running !== undefined) {
        for (let post = received(running); post !== undefined; post = received(running))
            if ("fatal" in post) {
                discard(key, running);
                running = undefined;
                break;
            }
    }
    if (running === undefined) {
        running = start(opts);
        workers.set(key, running);
    }
    const id = ++nextId;
    Atomics.store(running.cell, 0, 0);
    running.port.postMessage({ id, request });
    const deadline = Date.now() + SYNC_TIMEOUT_MS;
    for (;;) {
        const left = deadline - Date.now();
        if (left <= 0) {
            discard(key, running);
            return {
                fatal: `the Pen Icons worker did not answer within ${SYNC_TIMEOUT_MS / 1000} s`,
            };
        }
        Atomics.wait(running.cell, 0, 0, left);
        Atomics.store(running.cell, 0, 0);
        for (let post = received(running); post !== undefined; post = received(running)) {
            if ("fatal" in post) {
                discard(key, running);
                return post;
            }
            // a reply to an earlier request that timed out is never read here: that worker was discarded
            if (post.id === id) return post.reply;
        }
    }
}

/** The module for an import of ours, drawn by this process's worker for `opts`. */
export function loadSync(
    opts: SyncOptions,
    specifier: string,
    parsed: ParsedImport,
    format: ModuleFormat,
): SyncResult {
    const reply = call(opts, { kind: "load", specifier, parsed, format });
    if ("fatal" in reply) return { ok: false, error: `${specifier}: ${reply.fatal}` };
    if (reply.kind !== "load") return { ok: false, error: `${specifier}: unexpected reply` };
    return reply.result;
}

/** `generate` run by this process's worker for `opts`; any failure to run it is thrown. */
export function generateSync(
    opts: SyncOptions,
    check: boolean,
    declaration: "write" | "check" | "skip",
): GenerateReport {
    const reply = call(opts, { kind: "generate", check, declaration });
    if ("fatal" in reply) throw new Error(reply.fatal);
    if (reply.kind !== "generate") throw new Error("the Pen Icons worker gave an unexpected reply");
    if (!reply.ok) throw new Error(reply.error);
    return reply.report;
}
