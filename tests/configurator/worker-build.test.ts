import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildWorkers } from "../../configurator/build-worker.js";

const temps: string[] = [];
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** The first reply of `code` run as a module worker from an empty folder (nothing beside it to import). */
async function replyOf(code: string, message: unknown): Promise<unknown> {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-worker-"));
    temps.push(dir);
    const file = join(dir, "worker.js");
    writeFileSync(file, code);
    const worker = new Worker(file, { type: "module" });
    try {
        return await new Promise((done, reject) => {
            worker.addEventListener("message", (e) => done(e.data));
            worker.addEventListener("error", (e) => reject(new Error(e.message)));
            worker.postMessage(message);
        });
    } finally {
        worker.terminate();
    }
}

describe("buildWorkers", () => {
    test("both workers run on their own; no pack icons or samples among the inputs", async () => {
        const { files, inputs } = await buildWorkers({ minify: false });
        expect([...files.keys()].sort()).toEqual(["bundle-worker.js", "worker.js"]);
        for (const code of files.values()) expect(await replyOf(code, {})).toEqual({ ok: true });
        expect(inputs.some((p) => p.endsWith("configurator/src/worker.ts"))).toBe(true);
        expect(inputs.some((p) => p.endsWith("configurator/src/bundle-worker.ts"))).toBe(true);
        for (const banned of [
            "node_modules/lucide-static",
            "node_modules/@tabler/icons",
            "samples/",
        ])
            expect(inputs.filter((p) => p.includes(banned))).toEqual([]);
    });
});
