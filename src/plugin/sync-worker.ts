// The synchronous hosts' worker implementation (Node), loaded by sync-boot: one icon server per worker, a snapshot
// (`revalidate: false`), so every request of a process sees the same config and drawings.

import { generate } from "../generate/run.js";
import { createIconServer, IconLoadError } from "./server.js";
import type { SyncReply, SyncRequest } from "./sync.js";

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function createHandler(opts: {
    root: string;
    config: string | undefined;
}): (request: SyncRequest) => Promise<SyncReply> {
    const server = createIconServer({
        root: opts.root,
        ...(opts.config === undefined ? {} : { config: opts.config }),
        revalidate: false,
    });
    let notesPrinted = false;
    return async (request) => {
        try {
            if (request.kind === "generate") {
                const report = await generate({
                    cwd: opts.root,
                    ...(opts.config === undefined ? {} : { configPath: opts.config }),
                    check: request.check,
                    declaration: request.declaration,
                });
                return { kind: "generate", ok: true, report };
            }
            if (!notesPrinted) {
                notesPrinted = true;
                // the config's notes, once per worker (a failing config is reported by the load below)
                const notes = await server.config().then(
                    (c) => c.notes,
                    () => [],
                );
                for (const line of notes) console.warn(`Pen Icons: ${line}`);
            }
            const served = await server.load(request.specifier, request.parsed, request.format);
            return {
                kind: "load",
                result:
                    "code" in served
                        ? { ok: true, code: served.code }
                        : { ok: true, asset: served.asset },
            };
        } catch (e) {
            // an ordinary failure (an icon that cannot be drawn, a config error) keeps the worker and its snapshot
            const error = e instanceof IconLoadError ? e.message : describe(e);
            return request.kind === "generate"
                ? { kind: "generate", ok: false, error }
                : { kind: "load", result: { ok: false, error } };
        }
    };
}
