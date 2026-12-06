// The sample lists name real icons; and every icon of every pack generates (ALL_ICONS=1: it draws about 8 700).

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
    closeSync,
    existsSync,
    mkdtempSync,
    openSync,
    readSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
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

/** Each pack's names for the icons BearingKind's own set replaces (calendar, settings, check, x, plus, pencil, share, info, clock). */
const REPLACED: Record<NpmPackId, string[]> = {
    lucide: ["calendar", "settings", "check", "x", "plus", "pencil", "share", "info", "clock"],
    tabler: [
        "calendar",
        "settings",
        "check",
        "x",
        "plus",
        "pencil",
        "share",
        "info-circle",
        "clock",
    ],
    "tabler-filled": [
        "calendar",
        "settings",
        "circle-check",
        "circle-x",
        "circle-plus",
        "pencil",
        "share-3",
        "info-circle",
        "clock",
    ],
};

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
            expect(REPLACED[pack].filter((n) => !names.includes(n))).toEqual([]);
        });
});

const ALL = process.env.ALL_ICONS === "1";
const temps: string[] = [];
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

describe.skipIf(!ALL)("every icon", () => {
    beforeAll(() => {
        const build = spawnSync("bun", ["run", "build"], { cwd: repo, encoding: "utf8" });
        if (build.status !== 0) throw new Error(`bun run build failed:\n${build.stderr}`);
    }, 120_000);

    test(
        "the built CLI under Node generates every icon of every pack, for every target",
        () => {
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
                // every statement: the header comment, the props type, then one re-export per icon
                const lines = index.trimEnd().split("\n");
                expect(lines[0]!.startsWith("// ")).toBe(true);
                expect(lines[1]).toBe('export type { PenIconProps } from "./types";');
                const exported = lines.slice(2).map((line) => {
                    const m = line.match(/^export \{ (\w+) \} from "\.\/[\w/-]+";$/);
                    expect(m).not.toBeNull();
                    return m![1]!;
                });
                expect(exported.sort()).toEqual(expected);
            }
        },
        30 * 60_000,
    );

    test(
        "the built CLI under Node previews a whole pack with sizes (longer than one string may be)",
        () => {
            const dir = mkdtempSync(join(tmpdir(), "pen-icons-all-preview-"));
            temps.push(dir);
            writeFileSync(join(dir, "package.json"), '{ "name": "app", "private": true }\n');
            symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"));
            writeFileSync(
                join(dir, "pen-icons.config.json"),
                JSON.stringify({
                    icons: { lucide: "*" },
                    sizes: [16, 24],
                    out: { dir: "icons", targets: ["svg"] },
                }),
            );
            const r = spawnSync("node", [join(repo, "dist/cli/bin.js"), "preview"], {
                cwd: dir,
                encoding: "utf8",
            });
            expect(r.stderr).toBe("");
            expect(r.status).toBe(0);
            const path = join(dir, "pen-icons-preview.html");
            const size = statSync(path).size;
            expect(size).toBeGreaterThan(2 ** 29);
            // the tail is in place: the whole sheet was written
            const fd = openSync(path, "r");
            const tail = Buffer.alloc(16);
            readSync(fd, tail, 0, 16, size - 16);
            closeSync(fd);
            expect(tail.toString("utf8")).toEndWith("</body>\n</html>\n");
            expect(readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
            rmSync(path);
        },
        30 * 60_000,
    );
});
