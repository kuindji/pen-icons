// The targets with and without `animate` (plan 5, Tasks 6 and 7).
import { afterAll, describe, expect, test } from "bun:test";
import {
    cpSync,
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
import { drawIconWith } from "../../src/draw.js";
import { markupTree } from "../../src/generate/markup.js";
import { generate } from "../../src/generate/run.js";
import { HEADER_TEXT, svgFiles } from "../../src/generate/targets.js";
import { markupFor } from "../../src/plugin/modules.js";
import {
    ANIMATE_DEFAULTS,
    animationCss,
    bindStyle,
    type DrawnIcon,
    drawIcon,
} from "../../src/index.js";
import { LUCIDE_CALENDAR, type StyleCase } from "../styles/cases.js";
import { casePrefix, readCase } from "../styles/helpers.js";

const repo = resolve(import.meta.dir, "../..");
const BASELINE = join(repo, "tests/fixtures/baseline");
const temps: string[] = [];
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** Every file under `dir`, relative, sorted. */
function files(dir: string, rel = ""): string[] {
    return readdirSync(join(dir, rel))
        .sort()
        .flatMap((name) => {
            const r = rel === "" ? name : `${rel}/${name}`;
            return statSync(join(dir, r)).isDirectory() ? files(dir, r) : [r];
        });
}

/** The baseline's config for `style` generated now, with `extra` merged in: the out folder. */
async function generateBaseline(
    style: string,
    extra: Record<string, unknown> = {},
): Promise<string> {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-baseline-"));
    temps.push(dir);
    symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"));
    writeFileSync(join(dir, "package.json"), '{ "name": "app", "private": true }\n');
    cpSync(join(repo, "tests/projects/shared/custom"), join(dir, "custom"), { recursive: true });
    const config = JSON.parse(readFileSync(join(BASELINE, style, "config.json"), "utf8")) as object;
    writeFileSync(join(dir, "pen-icons.config.json"), JSON.stringify({ ...config, ...extra }));
    const report = await generate({ cwd: dir, check: false });
    expect(report.failures).toEqual([]);
    return join(dir, "out");
}

const drawn = (c: StyleCase, style: string, animate: boolean, sizes = [16, 24]): DrawnIcon =>
    drawIcon({
        svg: readCase(c),
        pack: c.pack,
        name: c.name,
        style: bindStyle(style, {}),
        seed: "t",
        idPrefix: casePrefix(c),
        sizes,
        ...(animate ? { animate: ANIMATE_DEFAULTS } : {}),
    });

describe("plain SVG files", () => {
    for (const style of ["pen", "stamp"])
        test(`${style} without animate: byte-identical to the pre-animation baseline`, async () => {
            const out = await generateBaseline(style);
            const svgs = files(join(BASELINE, style, "out")).filter((f) => f.startsWith("svg/"));
            expect(svgs.length).toBeGreaterThan(0);
            for (const f of svgs)
                expect({ f, text: readFileSync(join(out, f), "utf8") }).toEqual({
                    f,
                    text: readFileSync(join(BASELINE, style, "out", f), "utf8"),
                });
        });

    test("with animate: the key on the root, the CSS, then the animated body", () => {
        const icon = drawn(LUCIDE_CALENDAR, "pen", true);
        for (const f of svgFiles(icon)) {
            const d = icon.drawings.find((x) =>
                f.path.endsWith(".16.svg") ? x.size === 16 : x.size === 24,
            );
            expect(f.content).toBe(
                `<!-- ${HEADER_TEXT} -->\n<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" data-pi-a="boil-250-1000"><style>${animationCss("boil", ANIMATE_DEFAULTS)}</style>${d?.animated}</svg>\n`,
            );
        }
    });

    test("Pixelate with animate: no key, no CSS", () => {
        for (const f of svgFiles(drawn(LUCIDE_CALENDAR, "pixelate", true))) {
            expect(f.content).not.toContain("data-pi-a");
            expect(f.content).not.toContain("<style>");
        }
    });

    test("a drawing whose animation was dropped is written still", () => {
        const c = LUCIDE_CALENDAR;
        const full = drawn(c, "pen", true);
        const small = full.drawings[0]?.animated?.length ?? 0;
        const icon = drawIconWith(
            {
                svg: readCase(c),
                pack: c.pack,
                name: c.name,
                style: bindStyle("pen", {}),
                seed: "t",
                idPrefix: casePrefix(c),
                sizes: [16, 24],
                animate: ANIMATE_DEFAULTS,
            },
            { markupBudget: small },
        );
        const byPath = new Map(svgFiles(icon).map((f) => [f.path, f.content]));
        const at16 = byPath.get(`svg/${c.pack}/${c.name}.16.svg`) ?? "";
        const at24 = byPath.get(`svg/${c.pack}/${c.name}.svg`) ?? "";
        expect(at16).toContain("<style>");
        expect(at16).toContain('data-pi-anim="f1"');
        expect(at24).not.toContain("<style>");
        expect(at24).not.toContain("data-pi-anim");
        expect(at24).toContain(icon.drawings[1]?.body ?? "missing");
    });

    test("the plugin's svg module is the generated file's document", () => {
        const icon = drawn(LUCIDE_CALENDAR, "pen", true);
        const base =
            svgFiles(icon).find((f) => f.path === `svg/lucide/calendar.svg`)?.content ?? "";
        expect(`<!-- ${HEADER_TEXT} -->\n${markupFor(icon, undefined)}\n`).toBe(base);
    });
});

describe("the markup tree", () => {
    const opts = { idPrefix: "p", idVar: "id" } as const;
    test("data-pi-anim is a kebab-case prop in React and dropped in React Native", () => {
        const react = markupTree('<g data-pi-anim="f1" opacity="0"/>', { ...opts, mode: "react" });
        expect(react.nodes[0]).toMatchObject({
            props: [
                { name: "data-pi-anim", value: { kind: "string", value: "f1" } },
                { name: "opacity", value: { kind: "string", value: "0" } },
            ],
        });
        const rn = markupTree('<g data-pi-anim="f1" opacity="0"/>', {
            ...opts,
            mode: "react-native",
        });
        expect(rn.nodes[0]).toMatchObject({ props: [{ name: "opacity" }] });
    });

    test("a hidden part's inline opacity: an object in React, dropped in React Native; any other style throws", () => {
        const hidden = '<g data-pi-anim="f1" opacity="0" style="opacity:0"/>';
        const react = markupTree(hidden, { ...opts, mode: "react" });
        expect(react.nodes[0]).toMatchObject({
            props: [
                { name: "data-pi-anim" },
                { name: "opacity", value: { kind: "string", value: "0" } },
                { name: "style", value: { kind: "code", code: "{ opacity: 0 }" } },
            ],
        });
        const rn = markupTree(hidden, { ...opts, mode: "react-native" });
        expect(rn.nodes[0]).toMatchObject({ props: [{ name: "opacity" }] });
        expect(JSON.stringify(rn.nodes[0])).not.toContain("style");
        // only on an animated part, only that value
        expect(() =>
            markupTree('<g opacity="0" style="opacity:0"/>', { ...opts, mode: "react" }),
        ).toThrow();
        expect(() =>
            markupTree('<g data-pi-anim="f1" style="opacity:0.5"/>', { ...opts, mode: "react" }),
        ).toThrow();
    });

    test("any other data attribute throws", () => {
        expect(() => markupTree('<g data-x="1"/>', { ...opts, mode: "react" })).toThrow();
    });
});

import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createElement, Fragment, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
    type OutputFile,
    reactFile,
    reactNativeFile,
    supportFiles,
} from "../../src/generate/targets.js";
import { iconModule } from "../../src/plugin/modules.js";
import { TABLER_FILLED_HEART } from "../styles/cases.js";

const temp = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-anim-out-"));
    temps.push(dir);
    symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"));
    return dir;
};
const writeAll = (root: string, out: OutputFile[]): void => {
    for (const f of out) {
        mkdirSync(dirname(join(root, f.path)), { recursive: true });
        writeFileSync(join(root, f.path), f.content);
    }
};

describe("components", () => {
    for (const style of ["pen", "stamp"])
        test(`${style} without animate: only the params line and the prop type differ from the baseline`, async () => {
            const out = await generateBaseline(style);
            const base = join(BASELINE, style, "out");
            const components = files(base).filter((f) => /^react(-native)?\/.*\.tsx$/.test(f));
            expect(components.length).toBe(6);
            for (const f of components) {
                const before = readFileSync(join(base, f), "utf8");
                const params = "title, ...props }";
                expect(before.split(params).length).toBe(2);
                expect({ f, text: readFileSync(join(out, f), "utf8") }).toEqual({
                    f,
                    text: before.replace(params, "title, animate, ...props }"),
                });
            }
            for (const target of ["react", "react-native"]) {
                const before = readFileSync(join(base, target, "types.ts"), "utf8");
                const now = readFileSync(join(out, target, "types.ts"), "utf8");
                const added = now.split("\n").filter((l) => !before.split("\n").includes(l));
                expect(added.length).toBe(2);
                expect(added[1]?.trim()).toBe("animate?: boolean;");
                expect(readFileSync(join(out, target, "index.ts"), "utf8")).toBe(
                    readFileSync(join(base, target, "index.ts"), "utf8"),
                );
            }
        });

    const heart = drawn(TABLER_FILLED_HEART, "pen", true);

    test("React with animate: markers after the spread, the CSS, the animated bodies", async () => {
        const dir = temp();
        writeAll(dir, [reactFile(heart), ...supportFiles("react", [heart])]);
        const mod = (await import(join(dir, "react/tabler-filled/heart.tsx"))) as Record<
            string,
            FunctionComponent<Record<string, unknown>>
        >;
        const C = mod.TablerFilledHeart as FunctionComponent<Record<string, unknown>>;
        const on = renderToStaticMarkup(createElement(C, { animate: true }));
        const off = renderToStaticMarkup(createElement(C, { animate: false }));
        const plain = renderToStaticMarkup(createElement(C));
        const css = heart.animation?.css ?? "missing";
        const root = (html: string): string => /^<svg[^>]*>/.exec(html)?.[0] ?? "";
        const styleText = (html: string): string =>
            (/<style>(.*?)<\/style>/s.exec(html)?.[1] ?? "").replaceAll("&quot;", '"');
        /** The tags of real elements (not the stylesheet's selectors) and their ids, in order. */
        const parts = (html: string): string[] =>
            [
                ...html
                    .replace(/<style>.*?<\/style>/s, "")
                    .matchAll(/<[a-z]+ [^>]*data-pi-anim="([^"]+)"/g),
            ].map((m) => m[1] ?? "");
        for (const html of [on, off, plain]) {
            expect(root(html)).toContain('data-pi-a="boil-250-1000"');
            expect(styleText(html)).toBe(css);
            expect(html).not.toMatch(/ animate=/);
        }
        // the markers on the root: present while playing, absent (not "false") otherwise
        expect(root(on)).toContain('data-pi-animate=""');
        expect(root(off)).not.toContain("data-pi-animate");
        expect(root(plain)).not.toContain("data-pi-animate");
        // each size draws its own animated body: the three frames as elements, frame ids local to this copy
        for (const size of [16, 24]) {
            const html = renderToStaticMarkup(createElement(C, { animate: true, size }));
            expect(parts(html)).toEqual(["f0", "f1", "f2"]);
            const d = heart.drawings.find((x) => x.size === size);
            const bodyIds = [...(d?.animated ?? "").matchAll(/ id="([^"]*)"/g)].length;
            const ids = [...html.matchAll(/ id="([^"]*)"/g)].map((m) => m[1] ?? "");
            expect(ids.length).toBe(bodyIds);
            for (const m of html.matchAll(/url\(#([^)]*)\)/g)) expect(ids).toContain(m[1] ?? "");
            if (bodyIds > 0) expect(ids.some((id) => id.endsWith("-f2"))).toBe(true);
        }
        // a caller's props can't replace the markers
        const forced = renderToStaticMarkup(
            createElement(C, { "data-pi-a": "x", "data-pi-animate": "" }),
        );
        expect(forced).toContain('data-pi-a="boil-250-1000"');
        expect(forced).not.toContain('data-pi-animate=""');
        // two instances: every id unique, every reference resolving
        const two = renderToStaticMarkup(
            createElement(Fragment, null, createElement(C, { animate: true }), createElement(C)),
        );
        const ids = [...two.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]);
        expect(ids.length).toBeGreaterThan(0);
        expect(new Set(ids).size).toBe(ids.length);
        for (const m of two.matchAll(/url\(#([^)]*)\)/g)) expect(ids).toContain(m[1]);
        // the plugin-served module renders the same markup
        writeFileSync(
            join(dir, "served.mjs"),
            iconModule(heart, "react", { format: "esm", licence: "/*! x */" }),
        );
        const served = (await import(join(dir, "served.mjs"))) as {
            default: FunctionComponent<Record<string, unknown>>;
        };
        expect(renderToStaticMarkup(createElement(served.default, { animate: true }))).toBe(on);
    });

    test("React Native with animate: the rest bodies, no markers, no CSS", () => {
        const rn = reactNativeFile(heart).content;
        expect(rn).not.toContain("data-pi");
        expect(rn).not.toContain("<style");
        expect(rn).toContain("animate, ...props }");
        expect(reactNativeFile(drawn(TABLER_FILLED_HEART, "pen", false)).content).toBe(rn);
    });

    test("strict TypeScript accepts both, with and without animate configured", () => {
        const plainHeart = drawn(TABLER_FILLED_HEART, "pen", false);
        for (const target of ["react", "react-native"] as const) {
            for (const icon of [heart, plainHeart]) {
                const dir = temp();
                const file = target === "react" ? reactFile : reactNativeFile;
                writeAll(dir, [file(icon), ...supportFiles(target, [icon])]);
                writeFileSync(
                    join(dir, "tsconfig.json"),
                    JSON.stringify({
                        compilerOptions: {
                            noEmit: true,
                            target: "ES2023",
                            lib: target === "react" ? ["ES2023", "DOM"] : ["ES2023"],
                            module: "ESNext",
                            moduleResolution: "bundler",
                            jsx: "react-jsx",
                            strict: true,
                            noUnusedLocals: true,
                            noUnusedParameters: true,
                            skipLibCheck: true,
                            // React Native's components predate this flag's support (accessibilityLabel={title})
                            ...(target === "react"
                                ? { exactOptionalPropertyTypes: true }
                                : { types: [] }),
                        },
                        include: ["**/*.ts", "**/*.tsx"],
                        exclude: ["node_modules"],
                    }),
                );
                writeFileSync(
                    join(dir, "consumer.tsx"),
                    `import { TablerFilledHeart } from "./${target}/index";\nexport const App = () => <TablerFilledHeart animate={true} size={16} />;\n`,
                );
                const r = spawnSync(join(repo, "node_modules/.bin/tsc"), ["-p", dir], {
                    encoding: "utf8",
                });
                expect({ target, out: r.stdout + r.stderr, status: r.status }).toEqual({
                    target,
                    out: "",
                    status: 0,
                });
            }
        }
    }, 120_000);
});
