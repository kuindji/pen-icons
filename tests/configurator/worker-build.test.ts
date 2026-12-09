import { describe, expect, test } from "bun:test";
import { buildWorkers } from "../../configurator/build-worker.js";

describe("buildWorkers", () => {
    test("both workers as self-contained ES modules; no pack icons or samples among the inputs", async () => {
        const { files, inputs } = await buildWorkers({ minify: false });
        expect([...files.keys()].sort()).toEqual(["bundle-worker.js", "worker.js"]);
        for (const code of files.values()) {
            expect(code.length).toBeGreaterThan(0);
            expect(code).not.toMatch(/^\s*import\s/m);
        }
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
