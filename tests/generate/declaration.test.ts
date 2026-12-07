import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DECLARATION_HEADER, declarationFile } from "../../src/generate/declaration.js";
import { generate } from "../../src/generate/run.js";
import { declarationTargets, writeTypes } from "../../src/generate/types-file.js";
import { applyOwnedFile, OutputError } from "../../src/generate/write.js";

const repo = resolve(import.meta.dir, "../..");
const temps: string[] = [];
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

const temp = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-declaration-"));
    temps.push(dir);
    return dir;
};

/** A temp project with this repo's node_modules (React types included) and a JSON config. */
function project(config: Record<string, unknown>): string {
    const dir = temp();
    writeFileSync(join(dir, "package.json"), '{ "name": "app", "private": true }\n');
    symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"));
    writeConfig(dir, config);
    return dir;
}

const writeConfig = (dir: string, config: Record<string, unknown>): void =>
    writeFileSync(join(dir, "pen-icons.config.json"), JSON.stringify(config));

async function outputError(p: Promise<unknown>): Promise<OutputError> {
    try {
        await p;
    } catch (e) {
        if (e instanceof OutputError) return e;
        throw e;
    }
    throw new Error("no OutputError");
}

const BOX_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" fill="none" stroke="black" stroke-width="2"/></svg>';
const TEXT_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><text x="2" y="20">A</text></svg>';

describe("declarationFile", () => {
    const icons = [
        { pack: "lucide", name: "calendar" },
        { pack: "tabler-filled", name: "heart" },
    ];

    test("declares both prefixes of each target with an export per icon", () => {
        const text = declarationFile(icons, ["react"]);
        expect(text.split("\n")[0]).toBe(DECLARATION_HEADER);
        expect(text).toContain('declare module "pen-icons/react" {');
        expect(text).toContain('declare module "~pen-icons/react" {');
        expect(text).toContain("export const LucideCalendar: PenIcon;");
        expect(text).toContain("export const TablerFilledHeart: PenIcon;");
        expect(text).toContain(
            'import type { PenIcon, PenIconProps } from "pen-icons/types/react";',
        );
        expect(text).not.toContain("react-native");
        // a script: nothing imported or exported outside a block
        expect(text.split("\n").filter((l) => /^(import|export)\b/.test(l))).toEqual([]);
        expect(text.indexOf("LucideCalendar")).toBeLessThan(text.indexOf("TablerFilledHeart"));
    });

    test("react-native blocks when asked; none without targets", () => {
        const text = declarationFile(icons, ["react", "react-native"]);
        expect(text).toContain('declare module "~pen-icons/react-native" {');
        expect(text).toContain('from "pen-icons/types/react-native";');
        expect(declarationFile(icons, [])).toBe(`${DECLARATION_HEADER}\n`);
    });
});

describe("declarationTargets", () => {
    test("react with @types/react, react-native with react-native-svg, else none", () => {
        const only = temp();
        mkdirSync(join(only, "node_modules/@types"), { recursive: true });
        symlinkSync(
            join(repo, "node_modules/@types/react"),
            join(only, "node_modules/@types/react"),
        );
        expect(declarationTargets(only)).toEqual(["react"]);
        const none = temp();
        mkdirSync(join(none, "node_modules"));
        expect(declarationTargets(none)).toEqual([]);
        const both = temp();
        symlinkSync(join(repo, "node_modules"), join(both, "node_modules"));
        expect(declarationTargets(both)).toEqual(["react", "react-native"]);
        expect(declarationTargets(temp())).toEqual([]);
    });

    test("under bun, a project without node_modules has no targets and no packs (not Bun's install cache)", () => {
        const dir = temp();
        writeFileSync(join(dir, "package.json"), '{ "name": "app", "private": true }\n');
        const script = join(dir, "probe.ts");
        writeFileSync(
            script,
            `import { declarationTargets } from ${JSON.stringify(join(repo, "src/generate/types-file.ts"))};
import { openPack } from ${JSON.stringify(join(repo, "src/packs/index.ts"))};
const packs: string[] = [];
for (const id of ["lucide", "tabler"] as const)
    await openPack(id, { baseDir: ${JSON.stringify(dir)} }).then(() => packs.push(id), () => undefined);
console.log(JSON.stringify({ targets: declarationTargets(${JSON.stringify(dir)}), packs }));
`,
        );
        const r = spawnSync("bun", [script], { cwd: dir, encoding: "utf8" });
        expect(r.stderr).toBe("");
        expect(JSON.parse(r.stdout)).toEqual({ targets: [], packs: [] });
    });

    test("types with no component types and colliding names writes the header only", async () => {
        const dir = temp();
        mkdirSync(join(dir, "node_modules"));
        mkdirSync(join(dir, "src-icons"));
        writeFileSync(join(dir, "src-icons/a-b.svg"), BOX_SVG);
        writeFileSync(join(dir, "src-icons/a_b.svg"), BOX_SVG);
        writeConfig(dir, { icons: { custom: ["a-b", "a_b"] }, custom: { dir: "src-icons" } });
        const r = await writeTypes({ cwd: dir, check: false });
        expect(r?.failures).toEqual([]);
        expect(readFileSync(join(dir, "pen-icons.d.ts"), "utf8")).toBe(`${DECLARATION_HEADER}\n`);
    });
});

describe("applyOwnedFile", () => {
    const header = DECLARATION_HEADER;
    const content = `${header}\nx\n`;

    test("writes an absent file, then leaves the same content alone", async () => {
        const root = temp();
        const path = join(root, "src/pen-icons.d.ts");
        expect(await applyOwnedFile(root, path, content, { check: false, header })).toBe(true);
        expect(readFileSync(path, "utf8")).toBe(content);
        const mtime = statSync(path).mtimeMs;
        await Bun.sleep(20);
        expect(await applyOwnedFile(root, path, content, { check: false, header })).toBe(false);
        expect(statSync(path).mtimeMs).toBe(mtime);
        expect(await applyOwnedFile(root, path, `${header}\ny\n`, { check: false, header })).toBe(
            true,
        );
        expect(readFileSync(path, "utf8")).toBe(`${header}\ny\n`);
        expect(readdirSync(join(root, "src"))).toEqual(["pen-icons.d.ts"]);
    });

    test("check reports an absent file and creates nothing", async () => {
        const root = temp();
        const path = join(root, "pen-icons.d.ts");
        expect(await applyOwnedFile(root, path, content, { check: true, header })).toBe(true);
        expect(existsSync(path)).toBe(false);
    });

    test("a file without the header is never replaced", async () => {
        const root = temp();
        const path = join(root, "pen-icons.d.ts");
        writeFileSync(path, "declare const mine: 1;\n");
        const e = await outputError(applyOwnedFile(root, path, content, { check: false, header }));
        expect(e.reason).toBe("unmanaged");
        expect(readFileSync(path, "utf8")).toBe("declare const mine: 1;\n");
    });

    test("a symlink at the path or above it is refused", async () => {
        const root = temp();
        const elsewhere = temp();
        writeFileSync(join(elsewhere, "target.d.ts"), content);
        symlinkSync(join(elsewhere, "target.d.ts"), join(root, "pen-icons.d.ts"));
        const link = await outputError(
            applyOwnedFile(root, join(root, "pen-icons.d.ts"), `${header}\nnew\n`, {
                check: false,
                header,
            }),
        );
        expect(link.reason).toBe("symlink");
        expect(readFileSync(join(elsewhere, "target.d.ts"), "utf8")).toBe(content);
        symlinkSync(elsewhere, join(root, "src"));
        const parent = await outputError(
            applyOwnedFile(root, join(root, "src/pen-icons.d.ts"), content, {
                check: false,
                header,
            }),
        );
        expect(parent.reason).toBe("symlink");
        expect(readdirSync(elsewhere)).toEqual(["target.d.ts"]);
    });

    test("outside the root, or a directory at the path, is refused", async () => {
        const root = temp();
        const outside = await outputError(
            applyOwnedFile(root, join(root, "../escape.d.ts"), content, { check: false, header }),
        );
        expect(outside.reason).toBe("outside");
        mkdirSync(join(root, "pen-icons.d.ts"));
        const dir = await outputError(
            applyOwnedFile(root, join(root, "pen-icons.d.ts"), content, { check: false, header }),
        );
        expect(dir.reason).toBe("not-a-file");
    });
});

describe("generate and the declaration file", () => {
    const icons = { lucide: ["calendar"] };
    const out = { dir: "icons", targets: ["svg"] };

    test("writes pen-icons.d.ts beside the config; skip writes none", async () => {
        const dir = project({ icons, out });
        const r = await generate({ cwd: dir, check: false });
        expect(r.failures).toEqual([]);
        expect(r.declaration).toEqual({ path: join(dir, "pen-icons.d.ts"), changed: true });
        expect(readFileSync(join(dir, "pen-icons.d.ts"), "utf8")).toBe(
            declarationFile([{ pack: "lucide", name: "calendar" }], ["react", "react-native"]),
        );
        const skip = project({ icons, out });
        const s = await generate({ cwd: skip, check: false, declaration: "skip" });
        expect(s.failures).toEqual([]);
        expect(s.declaration).toBeUndefined();
        expect(existsSync(join(skip, "icons/svg/lucide/calendar.svg"))).toBe(true);
        expect(existsSync(join(skip, "pen-icons.d.ts"))).toBe(false);
    });

    test("check with current outputs and a stale declaration reports only the declaration", async () => {
        const dir = project({ icons, out });
        expect((await generate({ cwd: dir, check: false })).failures).toEqual([]);
        writeFileSync(join(dir, "pen-icons.d.ts"), `${DECLARATION_HEADER}\nstale\n`);
        const r = await generate({ cwd: dir, check: true });
        expect(r.failures).toEqual([]);
        expect(r.changed).toEqual([]);
        expect(r.removed).toEqual([]);
        expect(r.declaration).toEqual({ path: join(dir, "pen-icons.d.ts"), changed: true });
        expect(readFileSync(join(dir, "pen-icons.d.ts"), "utf8")).toBe(
            `${DECLARATION_HEADER}\nstale\n`,
        );
    });

    test("types: a path in src is written; a user's file there stops the whole run", async () => {
        const dir = project({ icons, out, types: "src/pen-icons.d.ts" });
        expect((await generate({ cwd: dir, check: false })).failures).toEqual([]);
        expect(existsSync(join(dir, "src/pen-icons.d.ts"))).toBe(true);
        const mine = project({ icons, out, types: "src/pen-icons.d.ts" });
        mkdirSync(join(mine, "src"));
        writeFileSync(join(mine, "src/pen-icons.d.ts"), "declare const mine: 1;\n");
        const r = await generate({ cwd: mine, check: false });
        expect(r.failures.map((f) => (f.kind === "output" ? f.reason : f.kind))).toEqual([
            "unmanaged",
        ]);
        expect(existsSync(join(mine, "icons"))).toBe(false);
        expect(readFileSync(join(mine, "src/pen-icons.d.ts"), "utf8")).toBe(
            "declare const mine: 1;\n",
        );
    });

    test("types: false writes none", async () => {
        const dir = project({ icons, out, types: false });
        const r = await generate({ cwd: dir, check: false });
        expect(r.failures).toEqual([]);
        expect(r.declaration).toBeUndefined();
        expect(readdirSync(dir).filter((f) => f.endsWith(".d.ts"))).toEqual([]);
    });

    test("an svg-only config whose component names collide fails before anything is written", async () => {
        const dir = project({
            icons: { custom: ["a-b", "a_b"] },
            custom: { dir: "src-icons" },
            out,
        });
        mkdirSync(join(dir, "src-icons"));
        writeFileSync(join(dir, "src-icons/a-b.svg"), BOX_SVG);
        writeFileSync(join(dir, "src-icons/a_b.svg"), BOX_SVG);
        const r = await generate({ cwd: dir, check: false });
        expect(r.failures.map((f) => (f.kind === "icon" ? `${f.pack}/${f.name}` : f.kind))).toEqual(
            ["custom/a-b", "custom/a_b"],
        );
        expect(existsSync(join(dir, "icons"))).toBe(false);
        expect(existsSync(join(dir, "pen-icons.d.ts"))).toBe(false);
        // without a declaration, the same config generates
        writeConfig(dir, {
            icons: { custom: ["a-b", "a_b"] },
            custom: { dir: "src-icons" },
            out,
            types: false,
        });
        expect((await generate({ cwd: dir, check: false })).failures).toEqual([]);
    });

    test("inputs: the config, the custom folder and each custom SVG, also when one is invalid", async () => {
        const dir = project({
            icons: { custom: ["box", "glyph"], lucide: ["calendar"] },
            custom: { dir: "src-icons" },
            out,
        });
        mkdirSync(join(dir, "src-icons"));
        writeFileSync(join(dir, "src-icons/box.svg"), BOX_SVG);
        writeFileSync(join(dir, "src-icons/glyph.svg"), TEXT_SVG);
        const r = await generate({ cwd: dir, check: false });
        expect(r.failures.length).toBe(1);
        expect(r.inputs.files).toContain(join(dir, "pen-icons.config.json"));
        expect(r.inputs.files).toContain(join(dir, "src-icons/box.svg"));
        expect(r.inputs.files).toContain(join(dir, "src-icons/glyph.svg"));
        expect(r.inputs.dirs).toEqual([join(dir, "src-icons")]);
        expect(r.inputs.missing).toContain(join(dir, "pen-icons.config.ts"));
    });
});
