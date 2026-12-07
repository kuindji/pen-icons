import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadConfig } from "../../src/config/load.js";
import { generate } from "../../src/generate/run.js";
import { serialRunner } from "../../src/plugin/serial.js";

const repo = resolve(import.meta.dir, "../..");
const tmp = mkdtempSync(join(tmpdir(), "pen-icons-serial-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe("serialRunner", () => {
    test("one run at a time; calls during a run share exactly one more run", async () => {
        let active = 0;
        let most = 0;
        let runs = 0;
        const gates: (() => void)[] = [];
        const runner = serialRunner(async () => {
            runs++;
            active++;
            most = Math.max(most, active);
            await new Promise<void>((r) => gates.push(r));
            active--;
        });
        const first = runner.run();
        await tick();
        const second = runner.run();
        const third = runner.run();
        expect(second).toBe(third);
        await tick();
        expect(runs).toBe(1);
        gates.shift()?.();
        await first;
        await tick();
        expect(runs).toBe(2);
        let secondDone = false;
        void second.then(() => {
            secondDone = true;
        });
        await tick();
        expect(secondDone).toBe(false);
        gates.shift()?.();
        await second;
        expect({ runs, most }).toEqual({ runs: 2, most: 1 });
    });

    test("a run asked for when a run ends, beside a scheduled run, never overlaps it", async () => {
        let active = 0;
        let most = 0;
        let runs = 0;
        const runner = serialRunner(async () => {
            runs++;
            active++;
            most = Math.max(most, active);
            await new Promise((r) => setTimeout(r, 20));
            active--;
        });
        const first = runner.run();
        const third = first.then(() => runner.run());
        const second = runner.run();
        await Promise.all([first, second, third]);
        expect(most).toBe(1);
        expect(runs).toBe(3);
    });

    test("a failed run rejects its callers; the next run still happens", async () => {
        let n = 0;
        const runner = serialRunner(async () => {
            n++;
            await tick();
            if (n === 1) throw new Error("first");
        });
        const a = runner.run();
        const b = runner.run();
        await expect(a).rejects.toThrow("first");
        await b;
        expect(n).toBe(2);
        await runner.run();
        expect(n).toBe(3);
    });

    test("a second edit while the first run draws a whole pack ends with the second config's files", async () => {
        const dir = join(tmp, "project");
        mkdirSync(join(dir, "node_modules"), { recursive: true });
        symlinkSync(join(repo, "node_modules/@tabler"), join(dir, "node_modules/@tabler"));
        const config = (seed: string) =>
            writeFileSync(
                join(dir, "pen-icons.config.json"),
                JSON.stringify({
                    seed,
                    icons: { "tabler-filled": "*" },
                    out: { dir: "./generated", targets: ["svg"] },
                    types: false,
                }),
            );
        config("one");
        const runner = serialRunner(async () => {
            const report = await generate({ cwd: dir, check: false });
            if (report.failures.length > 0) throw new Error("generate failed");
        });
        const first = runner.run();
        // the first run is reading the config and drawing; edit, and ask again
        await new Promise((r) => setTimeout(r, 50));
        config("two");
        const second = runner.run();
        await first;
        await second;
        const manifest = JSON.parse(
            readFileSync(join(dir, "generated/pen-icons.manifest.json"), "utf8"),
        ) as { configHash: string };
        const loaded = await loadConfig(dir);
        expect(manifest.configHash).toBe(loaded.hash);
        const check = await generate({ cwd: dir, check: true });
        expect({ changed: check.changed, removed: check.removed }).toEqual({
            changed: [],
            removed: [],
        });
    }, 120_000);
});
