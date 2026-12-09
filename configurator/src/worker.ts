// The drawing worker (placeholder until Section 3): answers every message with `{ ok: true }`.

const scope = globalThis as unknown as {
    addEventListener(type: "message", f: (e: MessageEvent) => void): void;
    postMessage(message: unknown): void;
};

scope.addEventListener("message", () => scope.postMessage({ ok: true }));
