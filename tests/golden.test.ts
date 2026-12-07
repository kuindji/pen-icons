// Golden output: fixed icons drawn at the defaults must not change. Pen's are SVG files (`UPDATE_GOLDEN=1` rewrites
// them); every other style's are SHA-256 digests in `tests/fixtures/golden/styles.json` (`UPDATE_GOLDEN_STYLE=<id>`
// rewrites, or adds, that style's entries only).

import { expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { svgDocument } from "../src/draw.js";
import { STYLE_NAMES, type StyleName } from "../src/styles/index.js";
import { GOLDEN_CASES } from "./styles/cases.js";
import { drawCase, drawGoldenEntry, sha256, styleGoldenEntries } from "./styles/helpers.js";

const ROOT = new URL("../", import.meta.url);

const update = process.env.UPDATE_GOLDEN === "1";

for (const c of GOLDEN_CASES)
    test(`golden ${c.pack}/${c.name}`, () => {
        const doc = svgDocument(drawCase("pen", c).drawings[0]!.body) + "\n";
        const golden = new URL(`tests/fixtures/golden/${c.pack}-${c.name}.svg`, ROOT);
        if (update) writeFileSync(golden, doc);
        expect(existsSync(golden)).toBe(true);
        expect(doc).toBe(readFileSync(golden, "utf8"));
    });

const TABLE = new URL("tests/fixtures/golden/styles.json", ROOT);
const updateStyle = process.env.UPDATE_GOLDEN_STYLE;

/** The style's digests: each case at no size and at 16 px (drawn with sizes 16 and 24). */
const styleTable = (style: StyleName): Record<string, string> =>
    Object.fromEntries(styleGoldenEntries([style]).map((e) => [e.key, sha256(drawGoldenEntry(e))]));

test("the golden table: every style but Pen, every case", () => {
    let table = JSON.parse(readFileSync(TABLE, "utf8")) as Record<string, string>;
    if (updateStyle !== undefined) {
        const id = STYLE_NAMES.find((n) => n === updateStyle && n !== "pen");
        if (id === undefined)
            throw new Error(
                `UPDATE_GOLDEN_STYLE: ${updateStyle} is not a registered style but Pen`,
            );
        const kept = Object.entries(table).filter(([k]) => !k.startsWith(`${id}/`));
        table = Object.fromEntries(
            [...kept, ...Object.entries(styleTable(id))].sort(([a], [b]) =>
                a < b ? -1 : a > b ? 1 : 0,
            ),
        );
        writeFileSync(TABLE, `${JSON.stringify(table, null, 4)}\n`);
    }
    const styles = STYLE_NAMES.filter((n) => n !== "pen");
    expect(Object.keys(table).filter((k) => !styles.some((s) => k.startsWith(`${s}/`)))).toEqual(
        [],
    );
    for (const style of styles) {
        const expected = styleTable(style);
        const pinned = Object.fromEntries(
            Object.entries(table).filter(([k]) => k.startsWith(`${style}/`)),
        );
        expect({ style, entries: Object.keys(pinned).length }).not.toEqual({ style, entries: 0 });
        expect(pinned).toEqual(expected);
    }
});
