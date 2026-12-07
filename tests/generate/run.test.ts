import { afterAll, describe, expect, test } from "bun:test";
import {
    existsSync,
    lstatSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Failure, generate } from "../../src/generate/run.js";

const repo = resolve(import.meta.dir, "../..");
const temps: string[] = [];
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** A temp project with this repo's node_modules (or an empty one) and a JSON config. */
function project(config: Record<string, unknown>, opts: { packs?: boolean } = {}): string {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-run-"));
    temps.push(dir);
    writeFileSync(join(dir, "package.json"), '{ "name": "app", "private": true }\n');
    if (opts.packs !== false) symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"));
    else mkdirSync(join(dir, "node_modules"));
    writeConfig(dir, config);
    return dir;
}

const writeConfig = (dir: string, config: Record<string, unknown>): void =>
    writeFileSync(join(dir, "pen-icons.config.json"), JSON.stringify(config));

/** Every file under `dir`: relative path → bytes and mtime. */
function snapshot(dir: string): Map<string, { data: string; mtimeMs: number }> {
    const out = new Map<string, { data: string; mtimeMs: number }>();
    if (!existsSync(dir)) return out;
    const walk = (rel: string): void => {
        for (const name of readdirSync(join(dir, rel)).sort()) {
            const r = rel === "" ? name : `${rel}/${name}`;
            const s = lstatSync(join(dir, r));
            if (s.isDirectory()) walk(r);
            else out.set(r, { data: readFileSync(join(dir, r), "utf8"), mtimeMs: s.mtimeMs });
        }
    };
    walk("");
    return out;
}

const iconFailure = (f: Failure): string =>
    f.kind === "icon" ? `${f.pack}/${f.name}` : f.kind === "pack" ? f.pack : f.path;

const TEXT_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><text x="2" y="20">A</text></svg>';
const BOX_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" fill="none" stroke="black" stroke-width="2"/></svg>';

const ALL_TARGETS = ["svg", "react", "react-native"];

describe("generate", () => {
    test("draws Lucide and Tabler filled into all three targets; a second run changes nothing", async () => {
        const dir = project({
            icons: { lucide: ["calendar"], "tabler-filled": ["heart"] },
            out: { dir: "icons", targets: ALL_TARGETS },
        });
        const first = await generate({ cwd: dir, check: false });
        expect(first.failures).toEqual([]);
        expect(first.configPath).toBe(join(dir, "pen-icons.config.json"));
        for (const path of [
            "svg/lucide/calendar.svg",
            "svg/tabler-filled/heart.svg",
            "react/lucide/calendar.tsx",
            "react/index.ts",
            "react-native/tabler-filled/heart.tsx",
            "react-native/types.ts",
            "NOTICE.md",
            "pen-icons.manifest.json",
        ])
            expect(existsSync(join(dir, "icons", path))).toBe(true);
        const before = snapshot(join(dir, "icons"));
        const second = await generate({ cwd: dir, check: false });
        expect(second.failures).toEqual([]);
        expect(second.changed).toEqual([]);
        expect(snapshot(join(dir, "icons"))).toEqual(before);
    });

    test("a misspelled icon fails, naming pack and name, and nothing is written", async () => {
        const dir = project({
            icons: { lucide: ["calendar", "calender"] },
            out: { dir: "icons", targets: ["svg"] },
        });
        const r = await generate({ cwd: dir, check: false });
        expect(r.failures.map(iconFailure)).toEqual(["lucide/calender"]);
        expect(r.failures[0]!.message).toContain("calender");
        expect(existsSync(join(dir, "icons"))).toBe(false);
    });

    test("after a good run, adding a misspelled icon leaves every earlier file as it was", async () => {
        const dir = project({
            icons: { lucide: ["calendar"] },
            out: { dir: "icons", targets: ["svg"] },
        });
        expect((await generate({ cwd: dir, check: false })).failures).toEqual([]);
        const before = snapshot(join(dir, "icons"));
        writeConfig(dir, {
            icons: { lucide: ["calendar", "calender"] },
            out: { dir: "icons", targets: ["svg"] },
        });
        const r = await generate({ cwd: dir, check: false });
        expect(r.failures.map(iconFailure)).toEqual(["lucide/calender"]);
        expect(snapshot(join(dir, "icons"))).toEqual(before);
    });

    test("a custom SVG with <text> fails naming the element; nothing is written", async () => {
        const dir = project({
            icons: { custom: ["glyph", "box"] },
            custom: { dir: "src-icons" },
            out: { dir: "icons", targets: ["svg"] },
        });
        mkdirSync(join(dir, "src-icons"));
        writeFileSync(join(dir, "src-icons/glyph.svg"), TEXT_SVG);
        writeFileSync(join(dir, "src-icons/box.svg"), BOX_SVG);
        const r = await generate({ cwd: dir, check: false });
        expect(r.failures.map(iconFailure)).toEqual(["custom/glyph"]);
        expect(r.failures[0]!.message).toContain("text#0");
        // the source file too, relative to the config's directory
        expect(r.failures[0]!.message).toStartWith("src-icons/glyph.svg: ");
        expect(existsSync(join(dir, "icons"))).toBe(false);
    });

    test("an override for an icon that is not generated fails", async () => {
        const dir = project({
            icons: { lucide: ["calendar"] },
            overrides: { "lucide/settings": { hatch: "none" } },
            out: { dir: "icons", targets: ["svg"] },
        });
        const r = await generate({ cwd: dir, check: false });
        expect(r.failures.map(iconFailure)).toEqual(["lucide/settings"]);
        expect(existsSync(join(dir, "icons"))).toBe(false);
    });

    test("custom names differing only in case fail, each saying they collide", async () => {
        const dir = project({
            icons: { custom: ["logo", "loGO"] },
            custom: { dir: "src-icons" },
            out: { dir: "icons", targets: ["svg"] },
        });
        mkdirSync(join(dir, "src-icons"));
        writeFileSync(join(dir, "src-icons/logo.svg"), BOX_SVG);
        // on a case-sensitive volume both files exist; on a case-insensitive one this is the same file
        if (!existsSync(join(dir, "src-icons/loGO.svg")))
            writeFileSync(join(dir, "src-icons/loGO.svg"), BOX_SVG);
        const r = await generate({ cwd: dir, check: false });
        expect(r.failures.map(iconFailure).sort()).toEqual(["custom/loGO", "custom/logo"]);
        for (const f of r.failures) expect(f.message).toContain("collide");
        expect(existsSync(join(dir, "icons"))).toBe(false);
    });

    test("a-b and a_b: both written for svg (without a declaration), both failing for react", async () => {
        // a declaration names components, so it would make the svg run fail too (tests/generate/declaration.test.ts)
        const dir = project({
            icons: { custom: ["a-b", "a_b"] },
            custom: { dir: "src-icons" },
            out: { dir: "icons", targets: ["svg"] },
            types: false,
        });
        mkdirSync(join(dir, "src-icons"));
        writeFileSync(join(dir, "src-icons/a-b.svg"), BOX_SVG);
        writeFileSync(join(dir, "src-icons/a_b.svg"), BOX_SVG);
        const svg = await generate({ cwd: dir, check: false });
        expect(svg.failures).toEqual([]);
        expect(existsSync(join(dir, "icons/svg/custom/a-b.svg"))).toBe(true);
        expect(existsSync(join(dir, "icons/svg/custom/a_b.svg"))).toBe(true);
        writeConfig(dir, {
            icons: { custom: ["a-b", "a_b"] },
            custom: { dir: "src-icons" },
            out: { dir: "react-icons", targets: ["react"] },
        });
        const react = await generate({ cwd: dir, check: false });
        expect(react.failures.map(iconFailure).sort()).toEqual(["custom/a-b", "custom/a_b"]);
        for (const f of react.failures) expect(f.message).toContain("component name");
        expect(existsSync(join(dir, "react-icons"))).toBe(false);
    });

    test("a missing pack package is one pack failure with the install hint", async () => {
        const dir = project(
            { icons: { tabler: ["calendar"] }, out: { dir: "icons", targets: ["svg"] } },
            { packs: false },
        );
        const r = await generate({ cwd: dir, check: false });
        expect(r.failures).toHaveLength(1);
        expect(r.failures[0]!.kind).toBe("pack");
        expect(r.failures[0]!.message).toContain("npm i -D @tabler/icons");
        expect(existsSync(join(dir, "icons"))).toBe(false);
    });

    test("an override outside the lists of a pack that fails to open is still a failure", async () => {
        const dir = project(
            {
                icons: { tabler: ["calendar"] },
                overrides: {
                    "tabler/heart": { hatch: "none" },
                    "tabler/calendar": { hatch: "all" },
                },
                out: { dir: "icons", targets: ["svg"] },
            },
            { packs: false },
        );
        const r = await generate({ cwd: dir, check: false });
        expect(r.failures.map((f) => `${f.kind} ${iconFailure(f)}`).sort()).toEqual([
            "icon tabler/heart",
            "pack tabler",
        ]);
    });

    test("a name whose sized file name would be too long fails before anything is written", async () => {
        const name = "a".repeat(251); // `<name>.svg` fits in 255 bytes, `<name>.16.svg` does not
        const dir = project({
            sizes: [16, 24],
            icons: { custom: [name] },
            custom: { dir: "src-icons" },
            out: { dir: "icons", targets: ["svg"] },
        });
        mkdirSync(join(dir, "src-icons"));
        writeFileSync(join(dir, "src-icons", `${name}.svg`), BOX_SVG);
        const r = await generate({ cwd: dir, check: false });
        expect(r.failures.map(iconFailure)).toEqual([`custom/${name}`]);
        expect(r.failures[0]!.message).toContain(`${name}.16.svg`);
        expect(existsSync(join(dir, "icons"))).toBe(false);
    });

    test("a user NOTICE.md in out.dir is one output failure; nothing is written", async () => {
        const dir = project({
            icons: { lucide: ["calendar"] },
            out: { dir: "icons", targets: ["svg"] },
        });
        mkdirSync(join(dir, "icons"));
        writeFileSync(join(dir, "icons/NOTICE.md"), "# Our notices\n");
        const before = snapshot(join(dir, "icons"));
        const r = await generate({ cwd: dir, check: false });
        expect(r.failures).toHaveLength(1);
        const f = r.failures[0]!;
        expect(f.kind).toBe("output");
        expect(f.kind === "output" ? f.path : "").toBe("NOTICE.md");
        expect(snapshot(join(dir, "icons"))).toEqual(before);
    });

    test("an override's hatch reaches the drawing", async () => {
        const dir = project({
            icons: { lucide: ["calendar"] },
            out: { dir: "a", targets: ["svg"] },
        });
        await generate({ cwd: dir, check: false });
        writeConfig(dir, {
            icons: { lucide: ["calendar"] },
            overrides: { "lucide/calendar": { hatch: "none" } },
            out: { dir: "b", targets: ["svg"] },
        });
        expect((await generate({ cwd: dir, check: false })).failures).toEqual([]);
        const a = readFileSync(join(dir, "a/svg/lucide/calendar.svg"), "utf8");
        const b = readFileSync(join(dir, "b/svg/lucide/calendar.svg"), "utf8");
        expect(a).toContain("clipPath");
        expect(b).not.toContain("clipPath");
    });
});
