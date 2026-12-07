import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createElement, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { type DrawnIcon, drawIcon, pickDrawing, svgDocument } from "../../src/draw.js";
import { reactFile, reactNativeFile } from "../../src/generate/targets.js";
import {
    BARREL_COMMENT,
    barrelModule,
    iconModule,
    licenceComment,
    markupFor,
    svgAsset,
    svgModule,
    urlModule,
} from "../../src/plugin/modules.js";
import { bindStyle } from "../../src/styles/index.js";

const repo = resolve(import.meta.dir, "../..");
const temps: string[] = [];
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** A temp dir whose node_modules holds React (and React DOM) from this repo, plus `extra` packages. */
function sandbox(extra: Record<string, Record<string, string>> = {}): string {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-modules-"));
    temps.push(dir);
    mkdirSync(join(dir, "node_modules"));
    for (const pkg of ["react", "react-dom", "scheduler"])
        symlinkSync(join(repo, "node_modules", pkg), join(dir, "node_modules", pkg));
    for (const [pkg, files] of Object.entries(extra)) write(join(dir, "node_modules", pkg), files);
    return dir;
}

function write(root: string, files: Record<string, string>): void {
    for (const [path, content] of Object.entries(files)) {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), content);
    }
}

const LUCIDE = { npm: "lucide-static", version: "1.86.0", spdx: "ISC" };
const LUCIDE_COMMENT =
    "/*! lucide icon via lucide-static@1.86.0 (ISC), drawn by Pen Icons https://pen-icons.bearingkind.com. Licence: pen-icons-NOTICE.md */";

const draw = (pack: string, name: string, svg: string, sizes?: number[]): DrawnIcon =>
    drawIcon({
        svg,
        pack,
        name,
        style: bindStyle("pen", {}),
        seed: "modules",
        idPrefix: `pi-${pack}-${name}`,
        ...(sizes === undefined ? {} : { sizes }),
    });

const calendar = draw(
    "lucide",
    "calendar",
    readFileSync(join(repo, "node_modules/lucide-static/icons/calendar.svg"), "utf8"),
    [16, 24],
);
const ring = draw(
    "custom",
    "ring",
    readFileSync(join(repo, "tests/fixtures/custom/ring.svg"), "utf8"),
    [16, 24],
);

type Component = FunctionComponent<Record<string, unknown>>;

/** The served module (esm, imported) and the generated .tsx (imported with Bun) for one icon. */
async function components(icon: DrawnIcon): Promise<{ served: Component; generated: Component }> {
    const dir = sandbox();
    const tsx = reactFile(icon);
    write(dir, {
        [tsx.path]: tsx.content,
        "react/types.ts": "export type PenIconProps = Record<string, unknown>;\n",
        "served.mjs": iconModule(icon, "react", { format: "esm", licence: "/*! x */" }),
    });
    const served = (await import(join(dir, "served.mjs"))) as { default: Component };
    const generated = (await import(join(dir, tsx.path))) as { default: Component };
    return { served: served.default, generated: generated.default };
}

const PROPS: Record<string, unknown>[] = [
    {},
    { size: 16 },
    { size: 20, color: "red", title: "Cal", className: "c" },
];

const ids = (svg: string): string[] => [...svg.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]!);

describe("iconModule (react)", () => {
    for (const icon of [calendar, ring])
        test(`${icon.pack}/${icon.name}: the same markup as the generated .tsx`, async () => {
            const { served, generated } = await components(icon);
            for (const props of PROPS)
                expect(renderToStaticMarkup(createElement(served, props))).toBe(
                    renderToStaticMarkup(createElement(generated, props)),
                );
            for (const C of [served, generated]) {
                const html = renderToStaticMarkup(
                    createElement("div", null, createElement(C), createElement(C)),
                );
                const [a, b] = html.match(/<svg[\s\S]*?<\/svg>/g) ?? [];
                expect(ids(a!).length).toBeGreaterThan(0);
                expect(ids(a!).filter((i) => ids(b!).includes(i))).toEqual([]);
            }
            // each size renders its own drawing
            const firstD = (svg: string): string => /<path[^>]* d="([^"]*)"/.exec(svg)![1]!;
            const at = (size: number): string =>
                firstD(renderToStaticMarkup(createElement(served, { size })));
            const d16 = icon.drawings.find((d) => d.size === 16)!;
            const d24 = icon.drawings.find((d) => d.size === 24)!;
            expect(firstD(d16.body)).not.toBe(firstD(d24.body));
            expect(at(12)).toBe(firstD(d16.body));
            expect(at(16)).toBe(firstD(d16.body));
            expect(at(20)).toBe(firstD(d24.body));
            expect(at(48)).toBe(firstD(d24.body));
        });

    test("the cjs module renders what the esm one does", async () => {
        const dir = sandbox();
        write(dir, {
            "served.mjs": iconModule(calendar, "react", { format: "esm", licence: "/*! x */" }),
            "served.cjs": iconModule(calendar, "react", { format: "cjs", licence: "/*! x */" }),
        });
        const esm = ((await import(join(dir, "served.mjs"))) as { default: Component }).default;
        const required = createRequire(join(dir, "x.js"))("./served.cjs") as {
            default: Component;
            __esModule: boolean;
        };
        expect(required.__esModule).toBe(true);
        for (const props of PROPS)
            expect(renderToStaticMarkup(createElement(required.default, props))).toBe(
                renderToStaticMarkup(createElement(esm, props)),
            );
    });

    test("starts with the licence comment; the component keeps its name; output is stable", async () => {
        const text = iconModule(calendar, "react", { format: "esm", licence: LUCIDE_COMMENT });
        expect(text.startsWith(`${LUCIDE_COMMENT}\n`)).toBe(true);
        expect(iconModule(calendar, "react", { format: "esm", licence: LUCIDE_COMMENT })).toBe(
            text,
        );
        const { served } = await components(calendar);
        expect(served.name).toBe("LucideCalendar");
    });

    test("an icon without clip paths renders in both formats", async () => {
        const minus = draw(
            "lucide",
            "minus",
            readFileSync(join(repo, "node_modules/lucide-static/icons/minus.svg"), "utf8"),
        );
        const dir = sandbox();
        write(dir, {
            "served.mjs": iconModule(minus, "react", { format: "esm", licence: "/*! x */" }),
            "served.cjs": iconModule(minus, "react", { format: "cjs", licence: "/*! x */" }),
        });
        const served = ((await import(join(dir, "served.mjs"))) as { default: Component }).default;
        const required = (
            createRequire(join(dir, "x.js"))("./served.cjs") as { default: Component }
        ).default;
        expect(renderToStaticMarkup(createElement(served))).toContain("<path");
        expect(renderToStaticMarkup(createElement(required))).toBe(
            renderToStaticMarkup(createElement(served)),
        );
    });
});

/** react-native-svg replaced by components that render their tag and props as plain markup. */
const RN_STUB = {
    "package.json":
        '{ "name": "react-native-svg", "main": "index.cjs", "module": "index.mjs", "exports": { "import": "./index.mjs", "require": "./index.cjs" } }',
    "stub.cjs": `const { createElement } = require("react");
const make = (tag) => (props) => {
    const { children, ...rest } = props;
    const shown = {};
    for (const [k, v] of Object.entries(rest)) shown["data-" + k.toLowerCase()] = JSON.stringify(v);
    return createElement("rn-" + tag.toLowerCase(), shown, children);
};
module.exports = Object.fromEntries(["Svg", "Defs", "G", "Path", "Circle", "Rect", "ClipPath", "Mask"].map((t) => [t, make(t)]));
`,
    "index.cjs": `const s = require("./stub.cjs");\nObject.defineProperty(exports, "__esModule", { value: true });\nObject.assign(exports, s);\nexports.default = s.Svg;\n`,
    "index.mjs": `import s from "./stub.cjs";\nexport default s.Svg;\nexport const { Defs, G, Path, Circle, Rect, ClipPath, Mask } = s;\n`,
};

describe("iconModule (react-native)", () => {
    test("needs only react-native-svg, react and react/jsx-runtime, and renders the .tsx's tree", async () => {
        // the sandbox's node_modules holds nothing else, so any other import would fail
        const dir = sandbox({ "react-native-svg": RN_STUB });
        const tsx = reactNativeFile(ring);
        write(dir, {
            [tsx.path]: tsx.content,
            "react-native/types.ts": "export type PenIconProps = Record<string, unknown>;\n",
            "served.mjs": iconModule(ring, "react-native", { format: "esm", licence: "/*! x */" }),
            "served.cjs": iconModule(ring, "react-native", { format: "cjs", licence: "/*! x */" }),
        });
        const served = ((await import(join(dir, "served.mjs"))) as { default: Component }).default;
        const required = (
            createRequire(join(dir, "x.js"))("./served.cjs") as { default: Component }
        ).default;
        const generated = ((await import(join(dir, tsx.path))) as { default: Component }).default;
        for (const props of PROPS) {
            const expected = renderToStaticMarkup(createElement(generated, props));
            expect(expected).toContain("data-cliprule");
            expect(renderToStaticMarkup(createElement(served, props))).toBe(expected);
            expect(renderToStaticMarkup(createElement(required, props))).toBe(expected);
        }
    });
});

describe("licence comments", () => {
    test("a pack's names its package, version and licence; custom says custom", () => {
        expect(licenceComment("lucide", LUCIDE)).toBe(LUCIDE_COMMENT);
        expect(licenceComment("custom", null)).toBe(
            "/*! custom icon, drawn by Pen Icons https://pen-icons.bearingkind.com */",
        );
        expect(BARREL_COMMENT).toBe(
            "/*! icons drawn by Pen Icons https://pen-icons.bearingkind.com. Licence: pen-icons-NOTICE.md */",
        );
    });

    test("a hostile package.json cannot end the comment", () => {
        const c = licenceComment("lucide", { npm: "x*/alert(1)/*", version: "1", spdx: "MIT" });
        expect(c.indexOf("*/")).toBe(c.length - 2);
    });
});

describe("svg modules", () => {
    test("markupFor: the largest drawing, or the one pickDrawing picks", () => {
        const d16 = calendar.drawings.find((d) => d.size === 16)!;
        const d24 = calendar.drawings.find((d) => d.size === 24)!;
        expect(markupFor(calendar, undefined)).toBe(svgDocument(d24.body));
        expect(markupFor(calendar, 16)).toBe(svgDocument(d16.body));
        expect(markupFor(calendar, 12)).toBe(svgDocument(pickDrawing(calendar, 12).body));
        expect(markupFor(calendar, 100)).toBe(svgDocument(d24.body));
    });

    test("svgModule default-exports the markup, in esm and cjs", async () => {
        const dir = sandbox();
        const markup = markupFor(calendar, undefined);
        write(dir, {
            "a.mjs": svgModule(markup, { format: "esm", licence: LUCIDE_COMMENT }),
            "a.cjs": svgModule(markup, { format: "cjs", licence: LUCIDE_COMMENT }),
        });
        expect(readFileSync(join(dir, "a.mjs"), "utf8").startsWith(`${LUCIDE_COMMENT}\n`)).toBe(
            true,
        );
        expect(((await import(join(dir, "a.mjs"))) as { default: string }).default).toBe(markup);
        expect((createRequire(join(dir, "x.js"))("./a.cjs") as { default: string }).default).toBe(
            markup,
        );
    });

    test("svgAsset: the licence as an XML comment, then the markup", () => {
        const markup = markupFor(calendar, undefined);
        const asset = svgAsset(markup, LUCIDE_COMMENT);
        expect(asset).toBe(
            "<!-- lucide icon via lucide-static@1.86.0 (ISC), drawn by Pen Icons https://pen-icons.bearingkind.com. Licence: pen-icons-NOTICE.md -->\n" +
                markup +
                "\n",
        );
        const hostile = svgAsset(
            markup,
            licenceComment("lucide", { npm: "a--b", version: "1-->", spdx: "MIT" }),
        );
        expect(hostile.slice(4, hostile.indexOf("\n") - 3)).not.toContain("--");
    });

    test("urlModule default-exports the expression", async () => {
        const dir = sandbox();
        const text = urlModule('"/a.svg"', LUCIDE_COMMENT, "esm");
        expect(text.startsWith(`${LUCIDE_COMMENT}\n`)).toBe(true);
        write(dir, { "u.mjs": text, "u.cjs": urlModule('"/b.svg"', LUCIDE_COMMENT, "cjs") });
        expect(((await import(join(dir, "u.mjs"))) as { default: string }).default).toBe("/a.svg");
        expect((createRequire(join(dir, "x.js"))("./u.cjs") as { default: string }).default).toBe(
            "/b.svg",
        );
    });
});

describe("barrelModule", () => {
    const ICONS = [
        { pack: "tabler-filled", name: "heart" },
        { pack: "lucide", name: "calendar" },
    ];
    /** A stand-in `pen-icons` package serving each per-icon specifier as a string naming it. */
    const STANDIN = {
        "package.json": JSON.stringify({
            name: "pen-icons",
            exports: { "./*": { import: "./*.mjs", require: "./*.cjs" } },
        }),
        "react/lucide/calendar.mjs": 'export default "calendar";\n',
        "react/lucide/calendar.cjs": 'exports.default = "calendar";\n',
        "react/tabler-filled/heart.mjs": 'export default "heart";\n',
        "react/tabler-filled/heart.cjs": 'exports.default = "heart";\n',
    };

    test("re-exports each icon's module under its component name, in supportFiles order", async () => {
        const dir = sandbox({ "pen-icons": STANDIN });
        const esm = barrelModule("react", ICONS, "esm");
        expect(esm.startsWith(`${BARREL_COMMENT}\n`)).toBe(true);
        write(dir, { "b.mjs": esm, "b.cjs": barrelModule("react", ICONS, "cjs") });
        const ns = (await import(join(dir, "b.mjs"))) as Record<string, unknown>;
        expect({ ...ns }).toEqual({ LucideCalendar: "calendar", TablerFilledHeart: "heart" });
        const cjs = createRequire(join(dir, "x.js"))("./b.cjs") as Record<string, unknown>;
        expect(Object.keys(cjs)).toEqual(["LucideCalendar", "TablerFilledHeart"]);
        expect(cjs.LucideCalendar).toBe("calendar");
        expect(cjs.TablerFilledHeart).toBe("heart");
        expect(cjs.__esModule).toBe(true);
    });

    test("a broken component is exported once and throws its message when rendered, not on import", async () => {
        const dir = sandbox({ "pen-icons": STANDIN });
        // two icons sharing a component name, and a healthy one
        const icons = [...ICONS, { pack: "custom", name: "a-b" }, { pack: "custom", name: "a_b" }];
        const broken = new Map([["CustomAB", "custom/a-b: its component name collides"]]);
        write(dir, {
            "b.mjs": barrelModule("react", icons, "esm", broken),
            "b.cjs": barrelModule("react", icons, "cjs", broken),
        });
        const ns = (await import(join(dir, "b.mjs"))) as Record<string, unknown>;
        expect(Object.keys(ns)).toEqual(["CustomAB", "LucideCalendar", "TablerFilledHeart"]);
        expect(ns.LucideCalendar).toBe("calendar");
        const cjs = createRequire(join(dir, "x.js"))("./b.cjs") as Record<string, unknown>;
        expect(cjs.TablerFilledHeart).toBe("heart");
        for (const component of [ns.CustomAB, cjs.CustomAB]) {
            expect(typeof component).toBe("function");
            expect(() => (component as () => unknown)()).toThrow(
                "custom/a-b: its component name collides",
            );
        }
    });
});
