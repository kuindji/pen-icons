// The sample lists name real icons; and every icon of every pack generates (ALL_ICONS=1: it draws about 8 700).

import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
    existsSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { componentName } from "../src/generate/names.js";

const repo = resolve(import.meta.dir, "..");
const PACK_DIRS = {
    lucide: "node_modules/lucide-static/icons",
    tabler: "node_modules/@tabler/icons/icons/outline",
    "tabler-filled": "node_modules/@tabler/icons/icons/filled",
} as const;
type NpmPackId = keyof typeof PACK_DIRS;
const PACKS = Object.keys(PACK_DIRS) as NpmPackId[];

/** The pack's icon names, read straight from its folder. */
const packNames = (pack: NpmPackId): string[] =>
    readdirSync(join(repo, PACK_DIRS[pack]))
        .filter((f) => f.endsWith(".svg"))
        .map((f) => f.slice(0, -".svg".length))
        .sort();

describe("sample lists", () => {
    for (const pack of PACKS)
        test(`samples/${pack}.json names icons of the installed ${pack}`, () => {
            const sample: unknown = JSON.parse(
                readFileSync(join(repo, "samples", `${pack}.json`), "utf8"),
            );
            expect(Array.isArray(sample)).toBe(true);
            const names = sample as string[];
            expect(names.length).toBeGreaterThanOrEqual(35);
            expect(new Set(names).size).toBe(names.length);
            const have = new Set(packNames(pack));
            expect(names.filter((n) => !have.has(n))).toEqual([]);
        });
});

const ALL = process.env.ALL_ICONS === "1";
const temps: string[] = [];
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

describe.skipIf(!ALL)("every icon", () => {
    test(
        "the built CLI under Node generates every icon of every pack, for every target",
        () => {
            const build = spawnSync("bun", ["run", "build"], { cwd: repo, encoding: "utf8" });
            expect(build.status).toBe(0);
            const dir = mkdtempSync(join(tmpdir(), "pen-icons-all-"));
            temps.push(dir);
            writeFileSync(join(dir, "package.json"), '{ "name": "app", "private": true }\n');
            symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"));
            writeFileSync(
                join(dir, "pen-icons.config.json"),
                JSON.stringify({
                    icons: { lucide: "*", tabler: "*", "tabler-filled": "*" },
                    out: { dir: "icons", targets: ["svg", "react", "react-native"] },
                }),
            );
            const r = spawnSync("node", [join(repo, "dist/cli/bin.js"), "generate"], {
                cwd: dir,
                encoding: "utf8",
                maxBuffer: 64 * 1024 * 1024,
            });
            expect(r.stderr).toBe("");
            expect(r.status).toBe(0);
            const expected: string[] = [];
            for (const pack of PACKS) {
                const names = packNames(pack);
                const svgDir = join(dir, "icons/svg", pack);
                expect(existsSync(svgDir)).toBe(true);
                const written = readdirSync(svgDir)
                    .filter((f) => f.endsWith(".svg"))
                    .map((f) => f.slice(0, -".svg".length))
                    .sort();
                expect(written).toEqual(names);
                for (const name of names) expected.push(componentName(pack, name));
            }
            expected.sort();
            for (const target of ["react", "react-native"]) {
                const index = readFileSync(join(dir, "icons", target, "index.ts"), "utf8");
                const exported = [...index.matchAll(/^export \{ (\w+) \} from /gm)]
                    .map((m) => m[1]!)
                    .sort();
                expect(exported).toEqual(expected);
            }
        },
        30 * 60_000,
    );
});
