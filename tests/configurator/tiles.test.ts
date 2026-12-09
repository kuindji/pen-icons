import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { TILE_MARKS } from "../../configurator/tiles/marks.js";

const repo = resolve(import.meta.dir, "../..");

describe("the configurator's background tile", () => {
    test("the committed tile is what the script draws", () => {
        const r = Bun.spawnSync(["bun", "scripts/configurator-tiles.ts", "--check"], { cwd: repo });
        expect(r.stderr.toString()).toBe("");
        expect(r.exitCode).toBe(0);
    });

    test("only drawn ink: no images, text or references", () => {
        const tile = readFileSync(resolve(repo, "configurator/assets/tile.svg"), "utf8");
        expect(tile).toStartWith(
            '<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192"',
        );
        expect(tile).not.toMatch(/<(image|text|use)\b/);
        expect(tile).not.toMatch(/href=/);
    });

    test("the marks are this repo's own abstract shapes, each named once", () => {
        expect(TILE_MARKS.length).toBeGreaterThanOrEqual(6);
        expect(new Set(TILE_MARKS.map((m) => m.name)).size).toBe(TILE_MARKS.length);
        for (const m of TILE_MARKS) expect(m.svg).toContain('viewBox="0 0 24 24"');
    });
});
