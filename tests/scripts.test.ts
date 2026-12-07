// The development scripts: the comparison sheet and the sample and spot sheets per style.

import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const repo = resolve(import.meta.dir, "..");
const tmp = mkdtempSync(join(tmpdir(), "pen-icons-scripts-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const run = (args: string[]) =>
    spawnSync("bun", args, { cwd: repo, encoding: "utf8", timeout: 300_000 });

const sample = (pack: string): string[] =>
    JSON.parse(readFileSync(join(repo, "samples", `${pack}.json`), "utf8")) as string[];

describe("style-sheet.ts", () => {
    test("two tables of drawings, ids unique, references inside their own svg", () => {
        const out = join(tmp, "styles.html");
        const r = run([
            "scripts/style-sheet.ts",
            "--styles",
            "pen,pen",
            "--icons",
            // a repeat is drawn once
            "lucide/calendar,custom/ring,lucide/calendar",
            out,
        ]);
        expect({ status: r.status, stderr: r.stderr }).toEqual({ status: 0, stderr: "" });
        const html = readFileSync(out, "utf8");
        expect(html.match(/<table/g)?.length).toBe(2);
        const svgs = html.match(/<svg[\s\S]*?<\/svg>/g) ?? [];
        // 2 themes × 2 icons × 3 sizes
        expect(svgs.length).toBe(12);
        // the source row too: each icon at 16, 24 and 48 in each theme
        expect(html.match(/<img /g)?.length).toBe(12);
        const ids = [...html.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]!);
        expect(ids.length).toBeGreaterThan(0);
        expect(new Set(ids).size).toBe(ids.length);
        for (const svg of svgs) {
            const own = [...svg.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]!);
            for (const m of svg.matchAll(/url\(#([^)]*)\)/g)) expect(own).toContain(m[1]!);
        }
    }, 60_000);

    test("an unknown style exits non-zero naming it", () => {
        const r = run(["scripts/style-sheet.ts", "--styles", "nope", join(tmp, "x.html")]);
        expect(r.status).not.toBe(0);
        expect(r.stderr).toContain("nope");
    });
});

describe("sample-sheet.ts", () => {
    test("--spot 2 writes a spot sheet of 2 icons per pack outside the sample, the same each run", () => {
        const spotRows = (): string[] => {
            const out = join(tmp, "sample.html");
            const r = run(["scripts/sample-sheet.ts", "--style", "pen", "--spot", "2", out]);
            expect(r.status).toBe(0);
            expect(r.stdout).toContain("markup: median ");
            expect(readFileSync(out, "utf8")).toContain('data-icon="lucide/calendar"');
            const spot = readFileSync(join(tmp, "spot-sheet-pen.html"), "utf8");
            return [...spot.matchAll(/<section class="row" data-icon="([^"]+)"/g)].map(
                (m) => m[1]!,
            );
        };
        const rows = spotRows();
        for (const pack of ["lucide", "tabler", "tabler-filled"]) {
            const names = rows
                .filter((k) => k.startsWith(`${pack}/`))
                .map((k) => k.slice(pack.length + 1));
            expect(names.length).toBe(2);
            for (const n of names) expect(sample(pack)).not.toContain(n);
        }
        expect(rows.length).toBe(6);
        expect(spotRows()).toEqual(rows);
    }, 300_000);

    test("an unknown style exits non-zero naming it", () => {
        const r = run(["scripts/sample-sheet.ts", "--style", "nope", join(tmp, "y.html")]);
        expect(r.status).not.toBe(0);
        expect(r.stderr).toContain("nope");
    });
});
