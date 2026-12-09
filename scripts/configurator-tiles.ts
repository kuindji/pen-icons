// The configurator's background tile: each of configurator/tiles/marks.ts drawn by Pen at its defaults (pack
// `custom`, seed `configurator-tiles`), placed and rotated in a fixed order on one 192 × 192 tile, ink `currentColor`.
// The page uses it as a repeating mask, so one file serves light and dark.
//
//   bun scripts/configurator-tiles.ts           writes configurator/assets/tile.svg
//   bun scripts/configurator-tiles.ts --check   exits 1 when the file is not what this script draws

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { TILE_MARKS } from "../configurator/tiles/marks.js";
import { resolveConfig } from "../src/config/schema.js";
import { drawIcon } from "../src/draw.js";
import { drawRequestFor } from "../src/generate/request.js";

const OUT = resolve(import.meta.dir, "../configurator/assets/tile.svg");
const TILE = 192;
/** Each mark's drawn size in tile units. */
const MARK = 36;
/** Where each mark sits (its top-left) and how it turns, in TILE_MARKS order: a 3 × 3 scatter that tiles cleanly. */
const PLACES: [x: number, y: number, turn: number][] = [
    [14, 12, -12],
    [80, 20, 18],
    [140, 8, 4],
    [6, 78, 30],
    [74, 84, -20],
    [142, 74, 12],
    [20, 144, -6],
    [84, 146, 24],
    [146, 140, -28],
];

export function tileSvg(): string {
    if (PLACES.length < TILE_MARKS.length) throw new Error("every mark needs a place");
    const config = resolveConfig({
        style: "pen",
        seed: "configurator-tiles",
        icons: { custom: TILE_MARKS.map((m) => m.name) },
        custom: { dir: "tiles" },
        out: { dir: "out", targets: ["svg"], idPrefix: "tile" },
    });
    const scale = MARK / 24;
    const marks = TILE_MARKS.map((m, i) => {
        const [x, y, turn] = PLACES[i] ?? [0, 0, 0];
        const body =
            drawIcon(drawRequestFor(config, "custom", m.name, m.svg)).drawings[0]?.body ?? "";
        return `<g transform="translate(${x} ${y}) rotate(${turn} ${MARK / 2} ${MARK / 2}) scale(${scale})">${body}</g>`;
    });
    return [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${TILE}" height="${TILE}" viewBox="0 0 ${TILE} ${TILE}">`,
        ...marks,
        "</svg>",
        "",
    ].join("\n");
}

if (import.meta.main) {
    const svg = tileSvg();
    if (process.argv.includes("--check")) {
        let current = "";
        try {
            current = readFileSync(OUT, "utf8");
        } catch {
            // missing counts as stale
        }
        if (current !== svg) {
            console.log(`${OUT} is stale; run \`bun scripts/configurator-tiles.ts\``);
            process.exit(1);
        }
    } else {
        mkdirSync(dirname(OUT), { recursive: true });
        writeFileSync(OUT, svg);
        console.log(`wrote ${OUT} (${svg.length} bytes)`);
    }
}
