// The download worker: one BundleRequest in, progress replies, then the zip (its buffer transferred) or the error.
// A new worker per download; Cancel terminates it.

import { type BundleReply, type BundleRequest, runBundle } from "./bundle.js";

const scope = globalThis as unknown as {
    addEventListener(type: "message", f: (e: MessageEvent) => void): void;
    postMessage(message: unknown, transfer?: Transferable[]): void;
};

const isRequest = (m: unknown): m is BundleRequest =>
    typeof m === "object" &&
    m !== null &&
    typeof (m as Record<string, unknown>).id === "number" &&
    Array.isArray((m as Record<string, unknown>).icons);

scope.addEventListener("message", (e: MessageEvent) => {
    const req: unknown = e.data;
    if (!isRequest(req)) return;
    void runBundle(req, (progress, total) =>
        scope.postMessage({ id: req.id, progress, total }),
    ).then((reply: BundleReply) => {
        if ("zip" in reply) scope.postMessage(reply, [reply.zip.buffer as ArrayBuffer]);
        else scope.postMessage(reply);
    });
});
