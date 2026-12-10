import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { markSource } from "../../configurator/mark.js";

const repo = resolve(import.meta.dir, "../..");

describe("the configurator's mark", () => {
    test("the committed mark and favicon are what the script draws", () => {
        const r = Bun.spawnSync(["bun", "scripts/configurator-mark.ts", "--check"], { cwd: repo });
        expect(r.stdout.toString()).toBe("");
        expect(r.exitCode).toBe(0);
    });

    test("only drawn ink in the 120-unit icon square: no images, text or references", () => {
        for (const name of ["mark.svg", "favicon.svg"]) {
            const svg = readFileSync(resolve(repo, "configurator/assets", name), "utf8");
            expect(svg).toStartWith(
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"',
            );
            expect(svg).not.toMatch(/<(image|text|use)\b/);
            expect(svg).not.toMatch(/href=/);
        }
    });

    test("the source is the upright nib with collar over the cradle: three filled shapes and the slit", () => {
        const src = markSource();
        expect(src.match(/fill="currentColor"/g)?.length).toBe(3);
        expect(src.match(/<path /g)?.length).toBe(4);
    });
});
