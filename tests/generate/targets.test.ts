import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createElement, type FunctionComponent } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { type DrawnIcon, drawIcon, pickDrawing } from "../../src/draw.js";
import { markupToJsx, markupTree } from "../../src/generate/markup.js";
import { componentName, findCollisions } from "../../src/generate/names.js";
import {
    HEADER_TEXT,
    type OutputFile,
    reactFile,
    reactNativeFile,
    supportFiles,
    svgFiles,
} from "../../src/generate/targets.js";
import { bindStyle, STYLE_NAMES } from "../../src/styles/index.js";
import { LAYERED_ART, LUCIDE_CALENDAR, TABLER_FILLED_HEART } from "../styles/cases.js";
import { drawCase } from "../styles/helpers.js";

const repo = resolve(import.meta.dir, "../..");
const temps: string[] = [];
const temp = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-targets-"));
    temps.push(dir);
    return dir;
};
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

const PACK_DIRS = {
    lucide: "node_modules/lucide-static/icons",
    tabler: "node_modules/@tabler/icons/icons/outline",
    "tabler-filled": "node_modules/@tabler/icons/icons/filled",
} as const;

const packSvg = (pack: keyof typeof PACK_DIRS, name: string): string =>
    readFileSync(join(repo, PACK_DIRS[pack], `${name}.svg`), "utf8");

const draw = (pack: keyof typeof PACK_DIRS, name: string, sizes?: number[]): DrawnIcon =>
    drawIcon({
        svg: packSvg(pack, name),
        pack,
        name,
        style: bindStyle("pen", {}),
        seed: "t",
        idPrefix: `pi-${pack}-${name}`,
        ...(sizes === undefined ? {} : { sizes }),
    });

const writeFiles = (root: string, files: OutputFile[]): void => {
    for (const f of files) {
        const path = join(root, f.path);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, f.content);
    }
};

describe("componentName", () => {
    test("PascalCase, with _ kept between digits", () => {
        expect(componentName("tabler-filled", "heart")).toBe("TablerFilledHeart");
        expect(componentName("lucide", "a-arrow-down")).toBe("LucideAArrowDown");
        expect(componentName("lucide", "arrow-down-0-1")).toBe("LucideArrowDown0_1");
        expect(componentName("lucide", "arrow-down-01")).toBe("LucideArrowDown01");
    });

    test("findCollisions groups names sharing a component name", () => {
        expect(
            findCollisions([
                { pack: "lucide", name: "a-b" },
                { pack: "lucide", name: "a_b" },
                { pack: "lucide", name: "c" },
            ]),
        ).toEqual([["lucide/a-b", "lucide/a_b"]]);
    });

    test("is injective over the three pinned packs, and so are the lower-cased output paths", () => {
        const names = new Set<string>();
        const paths = new Set<string>();
        let count = 0;
        for (const [pack, dir] of Object.entries(PACK_DIRS))
            for (const file of readdirSync(join(repo, dir))) {
                if (!file.endsWith(".svg")) continue;
                const name = file.slice(0, -4);
                count++;
                names.add(componentName(pack, name));
                paths.add(`react/${pack}/${name}.tsx`.toLowerCase());
            }
        expect(count).toBeGreaterThan(9000);
        expect(names.size).toBe(count);
        expect(paths.size).toBe(count);
    });
});

describe("pickDrawing", () => {
    const icon = draw("lucide", "calendar", [16, 24]);
    test("the smallest size at or above, else the largest", () => {
        expect(pickDrawing(icon, 12).size).toBe(16);
        expect(pickDrawing(icon, 16).size).toBe(16);
        expect(pickDrawing(icon, 20).size).toBe(24);
        expect(pickDrawing(icon, 48).size).toBe(24);
    });
    test("the only drawing without sizes", () => {
        const one = draw("lucide", "calendar");
        expect(pickDrawing(one, 16)).toBe(one.drawings[0]!);
    });
});

describe("markupToJsx", () => {
    test("an ellipse is react-native-svg's Ellipse", () => {
        const body =
            '<ellipse cx="1" cy="2" rx="3" ry="1" transform="rotate(30 1 2)" fill="currentColor"/>';
        const tree = markupTree(body, { mode: "react-native", idPrefix: "p", idVar: "id" });
        expect(tree.elements).toEqual(["Ellipse"]);
        expect(tree.nodes[0]).toMatchObject({ kind: "element", tag: "Ellipse", component: true });
        expect(markupTree(body, { mode: "react", idPrefix: "p", idVar: "id" }).elements).toEqual([
            "ellipse",
        ]);
    });

    test("camelCases attributes and moves prefixed references onto the id variable", () => {
        expect(
            markupToJsx('<path stroke-width="1" clip-path="url(#p-h0)"/>', {
                mode: "react",
                idPrefix: "p",
                idVar: "id",
            }),
        ).toBe('<path strokeWidth="1" clipPath={`url(#${id}-h0)`}/>');
    });

    test("prefixed ids become template expressions; other ids stay", () => {
        const jsx = markupToJsx(
            '<defs><clipPath id="p-h0"><rect x="1"/></clipPath><clipPath id="q-h0"><rect/></clipPath></defs>',
            { mode: "react", idPrefix: "p", idVar: "id" },
        );
        expect(jsx).toBe(
            '<defs><clipPath id={`${id}-h0`}><rect x="1"/></clipPath><clipPath id="q-h0"><rect/></clipPath></defs>',
        );
    });

    test("react-native: component tags and the referenced clip path's clip rule", () => {
        const jsx = markupToJsx(
            '<defs><clipPath id="p-h0"><path clip-rule="evenodd" d="M0 0"/></clipPath></defs><g clip-path="url(#p-h0)"><path d="M1 1"/></g>',
            { mode: "react-native", idPrefix: "p", idVar: "id" },
        );
        expect(jsx).toBe(
            '<Defs><ClipPath id={`${id}-h0`}><Path clipRule="evenodd" d="M0 0"/></ClipPath></Defs><G clipPath={`url(#${id}-h0)`} clipRule="evenodd"><Path d="M1 1"/></G>',
        );
    });

    test("an element styles do not emit throws", () => {
        expect(() =>
            markupToJsx("<text/>", { mode: "react", idPrefix: "p", idVar: "id" }),
        ).toThrow();
    });
});

describe("svgFiles", () => {
    test("the largest drawing at the base path, other sizes beside it", () => {
        const files = svgFiles(draw("lucide", "calendar", [16, 24]));
        expect(files.map((f) => f.path).sort()).toEqual([
            "svg/lucide/calendar.16.svg",
            "svg/lucide/calendar.svg",
        ]);
        for (const f of files)
            expect(f.content.startsWith(`<!-- ${HEADER_TEXT} -->\n<svg `)).toBe(true);
        const base = files.find((f) => f.path === "svg/lucide/calendar.svg")!;
        expect(base.content).toContain('id="pi-lucide-calendar-24-');
    });
});

const ICONS = [
    draw("lucide", "calendar", [16, 24]),
    draw("lucide", "arrow-down-01", [16, 24]),
    draw("tabler-filled", "heart", [16, 24]),
    // no clip paths or masks: no id variable
    draw("lucide", "minus"),
];

const tsc = (project: string): { status: number | null; output: string } => {
    const r = spawnSync(join(repo, "node_modules/.bin/tsc"), ["-p", project], { encoding: "utf8" });
    return { status: r.status, output: r.stdout + r.stderr };
};

describe("type-checking the generated trees", () => {
    test("React", () => {
        const dir = temp();
        symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"));
        writeFiles(dir, [...ICONS.map(reactFile), ...supportFiles("react", ICONS)]);
        writeFileSync(
            join(dir, "tsconfig.json"),
            JSON.stringify({
                compilerOptions: {
                    noEmit: true,
                    jsx: "react-jsx",
                    module: "esnext",
                    moduleResolution: "bundler",
                    strict: true,
                    noUnusedLocals: true,
                    noUnusedParameters: true,
                },
                include: ["**/*.ts", "**/*.tsx"],
                exclude: ["node_modules"],
            }),
        );
        writeFileSync(
            join(dir, "consumer.tsx"),
            `import { LucideArrowDown01, LucideCalendar, LucideMinus, TablerFilledHeart, type PenIconProps } from "./react/index";
const props: PenIconProps = { size: 16, color: "red", className: "x", onClick: () => {} };
export const App = () => (
    <div>
        <LucideCalendar {...props} />
        <LucideArrowDown01 title="Sort" style={{ margin: 1 }} />
        <TablerFilledHeart size={32} aria-label="x" />
        <LucideMinus />
    </div>
);
`,
        );
        const r = tsc(dir);
        expect(r.output).toBe("");
        expect(r.status).toBe(0);
    }, 60_000);

    test("React Native", () => {
        const dir = temp();
        symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"));
        writeFiles(dir, [...ICONS.map(reactNativeFile), ...supportFiles("react-native", ICONS)]);
        writeFileSync(
            join(dir, "tsconfig.json"),
            JSON.stringify({
                compilerOptions: {
                    noEmit: true,
                    target: "ES2023",
                    lib: ["ES2023"],
                    module: "ESNext",
                    moduleResolution: "bundler",
                    jsx: "react-jsx",
                    strict: true,
                    noUnusedLocals: true,
                    noUnusedParameters: true,
                    skipLibCheck: true,
                    types: [],
                },
                include: ["**/*.ts", "**/*.tsx"],
                exclude: ["node_modules"],
            }),
        );
        writeFileSync(
            join(dir, "consumer.tsx"),
            `import { LucideArrowDown01, LucideCalendar, LucideMinus, TablerFilledHeart, type PenIconProps } from "./react-native/index";
const props: PenIconProps = { size: 16, color: "red", testID: "x" };
export const App = () => (
    <>
        <LucideCalendar {...props} />
        <LucideArrowDown01 title="Sort" style={{ margin: 1 }} />
        <TablerFilledHeart size={32} />
        <LucideMinus />
    </>
);
`,
        );
        const r = tsc(dir);
        expect(r.output).toBe("");
        expect(r.status).toBe(0);
    }, 60_000);
});

describe("rendering the React component", () => {
    const icon = ICONS[0]!;
    let Component: FunctionComponent<Record<string, unknown>>;

    const load = async (): Promise<FunctionComponent<Record<string, unknown>>> => {
        if (Component !== undefined) return Component;
        const dir = temp();
        symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"));
        writeFiles(dir, [reactFile(icon), ...supportFiles("react", [icon])]);
        const mod: unknown = await import(join(dir, "react/lucide/calendar.tsx"));
        Component = (mod as { LucideCalendar: FunctionComponent<Record<string, unknown>> })
            .LucideCalendar;
        return Component;
    };

    const ids = (svg: string): string[] => [...svg.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]!);
    const refs = (svg: string): string[] => [...svg.matchAll(/url\(#([^)]*)\)/g)].map((m) => m[1]!);
    const svgs = (html: string): string[] => html.match(/<svg[\s\S]*?<\/svg>/g) ?? [];

    test("size picks the drawing", async () => {
        const C = await load();
        const at = (size: number): string => renderToStaticMarkup(createElement(C, { size }));
        const d16 = icon.drawings.find((d) => d.size === 16)!;
        const d24 = icon.drawings.find((d) => d.size === 24)!;
        // the drawings differ in their first path data
        const firstD = (s: string): string => /<path[^>]* d="([^"]*)"/.exec(s)![1]!;
        expect(firstD(at(16))).toBe(firstD(d16.body));
        expect(firstD(at(24))).toBe(firstD(d24.body));
        expect(firstD(d16.body)).not.toBe(firstD(d24.body));
        expect(at(16)).toContain('width="16"');
    });

    test("color sets the svg's color; the ink stays currentColor", async () => {
        const html = renderToStaticMarkup(createElement(await load(), { color: "red" }));
        expect(html).toMatch(/^<svg[^>]* color="red"/);
        expect(html).toContain('stroke="currentColor"');
        expect(html).not.toContain('stroke="red"');
    });

    test("title gives a <title> and role img; without, aria-hidden", async () => {
        const C = await load();
        const titled = renderToStaticMarkup(createElement(C, { title: "Calendar" }));
        expect(titled).toContain("<title>Calendar</title>");
        expect(titled).toContain('role="img"');
        expect(titled).not.toContain("aria-hidden");
        const plain = renderToStaticMarkup(createElement(C, {}));
        expect(plain).toContain('aria-hidden="true"');
        expect(plain).not.toContain("<title>");
        expect(plain).not.toContain("role=");
    });

    test("two instances have disjoint ids, each referencing its own", async () => {
        const C = await load();
        const html = renderToStaticMarkup(
            createElement("div", null, createElement(C, {}), createElement(C, {})),
        );
        const [a, b] = svgs(html);
        expect(a).toBeDefined();
        expect(b).toBeDefined();
        const ia = ids(a!),
            ib = ids(b!);
        expect(ia.length).toBeGreaterThan(0);
        expect(ia.filter((i) => ib.includes(i))).toEqual([]);
        expect(refs(a!).length).toBeGreaterThan(0);
        expect(refs(b!).length).toBeGreaterThan(0);
        for (const r of refs(a!)) expect(ia).toContain(r);
        for (const r of refs(b!)) expect(ib).toContain(r);
    });

    test("roots with identifierPrefix cart:fr and cart-fr get disjoint ids", async () => {
        const C = await load();
        const one = renderToStaticMarkup(createElement(C, {}), { identifierPrefix: "cart:fr" });
        const two = renderToStaticMarkup(createElement(C, {}), { identifierPrefix: "cart-fr" });
        const i1 = ids(one),
            i2 = ids(two);
        expect(i1.length).toBeGreaterThan(0);
        expect(i1.filter((i) => i2.includes(i))).toEqual([]);
    });

    test("every component and support file starts with the header", () => {
        for (const f of [
            reactFile(icon),
            reactNativeFile(icon),
            ...supportFiles("react", [icon]),
            ...supportFiles("react-native", [icon]),
        ])
            expect(f.content.startsWith(`// ${HEADER_TEXT}\n`)).toBe(true);
    });
});

describe("two instances of every style's component (React)", () => {
    const ids = (svg: string): string[] => [...svg.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]!);
    const refs = (svg: string): string[] => [...svg.matchAll(/url\(#([^)]*)\)/g)].map((m) => m[1]!);
    const svgs = (html: string): string[] => html.match(/<svg[\s\S]*?<\/svg>/g) ?? [];

    for (const style of STYLE_NAMES) {
        const layered = (): DrawnIcon => {
            const idPrefix = "pi-custom-layered";
            const body = bindStyle(style, {}).draw(LAYERED_ART, {
                seed: "golden",
                size: undefined,
                idPrefix,
            });
            return {
                pack: "custom",
                name: "layered",
                drawings: [{ size: undefined, idPrefix, body }],
            };
        };
        const icons: [string, () => DrawnIcon][] = [
            ["lucide/calendar", () => drawCase(style, LUCIDE_CALENDAR)],
            ["tabler-filled/heart", () => drawCase(style, TABLER_FILLED_HEART)],
            ["LAYERED_ART", layered],
        ];
        for (const [what, make] of icons)
            test(`${style}: ${what} has disjoint ids, each instance referencing its own`, async () => {
                const icon = make();
                const source = icon.drawings[0]!.body;
                const dir = temp();
                symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"));
                writeFiles(dir, [reactFile(icon), ...supportFiles("react", [icon])]);
                const mod = (await import(
                    join(dir, `react/${icon.pack}/${icon.name}.tsx`)
                )) as Record<string, FunctionComponent<Record<string, unknown>>>;
                const C = mod[componentName(icon.pack, icon.name)]!;
                const html = renderToStaticMarkup(
                    createElement("div", null, createElement(C, {}), createElement(C, {})),
                );
                const [a, b] = svgs(html);
                expect(a).toBeDefined();
                expect(b).toBeDefined();
                for (const one of [a!, b!]) {
                    expect(ids(one).length).toBe(ids(source).length);
                    expect(refs(one).length).toBe(refs(source).length);
                    expect(new Set(ids(one)).size).toBe(ids(one).length);
                    for (const r of refs(one)) expect(ids(one)).toContain(r);
                }
                expect(ids(a!).filter((i) => ids(b!).includes(i))).toEqual([]);
            });
    }
});
