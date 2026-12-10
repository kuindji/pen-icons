// The built, packed package under Node: golden output, math bits, config reloading, and the core in a
// browser-like sandbox (plan Review Focus 5).

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
    cpSync,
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
import { installPacked, must, packedPackage } from "./packed.js";
import { buildConfigurator } from "../scripts/build-configurator.js";
import { drawIcon } from "../src/draw.js";
import { bindStyle, STYLE_NAMES, type StyleName } from "../src/styles/index.js";
import { GOLDEN_CASES, type StyleCase, TABLER_FILLED_HEART } from "./styles/cases.js";
import { casePrefix, readCase, styleGoldenEntries } from "./styles/helpers.js";

const repo = resolve(import.meta.dir, "..");
const tmp = mkdtempSync(join(tmpdir(), "pen-icons-package-"));
const projectDir = join(tmp, "project");
const nodeModules = join(projectDir, "node_modules");
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/** Node's absolute path, from the PATH this test runs with. */
function nodePath(): string {
    const r = spawnSync(process.platform === "win32" ? "where" : "which", ["node"], {
        encoding: "utf8",
    });
    const path = r.stdout.split("\n")[0]?.trim() ?? "";
    if (r.status !== 0 || path === "") throw new Error("node is not on PATH");
    return path;
}
const node = nodePath();

const runNode = (args: string[], cwd = projectDir) =>
    spawnSync(node, args, { cwd, encoding: "utf8", timeout: 120_000 });

const GOLDEN = GOLDEN_CASES;

/** The golden table (`tests/fixtures/golden/styles.json`): key → SHA-256 of the body. */
const STYLE_TABLE = JSON.parse(
    readFileSync(join(repo, "tests/fixtures/golden/styles.json"), "utf8"),
) as Record<string, string>;

/** Every table entry as the packed package draws it: style, case, the SVG text, size and id prefix. */
const STYLE_ENTRIES = styleGoldenEntries(STYLE_NAMES.filter((n) => n !== "pen")).map((e) => ({
    key: e.key,
    style: e.style,
    pack: e.case.pack,
    name: e.case.name,
    svg: readCase(e.case),
    idPrefix: casePrefix(e.case),
    size: e.size ?? null,
}));

/** Draws each entry (`entries`, as STYLE_ENTRIES) with the package's `drawIcon`: key → body. */
const DRAW_ENTRIES = `(entries, { bindStyle, drawIcon }) => {
    const out = {};
    for (const e of entries) {
        const icon = drawIcon({
            svg: e.svg,
            pack: e.pack,
            name: e.name,
            style: bindStyle(e.style, {}),
            seed: "golden",
            idPrefix: e.idPrefix,
            ...(e.size === null ? {} : { sizes: [16, 24] }),
        });
        out[e.key] = icon.drawings.find((d) => (d.size ?? null) === e.size).body;
    }
    return out;
}`;

/** One animated case per animation kind (boil in two styles). */
const ANIM_CASES: readonly { style: StyleName; c: StyleCase }[] = [
    { style: "pen", c: GOLDEN_CASES.find((g) => g.name === "ring") as StyleCase },
    { style: "stamp", c: TABLER_FILLED_HEART },
    { style: "neon", c: TABLER_FILLED_HEART },
    { style: "constellation", c: GOLDEN_CASES.find((g) => g.name === "crossing") as StyleCase },
    { style: "wind", c: TABLER_FILLED_HEART },
];
const ANIM_ENTRIES = ANIM_CASES.map(({ style, c }) => ({
    key: `${style}/${c.pack}/${c.name}`,
    style,
    pack: c.pack,
    name: c.name,
    svg: readCase(c),
    idPrefix: casePrefix(c),
}));
const ANIM_SETTINGS = { strength: 0.4, speed: 1.5 };

/** Draws each animated entry with the package's `drawIcon`: key → its CSS and its drawings' animated bodies. */
const DRAW_ANIM = `(entries, { bindStyle, drawIcon }) => {
    const out = {};
    for (const e of entries) {
        const icon = drawIcon({
            svg: e.svg,
            pack: e.pack,
            name: e.name,
            style: bindStyle(e.style, {}),
            seed: "golden",
            idPrefix: e.idPrefix,
            sizes: [16, 24],
            animate: ${JSON.stringify(ANIM_SETTINGS)},
        });
        out[e.key] = { css: icon.animation.css, animated: icon.drawings.map((d) => d.animated) };
    }
    return out;
}`;

/** The same, drawn here under Bun from the source: what Node and the sandbox must reproduce byte for byte. */
const ANIM_EXPECTED = Object.fromEntries(
    ANIM_ENTRIES.map((e) => {
        const icon = drawIcon({
            svg: e.svg,
            pack: e.pack,
            name: e.name,
            style: bindStyle(e.style, {}),
            seed: "golden",
            idPrefix: e.idPrefix,
            sizes: [16, 24],
            animate: ANIM_SETTINGS,
        });
        return [
            e.key,
            { css: icon.animation?.css, animated: icon.drawings.map((d) => d.animated) },
        ];
    }),
);

beforeAll(() => {
    installPacked(projectDir);
    mkdirSync(join(nodeModules, ".bin"), { recursive: true });
    for (const dep of ["clipper-lib", "fast-xml-parser", "jiti", "lucide-static", "@tabler"])
        symlinkSync(join(repo, "node_modules", dep), join(nodeModules, dep));
    symlinkSync("../pen-icons/dist/cli/bin.js", join(nodeModules, ".bin/pen-icons"));
    writeFileSync(join(projectDir, "package.json"), '{ "name": "app", "private": true }\n');
    cpSync(join(repo, "tests/fixtures/custom"), join(projectDir, "custom-src"), {
        recursive: true,
    });
    // a compiled CommonJS module with a default export, default-imported by the .ts config
    writeFileSync(
        join(projectDir, "shared.cjs"),
        'Object.defineProperty(exports, "__esModule", { value: true });\nexports.default = { seed: "golden" };\n',
    );
    const lists: Record<string, string[]> = {};
    for (const g of GOLDEN) (lists[g.pack] ??= []).push(g.name);
    writeFileSync(
        join(projectDir, "pen-icons.config.ts"),
        `import { defineConfig } from "pen-icons";
import shared from "./shared.cjs";

export default defineConfig({
    seed: shared.seed,
    icons: ${JSON.stringify(lists)},
    custom: { dir: "./custom-src" },
    out: { dir: "./icons", targets: ["svg"], idPrefix: "pi" },
});
`,
    );
}, 180_000);

function snapshot(dir: string): Map<string, { data: string; mtimeMs: number }> {
    const out = new Map<string, { data: string; mtimeMs: number }>();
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

describe("the packed package under Node", () => {
    test("node is at least 20", () => {
        const r = runNode(["--version"]);
        const major = Number(/^v(\d+)\./.exec(r.stdout.trim())?.[1]);
        expect(major).toBeGreaterThanOrEqual(20);
    });

    test("pen-icons generate with a .ts config reproduces the goldens", () => {
        const r = runNode([join(nodeModules, ".bin/pen-icons"), "generate"]);
        expect(r.stderr).toBe("");
        expect(r.status).toBe(0);
        expect(r.stdout.split("\n")[0]).toBe("Pen Icons · https://pen-icons.bearingkind.com");
        for (const g of GOLDEN) {
            const file = readFileSync(
                join(projectDir, `icons/svg/${g.pack}/${g.name}.svg`),
                "utf8",
            );
            const golden = readFileSync(
                join(repo, `tests/fixtures/golden/${g.pack}-${g.name}.svg`),
                "utf8",
            );
            expect(file.slice(file.indexOf("\n") + 1)).toBe(golden);
        }
    }, 120_000);

    test("every style's golden table entry, drawn by the packed package", () => {
        writeFileSync(join(projectDir, "style-entries.json"), JSON.stringify(STYLE_ENTRIES));
        writeFileSync(
            join(projectDir, "style-golden.mjs"),
            `import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import * as core from "pen-icons";
const draw = ${DRAW_ENTRIES};
const bodies = draw(JSON.parse(readFileSync("style-entries.json", "utf8")), core);
const out = {};
for (const [key, body] of Object.entries(bodies)) out[key] = createHash("sha256").update(body).digest("hex");
process.stdout.write(JSON.stringify(out));
`,
        );
        const r = runNode(["style-golden.mjs"]);
        expect({ status: r.status, stderr: r.stderr }).toEqual({ status: 0, stderr: "" });
        expect(JSON.parse(r.stdout)).toEqual(STYLE_TABLE);
    }, 120_000);

    test("animated drawings, drawn by the packed package, match Bun's byte for byte", () => {
        for (const v of Object.values(ANIM_EXPECTED)) {
            expect(v.css?.length ?? 0).toBeGreaterThan(0);
            for (const a of v.animated) expect(a?.length ?? 0).toBeGreaterThan(0);
        }
        writeFileSync(join(projectDir, "anim-entries.json"), JSON.stringify(ANIM_ENTRIES));
        writeFileSync(
            join(projectDir, "anim.mjs"),
            `import { readFileSync } from "node:fs";
import * as core from "pen-icons";
const draw = ${DRAW_ANIM};
process.stdout.write(JSON.stringify(draw(JSON.parse(readFileSync("anim-entries.json", "utf8")), core)));
`,
        );
        const r = runNode(["anim.mjs"]);
        expect({ status: r.status, stderr: r.stderr }).toEqual({ status: 0, stderr: "" });
        expect(JSON.parse(r.stdout)).toEqual(ANIM_EXPECTED);
    }, 120_000);

    test("a user NOTICE.md in out.dir: exit 1, named, nothing changed", () => {
        const dir = join(projectDir, "icons");
        rmSync(dir, { recursive: true, force: true });
        mkdirSync(dir);
        writeFileSync(join(dir, "NOTICE.md"), "# Our notices\n");
        const before = snapshot(dir);
        const r = runNode([join(nodeModules, ".bin/pen-icons"), "generate"]);
        expect(r.status).toBe(1);
        expect(r.stdout + r.stderr).toContain("NOTICE.md");
        expect(snapshot(dir)).toEqual(before);
        rmSync(dir, { recursive: true, force: true });
    }, 120_000);

    test("mathBits reproduces the fixture's bit patterns", () => {
        const fixture = JSON.parse(
            readFileSync(join(repo, "tests/fixtures/math-bits.json"), "utf8"),
        ) as { inputs: number[]; bits: string[] };
        writeFileSync(
            join(projectDir, "bits.mjs"),
            `import { mathBits } from "pen-icons";
process.stdout.write(JSON.stringify(mathBits(${JSON.stringify(fixture.inputs)})));
`,
        );
        const r = runNode(["bits.mjs"]);
        expect(r.stderr).toBe("");
        expect(JSON.parse(r.stdout)).toEqual(fixture.bits);
    });

    test("loadConfig sees an imported module change between loads", () => {
        const dir = join(projectDir, "reload");
        mkdirSync(dir);
        writeFileSync(join(dir, "seed.mjs"), 'export const seed = "one";\n');
        writeFileSync(
            join(dir, "pen-icons.config.mjs"),
            `import { seed } from "./seed.mjs";
export default { seed, icons: { lucide: ["calendar"] }, out: { dir: "x", targets: ["svg"] } };
`,
        );
        writeFileSync(
            join(projectDir, "reload.mjs"),
            `import { writeFileSync } from "node:fs";
import { loadConfig } from "pen-icons/node";
const a = await loadConfig(${JSON.stringify(dir)});
writeFileSync(${JSON.stringify(join(dir, "seed.mjs"))}, 'export const seed = "two";\\n');
const b = await loadConfig(${JSON.stringify(dir)});
process.stdout.write(JSON.stringify([a.config.seed, b.config.seed]));
`,
        );
        const r = runNode(["reload.mjs"]);
        expect(r.stderr).toBe("");
        expect(JSON.parse(r.stdout)).toEqual(["one", "two"]);
    }, 60_000);

    test("a .ts config's imports mean the same under Node and Bun", () => {
        const dir = join(projectDir, "interop");
        mkdirSync(dir);
        writeFileSync(
            join(dir, "shared.cjs"),
            'Object.defineProperty(exports, "__esModule", { value: true });\nexports.default = { seed: "golden" };\nexports.extra = "x";\n',
        );
        writeFileSync(join(dir, "plain.cjs"), 'module.exports = { seed: "plain" };\n');
        // bundler-style CommonJS (esbuild, tsup, bun): Node's export scan does not see this __esModule
        writeFileSync(
            join(dir, "bundled.cjs"),
            'var e = Object.defineProperty({}, "__esModule", { value: true });\ne.default = { seed: "bundled" };\nmodule.exports = e;\n',
        );
        // an ES module whose default export merely looks like compiled CommonJS
        writeFileSync(
            join(dir, "weird.mjs"),
            'export default { __esModule: true, seed: "release" };\nexport const named = "n";\nexport const __esModule = true;\n',
        );
        writeFileSync(
            join(dir, "pen-icons.config.ts"),
            `#!/usr/bin/env node
/* a banner */
"a'b" /* a comment before the semicolon */;
"a line \\
continuation";
'use strict';
"left" /* a comment */ + "*/;right";
import shared, { extra } from "./shared.cjs";
import * as ns from "./shared.cjs";
import plain from "./plain.cjs";
import bundled from "./bundled.cjs";
import weird, { named } from "./weird.mjs";
// a module binding named like a global: nothing may read it before it is initialised
const globalThis = { tag: "local" };
function mode(this: unknown): string {
    return this === undefined ? "strict" : "sloppy";
}
const dyn = await import("./weird.mjs");
const dynCjs = await import("./shared.cjs");
export default {
    seed: [shared.seed, extra, ns.default.seed, plain.seed, bundled.seed, weird.seed, named, mode(), dyn.default.seed, dyn.named, dynCjs.default.seed, globalThis.tag, Object.isExtensible(ns), Object.isExtensible(dynCjs), dynCjs === (await import("./shared.cjs"))].join("|"),
    icons: { lucide: ["calendar"] },
    out: { dir: "x", targets: ["svg"] },
};
`,
        );
        writeFileSync(
            join(projectDir, "interop.mjs"),
            `import { loadConfig } from "pen-icons/node";
const c = await loadConfig(${JSON.stringify(dir)});
process.stdout.write(c.config.seed);
`,
        );
        const expected =
            "golden|x|golden|plain|bundled|release|n|strict|release|n|golden|local|false|false|true";
        const viaNode = runNode(["interop.mjs"]);
        expect(viaNode.stderr).toBe("");
        expect(viaNode.stdout).toBe(expected);
        const viaBun = spawnSync("bun", ["interop.mjs"], { cwd: projectDir, encoding: "utf8" });
        expect(viaBun.stderr).toBe("");
        expect(viaBun.stdout).toBe(expected);
    }, 60_000);

    test("loadPluginConfig records the files a config imports, on Node 20.19, 22.12, 26 and this Node", () => {
        const base = join(projectDir, "deps");
        const write = (rel: string, text: string): void => {
            mkdirSync(join(base, rel, ".."), { recursive: true });
            writeFileSync(join(base, rel), text);
        };
        write("esm/seed.mjs", 'export const seed = "one";\n');
        write(
            "esm/pen-icons.config.mjs",
            'import { seed } from "./seed.mjs";\nexport default { seed };\n',
        );
        write("cjs/seed.cjs", 'module.exports = "two";\n');
        write("cjs/pen-icons.config.js", 'module.exports = { seed: require("./seed.cjs") };\n');
        write("ts/lib/seed.ts", 'export const seed: string = "three";\n');
        write("ts/lib/sizes.json", "[24]\n");
        write("ts/node_modules/pkg/index.js", "module.exports = 1;\n");
        write(
            "ts/pen-icons.config.ts",
            'import { seed } from "./lib/seed.ts";\nimport "./lib/sizes.json";\nimport one from "pkg";\nexport default { seed: seed + one };\n',
        );
        write("broken/seed.cjs", 'throw new Error("broken seed");\n');
        write(
            "broken/pen-icons.config.mjs",
            'import { createRequire } from "node:module";\nconst require = createRequire(import.meta.url);\nexport default { seed: require("./seed.cjs") };\n',
        );
        write("stuck/seed.mjs", "for (;;) {}\nexport const seed = 's';\n");
        write(
            "stuck/pen-icons.config.mjs",
            'import { seed } from "./seed.mjs";\nexport default { seed };\n',
        );
        write("query/seed.mjs", 'export const seed = "q";\n');
        write(
            "query/packages/shared/package.json",
            '{ "name": "shared", "type": "module", "exports": "./index.js" }',
        );
        write("query/packages/shared/index.js", 'export const tail = "w";\n');
        mkdirSync(join(base, "query/node_modules"));
        symlinkSync(join(base, "query/packages/shared"), join(base, "query/node_modules/shared"));
        write(
            "query/pen-icons.config.mjs",
            'import { tail } from "shared";\nconst { seed } = await import("./seed.mjs?build");\nexport default { seed: seed + tail };\n',
        );
        write("required/palette.mjs", 'export const c = "pal";\n');
        write("required/seed.mjs", 'import { c } from "./palette.mjs";\nexport const seed = c;\n');
        write(
            "required/pen-icons.config.mjs",
            'import { createRequire } from "node:module";\nconst require = createRequire(import.meta.url);\nexport default { seed: require("./seed.mjs").seed };\n',
        );
        writeFileSync(
            join(projectDir, "deps.mjs"),
            `import { relative } from "node:path";
import { realpathSync } from "node:fs";
import { loadPluginConfig } from "pen-icons/node";
const base = realpathSync(${JSON.stringify(base)});
const rel = (list) => list.map((p) => relative(base, p));
const out = { registerHooks: typeof (await import("node:module")).registerHooks === "function" };
for (const name of ["esm", "cjs", "ts", "broken", "stuck", "query", "required"]) {
    try {
        const c = await loadPluginConfig(base + "/" + name, undefined, name === "stuck" ? { timeoutMs: 5000 } : {});
        out[name] = { seed: c.config.seed, dependencies: rel(c.dependencies) };
    } catch (e) {
        out[name] = { error: /broken seed|did not finish/.test(e.message), dependencies: rel(e.dependencies) };
    }
}
process.stdout.write(JSON.stringify(out));
`,
        );
        const expected = (registerHooks: boolean) => ({
            registerHooks,
            esm: { seed: "one", dependencies: ["esm/seed.mjs"] },
            cjs: { seed: "two", dependencies: ["cjs/seed.cjs"] },
            ts: { seed: "three1", dependencies: ["ts/lib/seed.ts", "ts/lib/sizes.json"] },
            broken: { error: true, dependencies: ["broken/seed.cjs"] },
            stuck: { error: true, dependencies: ["stuck/seed.mjs"] },
            query: {
                seed: "qw",
                dependencies: ["query/packages/shared/index.js", "query/seed.mjs"],
            },
            // before Node 22.15 (no registerHooks), the imports of a require()d ES module are not seen
            required: {
                seed: "pal",
                dependencies: registerHooks
                    ? ["required/palette.mjs", "required/seed.mjs"]
                    : ["required/seed.mjs"],
            },
        });
        const npxNode = (version: string) =>
            spawnSync("npx", ["-y", `node@${version}`, "deps.mjs"], {
                cwd: projectDir,
                encoding: "utf8",
                timeout: 120_000,
            });
        const runs = [
            { what: "this Node", r: runNode(["deps.mjs"]) },
            ...["20.19.0", "22.12.0", "26.14.0"].map((v) => ({ what: v, r: npxNode(v) })),
        ];
        for (const { what, r } of runs) {
            // Node 22.12 warns about the "required" config's own require() of an ES module
            const stderr = r.stderr.replace(
                /\(node:\d+\) ExperimentalWarning: CommonJS module \S+ is loading ES Module \S+ using require\(\)\.\n.*\n\(Use `node --trace-warnings .*\n/,
                "",
            );
            expect({ what, stderr }).toEqual({ what, stderr: "" });
            const got = JSON.parse(r.stdout) as { registerHooks: boolean };
            expect(got).toEqual(expected(got.registerHooks));
        }
        expect(runs.at(-1)?.r.stdout).toContain('"registerHooks":true');
    }, 240_000);

    test("the core bundles for the browser and runs in a bare sandbox", () => {
        const read = (path: string): string => readFileSync(join(repo, path), "utf8");
        const inputs = {
            calendar: read("node_modules/lucide-static/icons/calendar.svg"),
            calendarGolden: read("tests/fixtures/golden/lucide-calendar.svg"),
            crossing: read("tests/fixtures/custom/crossing.svg"),
            crossingGolden: read("tests/fixtures/golden/custom-crossing.svg"),
            styleEntries: STYLE_ENTRIES,
            animEntries: ANIM_ENTRIES,
            // every Pen golden, so each branch of Pen's renderer runs under the Math traps
            penGoldens: GOLDEN.map((g) => ({
                pack: g.pack,
                name: g.name,
                svg: readCase(g),
                golden: read(`tests/fixtures/golden/${g.pack}-${g.name}.svg`),
            })),
        };
        writeFileSync(join(projectDir, "inputs.json"), JSON.stringify(inputs));
        writeFileSync(
            join(projectDir, "entry.js"),
            `import {
    bindStyle,
    canonicalJson,
    configFormatOf,
    configHashInput,
    configSource,
    decodeTuneFragment,
    drawIcon,
    encodeTuneUrl,
    ICON_PEN,
    outputClashes,
    penBody,
    pickDrawing,
    resolveConfig,
    sha256Hex,
    svgDocument,
    tunePayload,
    validateConfigTextRequest,
    validateSaveRequest,
    withTuned,
    zipFiles,
} from "pen-icons";
// the plugins' core modules, which the main entry does not export
import { iconModule, licenceComment } from "./node_modules/pen-icons/dist/plugin/modules.js";
import { moduleKey, parseSpecifier } from "./node_modules/pen-icons/dist/plugin/specifier.js";
import { declarationFile } from "./node_modules/pen-icons/dist/generate/declaration.js";

const inputs = globalThis.inputs;
// the sandbox traps every Math member outside the portable set: a probe shows the traps are armed
let probe = "no trap";
try {
    Math.sin(1);
} catch (e) {
    probe = e.message;
}
const drawEntries = ${DRAW_ENTRIES};
const drawAnim = ${DRAW_ANIM};
const draw = (pack, name, svg, sizes) =>
    drawIcon({ svg, pack, name, style: bindStyle("pen", {}), seed: "golden", idPrefix: "pi-" + pack + "-" + name, sizes });
const doc = (icon) => svgDocument(icon.drawings[0].body) + "\\n";
const payload = tunePayload(
    resolveConfig({ seed: "s", sizes: [16, 24], icons: { lucide: ["calendar"] }, out: { dir: "x", targets: ["svg"] } }),
);
const url = encodeTuneUrl(payload, "https://pen-icons.bearingkind.com/");
globalThis.result = {
    probe,
    styleBodies: drawEntries(inputs.styleEntries, { bindStyle, drawIcon }),
    animated: drawAnim(inputs.animEntries, { bindStyle, drawIcon }),
    penGoldensDiffering: inputs.penGoldens
        .filter((g) => doc(draw(g.pack, g.name, g.svg)) !== g.golden)
        .map((g) => g.pack + "/" + g.name),
    calendar: doc(draw("lucide", "calendar", inputs.calendar)) === inputs.calendarGolden,
    crossing: doc(draw("custom", "crossing", inputs.crossing)) === inputs.crossingGolden,
    picked: pickDrawing(draw("lucide", "calendar", inputs.calendar, [16, 24]), 20).size,
    roundTrip: canonicalJson(decodeTuneFragment(new URL(url).hash)) === canonicalJson(payload),
    key: moduleKey(parseSpecifier("~pen-icons/svg/lucide/calendar?url&size=16")),
    module: iconModule(draw("lucide", "calendar", inputs.calendar), "react", {
        format: "esm",
        licence: licenceComment("lucide", { npm: "lucide-static", version: "1", spdx: "ISC" }),
    }).startsWith("/*! lucide icon via lucide-static@1 (ISC)"),
    declaration: declarationFile([{ pack: "lucide", name: "calendar" }], ["react"]).includes(
        "export const LucideCalendar: PenIcon;",
    ),
    // the configurator's core: the config writer, protocol checks, clashes, the zip, the hash input
    source: configSource(withTuned(resolveConfig({ icons: {} }), payload, []), "ts").startsWith(
        'import { defineConfig } from "pen-icons";',
    ),
    format: configFormatOf("pen-icons.config.json"),
    saved: validateSaveRequest({ payload, custom: [], revision: "", text: "x" }).text,
    textCustom: validateConfigTextRequest({ payload, custom: "*", revision: "" }).custom,
    clashes: outputClashes(
        [{ pack: "lucide", name: "a-b" }, { pack: "lucide", name: "a_b" }],
        { targets: ["react"], sizes: undefined, components: false },
    ).size,
    zipLength: zipFiles(new Map([["a.txt", "hello"]])).length,
    penBodyOk: penBody(
        { lines: [{ pts: [[4, 4], [20, 20]], w: 2 }] },
        { seed: "s/pen", idPrefix: "p-s", pen: { ...ICON_PEN, lineScale: 0.5 } },
    ).includes('stroke-width="1"'),
    hashInput: configHashInput(resolveConfig({})),
};
globalThis.pending = sha256Hex(globalThis.result.hashInput).then((h) => {
    globalThis.result.hash = h;
});
`,
        );
        const built = spawnSync(
            "bun",
            [
                "build",
                "entry.js",
                "--target",
                "browser",
                "--format",
                "iife",
                "--outfile=core.js",
                "--metafile=meta.json",
            ],
            { cwd: projectDir, encoding: "utf8" },
        );
        must(built, "bun build");
        const meta = JSON.parse(readFileSync(join(projectDir, "meta.json"), "utf8")) as {
            inputs: Record<string, { imports?: { path: string }[] }>;
        };
        const inputPaths = Object.keys(meta.inputs);
        expect(inputPaths).toContain("node_modules/pen-icons/dist/index.js");
        expect(inputPaths).toContain("node_modules/pen-icons/dist/plugin/modules.js");
        expect(inputPaths).toContain("node_modules/pen-icons/dist/plugin/specifier.js");
        expect(inputPaths).toContain("node_modules/pen-icons/dist/generate/declaration.js");
        expect(inputPaths.filter((p) => p.startsWith("node:"))).toEqual([]);
        const nodeImports = Object.values(meta.inputs)
            .flatMap((i) => i.imports ?? [])
            .filter((i) => i.path.startsWith("node:"));
        expect(nodeImports).toEqual([]);
        writeFileSync(
            join(projectDir, "sandbox.mjs"),
            `import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const context = vm.createContext({
    inputs: JSON.parse(readFileSync("inputs.json", "utf8")),
    TextEncoder,
    TextDecoder,
    btoa,
    atob,
    URL,
    URLSearchParams,
    crypto: globalThis.crypto,
});
// every Math function outside the portable set throws, from the bundle's start (module initialisation included);
// clipper-lib computes Math.pow(2, 52) while loading, exact on every engine
vm.runInContext(
    \`(() => {
    const allowed = new Set(["sqrt", "abs", "floor", "ceil", "round", "min", "max", "imul"]);
    const pow = Math.pow;
    for (const name of Object.getOwnPropertyNames(Math)) {
        if (typeof Math[name] !== "function" || allowed.has(name)) continue;
        Math[name] =
            name === "pow"
                ? (x, y) => {
                      if (x === 2 && y === 52) return pow(2, 52);
                      throw new Error("Math.pow is not portable");
                  }
                : () => {
                      throw new Error("Math." + name + " is not portable");
                  };
    }
})();\`,
    context,
);
vm.runInContext(readFileSync("core.js", "utf8"), context);
await context.pending;
const result = JSON.parse(JSON.stringify(context.result));
// Web Crypto in the sandbox hashes as node:crypto does
result.hashMatches = result.hash === createHash("sha256").update(result.hashInput).digest("hex");
delete result.hash;
delete result.hashInput;
for (const [key, body] of Object.entries(result.styleBodies))
    result.styleBodies[key] = createHash("sha256").update(body).digest("hex");
process.stdout.write(JSON.stringify(result));
`,
        );
        const r = runNode(["sandbox.mjs"]);
        expect(r.stderr).toBe("");
        expect(JSON.parse(r.stdout)).toEqual({
            probe: "Math.sin is not portable",
            styleBodies: STYLE_TABLE,
            animated: ANIM_EXPECTED,
            penGoldensDiffering: [],
            calendar: true,
            crossing: true,
            picked: 24,
            roundTrip: true,
            key: "svg/lucide/calendar?size=16&url",
            module: true,
            declaration: true,
            source: true,
            format: "json",
            saved: "x",
            textCustom: "*",
            clashes: 2,
            zipLength: 113,
            penBodyOk: true,
            hashMatches: true,
        });
    }, 120_000);
});

/** Every file under `dir`, relative, sorted. */
function filesUnder(dir: string, rel = ""): string[] {
    const out: string[] = [];
    for (const name of readdirSync(join(dir, rel)).sort()) {
        const r = rel === "" ? name : `${rel}/${name}`;
        if (lstatSync(join(dir, r)).isDirectory()) out.push(...filesUnder(dir, r));
        else out.push(r);
    }
    return out;
}

/** The `d` of every path in an SVG file. */
const pathData = (file: string): string[] =>
    [...readFileSync(file, "utf8").matchAll(/\sd="([^"]+)"/g)].map((m) => m[1] ?? "");

describe("the configurator in the package", () => {
    test("dist/configurator holds the page, its favicon, its two workers and the fonts with their licence, nothing else", () => {
        const files = filesUnder(join(packedPackage(), "dist/configurator"));
        const named = files
            .map((f) =>
                f
                    .replace(/^chunk-[a-z0-9]+\.js$/, "chunk-*.js")
                    .replace(/^chunk-[a-z0-9]+\.css$/, "chunk-*.css"),
            )
            .sort();
        expect(named).toEqual([
            "assets/favicon.svg",
            "bundle-worker.js",
            "chunk-*.css",
            "chunk-*.js",
            "fonts/OFL.txt",
            "fonts/Rubik-400.ttf",
            "fonts/Rubik-500.ttf",
            "fonts/Rubik-600.ttf",
            "index.html",
            "worker.js",
        ]);
        expect(
            readFileSync(join(packedPackage(), "dist/configurator/fonts/OFL.txt"), "utf8"),
        ).toContain("SIL OPEN FONT LICENSE Version 1.1");
    });

    test("the page and its workers read nothing from the packs, the samples, the fixture or the dev bench", async () => {
        const out = join(tmp, "configurator-build");
        const { inputs } = await buildConfigurator(out);
        expect(inputs.length).toBeGreaterThan(10);
        const rel = inputs.map((i) => i.slice(repo.length + 1));
        expect(
            rel.filter((i) =>
                /^(node_modules\/lucide-static\/|node_modules\/@tabler\/icons\/|samples\/|scripts\/fixture\.ts$|configurator\/dev)/.test(
                    i,
                ),
            ),
        ).toEqual([]);
    }, 60_000);

    test("no built file carries a pack icon's drawing or a list of pack icon names", () => {
        const dir = join(packedPackage(), "dist/configurator");
        const lucide = join(repo, "node_modules/lucide-static/icons");
        const banned = [
            ...pathData(join(lucide, "calendar.svg")),
            ...pathData(join(repo, "node_modules/@tabler/icons/icons/filled/heart.svg")),
        ].filter((d) => d.length >= 12);
        expect(banned.length).toBeGreaterThan(1);
        // hyphenated names only: single words ("circle", "line") are also SVG and CSS words
        const names = new Set(
            readdirSync(lucide)
                .map((f) => f.replace(/\.svg$/, ""))
                .filter((n) => n.includes("-")),
        );
        for (const f of filesUnder(dir).filter((f) => !f.endsWith(".ttf"))) {
            const text = readFileSync(join(dir, f), "utf8");
            for (const d of banned) expect({ f, has: text.includes(d) }).toEqual({ f, has: false });
            const runs = [...text.matchAll(/"([a-z0-9-]+)","([a-z0-9-]+)","([a-z0-9-]+)"/g)].filter(
                (m) => [m[1], m[2], m[3]].every((n) => n !== undefined && names.has(n)),
            );
            expect({ f, runs: runs.map((m) => m[0]) }).toEqual({ f, runs: [] });
        }
    });
});
