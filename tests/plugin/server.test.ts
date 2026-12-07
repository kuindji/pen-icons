import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, utimesSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { resolveConfig } from "../../src/config/schema.js";
import { drawIcon } from "../../src/draw.js";
import { noticeText } from "../../src/generate/outputs.js";
import { drawRequestFor } from "../../src/generate/request.js";
import { generate } from "../../src/generate/run.js";
import { openPack } from "../../src/packs/index.js";
import type { PackId } from "../../src/packs/ids.js";
import {
    barrelModule,
    iconModule,
    licenceComment,
    markupFor,
    type ModuleFormat,
    svgAsset,
    svgModule,
} from "../../src/plugin/modules.js";
import {
    createIconServer,
    IconLoadError,
    type IconServer,
    type IconServerOptions,
    type Served,
} from "../../src/plugin/server.js";
import { parseSpecifier } from "../../src/plugin/specifier.js";
import { bindStyle } from "../../src/styles/index.js";
import { edit, repo, workspace, writeConfig } from "./workspace.js";

const LUCIDE = { npm: "lucide-static", version: "1.86.0", spdx: "ISC" };
const lucideSvg = (name: string): string =>
    readFileSync(join(repo, "node_modules/lucide-static/icons", `${name}.svg`), "utf8");

const TEXT_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><text x="2" y="20">A</text></svg>';
const BOX_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" fill="none" stroke="black" stroke-width="2"/></svg>';

const quiet: IconServerOptions["log"] = () => undefined;
const server = (root: string, opts: Partial<IconServerOptions> = {}): IconServer =>
    createIconServer({ root, log: quiet, ...opts });

const load = (s: IconServer, spec: string, format: ModuleFormat = "esm"): Promise<Served> => {
    const parsed = parseSpecifier(spec);
    if (parsed === undefined) throw new Error(`${spec} is not ours`);
    return s.load(spec, parsed, format);
};

const code = (served: Served): string => {
    if (!("code" in served)) throw new Error("expected a module, got an asset");
    return served.code;
};

async function loadError(s: IconServer, spec: string): Promise<IconLoadError> {
    try {
        await load(s, spec);
    } catch (e) {
        if (e instanceof IconLoadError) return e;
        throw e;
    }
    throw new Error(`${spec} loaded`);
}

/** The module generate's drawing of a Lucide icon gives, under `config`. */
const lucideModule = (config: Record<string, unknown>, name: string): string =>
    iconModule(
        drawIcon(drawRequestFor(resolveConfig(config), "lucide", name, lucideSvg(name))),
        "react",
        { format: "esm", licence: licenceComment("lucide", LUCIDE) },
    );

const customModule = (config: Record<string, unknown>, name: string, svg: string): string =>
    iconModule(drawIcon(drawRequestFor(resolveConfig(config), "custom", name, svg)), "react", {
        format: "esm",
        licence: licenceComment("custom", null),
    });

describe("the icon server", () => {
    test("serves the component generate would write, with its watch inputs", async () => {
        const config = { seed: "server" };
        const app = workspace(config);
        const ws = resolve(app, "..");
        const served = await load(server(app), "pen-icons/react/lucide/calendar");
        expect(code(served)).toBe(lucideModule(config, "calendar"));
        const pkg = join(ws, "node_modules/lucide-static/package.json");
        expect(served.watch.files).toContain(join(app, "pen-icons.config.json"));
        expect(served.watch.files).toContain(pkg);
        expect(served.watch.files).toContain(realpathSync(pkg));
        expect(
            served.watch.files.some((f) => f.endsWith(join("lucide-static/icons/calendar.svg"))),
        ).toBe(true);
        for (const name of ["pen-icons.config.ts", "pen-icons.config.mjs", "pen-icons.config.js"])
            expect(served.watch.missing).toContain(join(app, name));
        expect(served.watch.missing).toContain(
            join(app, "node_modules/lucide-static/package.json"),
        );
        expect(served.watch.missing).not.toContain(pkg);
        expect(served.watch.dirs).toEqual([]);
    });

    test("a config switched from Pen to Brush serves Brush's drawing on the next load", async () => {
        const app = workspace({ seed: "server" });
        const s = server(app);
        const kept = code(await load(s, "pen-icons/react/lucide/calendar"));
        writeConfig(app, { seed: "server", style: "brush" });
        const next = code(await load(s, "pen-icons/react/lucide/calendar"));
        expect(next).not.toBe(kept);
        // built here, not through the server's config path
        const icon = drawIcon({
            svg: lucideSvg("calendar"),
            pack: "lucide",
            name: "calendar",
            style: bindStyle("brush", {}),
            seed: "server",
            idPrefix: "pi-lucide-calendar",
        });
        expect(next).toBe(
            iconModule(icon, "react", { format: "esm", licence: licenceComment("lucide", LUCIDE) }),
        );
    });

    test("the alias, cjs and react-native", async () => {
        const config = { seed: "server" };
        const s = server(workspace(config));
        const icon = drawIcon(
            drawRequestFor(resolveConfig(config), "lucide", "calendar", lucideSvg("calendar")),
        );
        const licence = licenceComment("lucide", LUCIDE);
        expect(code(await load(s, "~pen-icons/react/lucide/calendar", "cjs"))).toBe(
            iconModule(icon, "react", { format: "cjs", licence }),
        );
        expect(code(await load(s, "pen-icons/react-native/lucide/calendar"))).toBe(
            iconModule(icon, "react-native", { format: "esm", licence }),
        );
        expect(code(await load(s, "pen-icons/svg/lucide/calendar"))).toBe(
            svgModule(markupFor(icon, undefined), { format: "esm", licence }),
        );
    });

    test("a config file created above the one in use takes over on the next load", async () => {
        const app = workspace({ seed: "json" });
        const s = server(app);
        expect(code(await load(s, "pen-icons/react/lucide/calendar"))).toBe(
            lucideModule({ seed: "json" }, "calendar"),
        );
        edit(join(app, "pen-icons.config.ts"), 'export default { seed: "ts" };\n');
        expect(code(await load(s, "pen-icons/react/lucide/calendar"))).toBe(
            lucideModule({ seed: "ts" }, "calendar"),
        );
    });

    test("svg ?url gives an asset named by pack, name and size", async () => {
        const config = { seed: "server", sizes: [16, 24] };
        const s = server(workspace(config));
        const served = await load(s, "pen-icons/svg/lucide/calendar?size=16&url");
        if (!("asset" in served)) throw new Error("expected an asset");
        const icon = drawIcon(
            drawRequestFor(resolveConfig(config), "lucide", "calendar", lucideSvg("calendar")),
        );
        const licence = licenceComment("lucide", LUCIDE);
        expect(served.asset).toEqual({
            name: "lucide-calendar.16.svg",
            source: svgAsset(markupFor(icon, 16), licence),
            licence,
        });
        const plain = await load(s, "pen-icons/svg/lucide/calendar?url");
        if (!("asset" in plain)) throw new Error("expected an asset");
        expect(plain.asset.name).toBe("lucide-calendar.svg");
        expect(plain.asset.source).toBe(svgAsset(markupFor(icon, undefined), licence));
    });

    test("without a config file: the defaults; custom and the barrel need a config", async () => {
        const app = workspace(undefined);
        const s = server(app);
        expect(code(await load(s, "pen-icons/react/lucide/calendar"))).toBe(
            lucideModule({}, "calendar"),
        );
        const custom = await loadError(s, "pen-icons/react/custom/ring");
        expect(custom.message).toStartWith("pen-icons/react/custom/ring: ");
        expect(custom.message).toContain("custom.dir");
        const barrel = await loadError(s, "pen-icons/react");
        expect(barrel.message).toStartWith("pen-icons/react: ");
        expect(barrel.message).toContain("icons");
        expect((await s.config()).path).toBeUndefined();
    });

    test("without a config file, one line is logged per process, however many servers", () => {
        const one = workspace(undefined);
        const two = workspace(undefined);
        const script = join(one, "log-once.ts");
        writeFileSync(
            script,
            `import { createIconServer } from ${JSON.stringify(join(repo, "src/plugin/server.ts"))};
import { parseSpecifier } from ${JSON.stringify(join(repo, "src/plugin/specifier.ts"))};
const logs: string[] = [];
const spec = "pen-icons/react/lucide/calendar";
for (const root of [${JSON.stringify(one)}, ${JSON.stringify(two)}, ${JSON.stringify(one)}]) {
    const s = createIconServer({ root, log: (line) => logs.push(line) });
    await s.load(spec, parseSpecifier(spec)!, "esm");
    await s.load(spec, parseSpecifier(spec)!, "esm");
}
console.log(JSON.stringify(logs));
`,
        );
        const r = spawnSync("bun", [script], { encoding: "utf8", cwd: one });
        expect(r.status).toBe(0);
        expect(JSON.parse(r.stdout) as string[]).toEqual([
            `Pen Icons (https://pen-icons.bearingkind.com): no pen-icons.config.ts in ${one}; drawing with the default seed. A config with a seed of your own makes the set yours.`,
        ]);
    });

    test("a misspelt icon and an unreadable SVG fail with generate's messages", async () => {
        const app = workspace({ custom: { dir: "icons-src" } });
        writeFileSync(join(app, "icons-src/glyph.svg"), TEXT_SVG);
        const s = server(app);
        const missing = await loadError(s, "pen-icons/react/lucide/calender");
        expect(missing).toBeInstanceOf(IconLoadError);
        expect(missing.specifier).toBe("pen-icons/react/lucide/calender");
        expect(missing.message).toStartWith("pen-icons/react/lucide/calender: ");
        expect(missing.message).toContain('the lucide pack has no icon "calender"');
        const glyph = await loadError(s, "pen-icons/react/custom/glyph");
        expect(glyph.message).toStartWith(
            "pen-icons/react/custom/glyph: icons-src/glyph.svg: text#0: ",
        );
        expect(glyph.watch.files).toContain(join(app, "icons-src/glyph.svg"));
        expect(glyph.watch.files).toContain(join(app, "pen-icons.config.json"));
    });

    test("fileChanged: the config reloads, a custom SVG drops its modules, anything else is none", async () => {
        const app = workspace({ seed: "one", custom: { dir: "icons-src" } });
        const s = server(app);
        const calendar = code(await load(s, "pen-icons/react/lucide/calendar"));
        const ring = code(await load(s, "pen-icons/react/custom/ring"));
        writeConfig(app, { seed: "two", custom: { dir: "icons-src" } });
        expect(s.fileChanged(join(app, "pen-icons.config.json"))).toBe("config");
        const calendar2 = code(await load(s, "pen-icons/react/lucide/calendar"));
        expect(calendar2).not.toBe(calendar);
        expect(calendar2).toBe(lucideModule({ seed: "two" }, "calendar"));
        const ring2 = code(await load(s, "pen-icons/react/custom/ring"));
        expect(ring2).not.toBe(ring);
        edit(join(app, "icons-src/ring.svg"), BOX_SVG);
        expect(s.fileChanged(join(app, "icons-src/ring.svg"))).toBe("icon");
        expect(code(await load(s, "pen-icons/react/custom/ring"))).toBe(
            customModule({ seed: "two" }, "ring", BOX_SVG),
        );
        expect(code(await load(s, "pen-icons/react/lucide/calendar"))).toBe(calendar2);
        expect(s.fileChanged("/elsewhere/file.svg")).toBe("none");
    });

    test("barrel: the listed icons; a component name collision fails it", async () => {
        const app = workspace({ icons: { lucide: ["calendar"], "tabler-filled": ["heart"] } });
        const s = server(app);
        expect(code(await load(s, "pen-icons/react"))).toBe(
            barrelModule(
                "react",
                [
                    { pack: "lucide", name: "calendar" },
                    { pack: "tabler-filled", name: "heart" },
                ],
                "esm",
            ),
        );
        expect(code(await load(s, "~pen-icons/react-native", "cjs"))).toBe(
            barrelModule(
                "react-native",
                [
                    { pack: "lucide", name: "calendar" },
                    { pack: "tabler-filled", name: "heart" },
                ],
                "cjs",
            ),
        );
        writeConfig(app, { icons: { lucide: ["a-b", "a_b"] } });
        const clash = await loadError(s, "pen-icons/react");
        expect(clash.message).toStartWith("pen-icons/react: ");
        expect(clash.message).toContain("lucide/a-b");
        expect(clash.message).toContain("lucide/a_b");
        expect(clash.message).toContain("component name");
    });

    test("barrel: a listed pack that is not installed fails it", async () => {
        const app = workspace(
            { icons: { lucide: ["calendar"], tabler: ["calendar"] } },
            { packs: ["lucide-static"] },
        );
        const e = await loadError(server(app), "pen-icons/react");
        expect(e.message).toStartWith("pen-icons/react: ");
        expect(e.message).toContain("@tabler/icons");
        expect(e.watch.missing).toContain(join(app, "node_modules/@tabler/icons/package.json"));
    });

    test('barrel with custom "*": a new SVG is exported on the next load', async () => {
        const app = workspace({ icons: { custom: "*" }, custom: { dir: "icons-src" } });
        const s = server(app);
        const first = await load(s, "pen-icons/react");
        expect(code(first)).toContain("CustomRing");
        expect(code(first)).not.toContain("CustomBox");
        expect(first.watch.dirs).toEqual([join(app, "icons-src")]);
        writeFileSync(join(app, "icons-src/box.svg"), BOX_SVG);
        const second = code(await load(s, "pen-icons/react"));
        expect(second).toContain("CustomBox");
        expect(second).toContain("CustomRing");
    });

    test("revalidate: false keeps the first config, listing and drawings", async () => {
        const config = { seed: "frozen", icons: { custom: "*" }, custom: { dir: "icons-src" } };
        const app = workspace(config);
        const original = readFileSync(join(app, "icons-src/ring.svg"), "utf8");
        const s = server(app, { revalidate: false });
        const ring = code(await load(s, "pen-icons/react/custom/ring"));
        expect(ring).toBe(customModule(config, "ring", original));
        const barrel = code(await load(s, "pen-icons/react"));
        edit(join(app, "icons-src/ring.svg"), BOX_SVG);
        writeFileSync(join(app, "icons-src/box.svg"), BOX_SVG);
        writeConfig(app, { ...config, seed: "thawed" });
        expect(code(await load(s, "pen-icons/react/custom/ring"))).toBe(ring);
        expect(code(await load(s, "pen-icons/react"))).toBe(barrel);
        // the markup of the same icon, never loaded before, is the original drawing too
        const icon = drawIcon(drawRequestFor(resolveConfig(config), "custom", "ring", original));
        expect(code(await load(s, "pen-icons/svg/custom/ring"))).toBe(
            svgModule(markupFor(icon, undefined), {
                format: "esm",
                licence: licenceComment("custom", null),
            }),
        );
    });

    test("moving custom.dir or editing a custom SVG is seen without fileChanged", async () => {
        const app = workspace({ custom: { dir: "icons-src" } });
        mkdirSync(join(app, "icons-two"));
        writeFileSync(join(app, "icons-two/ring.svg"), BOX_SVG);
        const s = server(app);
        const original = readFileSync(join(app, "icons-src/ring.svg"), "utf8");
        expect(code(await load(s, "pen-icons/react/custom/ring"))).toBe(
            customModule({}, "ring", original),
        );
        writeConfig(app, { custom: { dir: "icons-two" } });
        expect(code(await load(s, "pen-icons/react/custom/ring"))).toBe(
            customModule({}, "ring", BOX_SVG),
        );
        edit(join(app, "icons-two/ring.svg"), original);
        expect(code(await load(s, "pen-icons/react/custom/ring"))).toBe(
            customModule({}, "ring", original),
        );
        edit(join(app, "icons-two/ring.svg"), TEXT_SVG);
        const e = await loadError(s, "pen-icons/react/custom/ring");
        expect(e.watch.files).toContain(join(app, "icons-two/ring.svg"));
    });

    test("a load that finishes after a reload is not kept", async () => {
        const app = workspace({ seed: "one", custom: { dir: "icons-src" } });
        const svg = readFileSync(join(app, "icons-src/ring.svg"), "utf8");
        let entered!: () => void;
        const inside = new Promise<void>((r) => (entered = r));
        let release!: () => void;
        const gate = new Promise<void>((r) => (release = r));
        let pause = true;
        const s = server(app, {
            read: async (pack, name) => {
                if (pause) {
                    pause = false;
                    entered();
                    await gate;
                }
                return pack.read(name);
            },
        });
        const first = load(s, "pen-icons/react/custom/ring");
        await inside;
        writeConfig(app, { seed: "two", custom: { dir: "icons-src" } });
        const second = code(await load(s, "pen-icons/react/custom/ring"));
        expect(second).toBe(customModule({ seed: "two" }, "ring", svg));
        release();
        expect(code(await first)).toBe(customModule({ seed: "one" }, "ring", svg));
        expect(code(await load(s, "pen-icons/react/custom/ring"))).toBe(second);
    });

    test("an edited custom SVG is drawn once when several targets load it at once", async () => {
        const app = workspace({ custom: { dir: "icons-src" } });
        let reads = 0;
        const s = server(app, {
            read: async (pack, name) => {
                reads++;
                return pack.read(name);
            },
        });
        const specs = [
            "pen-icons/react/custom/ring",
            "pen-icons/react-native/custom/ring",
            "pen-icons/svg/custom/ring",
        ];
        const all = (): Promise<Served[]> =>
            Promise.all(
                // many at once, so that several find the stale drawing before any replaces it
                Array.from({ length: 8 }, () =>
                    specs.flatMap((spec) => [load(s, spec, "esm"), load(s, spec, "cjs")]),
                ).flat(),
            );
        await all();
        expect(reads).toBe(1);
        const original = readFileSync(join(app, "icons-src/ring.svg"), "utf8");
        // the race is not certain in one round
        for (let round = 0; round < 10; round++) {
            const svg = round % 2 === 0 ? BOX_SVG : original;
            edit(join(app, "icons-src/ring.svg"), svg);
            reads = 0;
            const served = await all();
            expect({ round, reads }).toEqual({ round, reads: 1 });
            expect(code(served[0] as Served)).toBe(customModule({}, "ring", svg));
        }
    });

    test("an override of an icon no module uses fails nothing", async () => {
        const config = { overrides: { "lucide/not-an-icon": { hatch: "none" } } };
        const s = server(workspace(config));
        expect(code(await load(s, "pen-icons/react/lucide/calendar"))).toBe(
            lucideModule(config, "calendar"),
        );
    });

    test("a config error fails every load with its message", async () => {
        const app = workspace({ seed: 3 });
        const s = server(app);
        for (const spec of ["pen-icons/react/lucide/calendar", "pen-icons/react"]) {
            const e = await loadError(s, spec);
            expect(e.message).toStartWith(`${spec}: seed: `);
            expect(e.message).toContain(join(app, "pen-icons.config.json"));
            expect(e.watch.files).toContain(join(app, "pen-icons.config.json"));
        }
        await expect(s.config()).rejects.toThrow("seed");
        writeConfig(app, { seed: "fixed" });
        expect(code(await load(s, "pen-icons/react/lucide/calendar"))).toBe(
            lucideModule({ seed: "fixed" }, "calendar"),
        );
    });
});

describe("the icon server under review (section 2)", () => {
    test("a config import edited while the config evaluates is seen by a later load", async () => {
        const app = workspace(undefined);
        edit(join(app, "seed.mjs"), 'export const seed = "one";\n');
        edit(
            join(app, "pen-icons.config.mjs"),
            'import { seed } from "./seed.mjs";\nawait new Promise((r) => setTimeout(r, 600));\nexport default { seed };\n',
        );
        const s = server(app);
        const first = load(s, "pen-icons/react/lucide/calendar");
        // seed.mjs has been read by now; the config is still waiting
        await Bun.sleep(300);
        writeFileSync(join(app, "seed.mjs"), 'export const seed = "two";\n');
        expect(code(await first)).toBe(lucideModule({ seed: "one" }, "calendar"));
        expect(code(await load(s, "pen-icons/react/lucide/calendar"))).toBe(
            lucideModule({ seed: "two" }, "calendar"),
        );
    });

    test("a file reported changed while the config loads makes the next load check again", async () => {
        const app = workspace(undefined);
        writeFileSync(join(app, "seed.mjs"), 'export const seed = "one";\n');
        writeFileSync(
            join(app, "pen-icons.config.mjs"),
            'import { seed } from "./seed.mjs";\nawait new Promise((r) => setTimeout(r, 600));\nexport default { seed };\n',
        );
        const old = Date.now() / 1000 - 3600;
        utimesSync(join(app, "pen-icons.config.mjs"), old, old);
        const s = server(app);
        const first = load(s, "pen-icons/react/lucide/calendar");
        await Bun.sleep(300);
        // an edit whose mtime says it is older than the load
        writeFileSync(join(app, "seed.mjs"), 'export const seed = "two";\n');
        utimesSync(join(app, "seed.mjs"), old, old);
        expect(s.fileChanged(join(app, "seed.mjs"))).toBe("none");
        await first;
        expect(code(await load(s, "pen-icons/react/lucide/calendar"))).toBe(
            lucideModule({ seed: "two" }, "calendar"),
        );
    });

    test("fileChanged during a stamp check never makes a load fail", async () => {
        const app = workspace({ seed: "one" });
        const s = server(app);
        await load(s, "pen-icons/react/lucide/calendar");
        for (let i = 0; i < 40; i++) {
            const pending = load(s, "pen-icons/react/lucide/calendar");
            for (let j = 0; j < i % 8; j++) await new Promise((r) => setImmediate(r));
            s.fileChanged(join(app, "pen-icons.config.json"));
            expect(code(await pending)).toBe(lucideModule({ seed: "one" }, "calendar"));
        }
    });

    test("a config whose missing import is created loads on the next load", async () => {
        const app = workspace(undefined);
        writeFileSync(
            join(app, "pen-icons.config.mjs"),
            'import { seed } from "./seed.mjs";\nexport default { seed };\n',
        );
        const s = server(app);
        const e = await loadError(s, "pen-icons/react/lucide/calendar");
        expect(e.message).toContain("seed.mjs");
        writeFileSync(join(app, "seed.mjs"), 'export const seed = "found";\n');
        expect(code(await load(s, "pen-icons/react/lucide/calendar"))).toBe(
            lucideModule({ seed: "found" }, "calendar"),
        );
    });

    test("revalidate: false keeps one barrel listing for every format and target", async () => {
        const app = workspace({ icons: { custom: "*" }, custom: { dir: "icons-src" } });
        const s = server(app, { revalidate: false });
        expect(code(await load(s, "pen-icons/react"))).not.toContain("CustomBox");
        writeFileSync(join(app, "icons-src/box.svg"), BOX_SVG);
        expect(code(await load(s, "pen-icons/react", "cjs"))).not.toContain("CustomBox");
        expect(code(await load(s, "pen-icons/react-native"))).not.toContain("CustomBox");
    });
});

describe("the licence notice", () => {
    test("noticeText is what generate writes to NOTICE.md", async () => {
        const app = workspace({
            icons: {
                lucide: ["calendar"],
                tabler: ["calendar"],
                "tabler-filled": ["heart"],
                custom: ["ring"],
            },
            custom: { dir: "icons-src" },
            out: { dir: "icons", targets: ["svg"] },
        });
        const report = await generate({ cwd: app, check: false });
        expect(report.failures).toEqual([]);
        const packs: Parameters<typeof noticeText>[0] = {};
        for (const id of ["lucide", "tabler", "tabler-filled", "custom"] as PackId[]) {
            const pack = await openPack(id, { baseDir: app, customDir: "icons-src" });
            packs[id] = { version: pack.version, license: pack.license };
        }
        expect(noticeText(packs)).toBe(readFileSync(join(app, "icons/NOTICE.md"), "utf8"));
    });

    test("noticeFor names the given packs only", async () => {
        const s = server(workspace({ custom: { dir: "icons-src" } }));
        expect(await s.noticeFor([])).toBeUndefined();
        const text = await s.noticeFor(["lucide", "custom"]);
        const lucideLicence = readFileSync(
            join(repo, "node_modules/lucide-static/LICENSE"),
            "utf8",
        );
        expect(text).toContain(lucideLicence.trim());
        expect(text).toContain("## lucide");
        expect(text).toContain("## custom");
        expect(text).toContain("Your own SVGs: your licence.");
        expect(text).not.toContain("## tabler");
    });
});
