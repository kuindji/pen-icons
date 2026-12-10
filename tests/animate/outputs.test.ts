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

    test("any other data attribute throws", () => {
        expect(() => markupTree('<g data-x="1"/>', { ...opts, mode: "react" })).toThrow();
    });
});
