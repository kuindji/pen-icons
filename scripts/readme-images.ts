// The README's before/after images: the four source icons in docs/images/source/ redrawn at default settings,
// seed `readme`, into docs/images/pen/<name>.svg, plus docs/images/before-after.svg, both rows on a light card so
// the picture reads on GitHub's light and dark themes alike.
//
//   bun scripts/readme-images.ts

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { resolveConfig } from "../src/config/schema.js";
import { drawIcon, svgDocument } from "../src/draw.js";
import { drawRequestFor } from "../src/generate/request.js";

const NAMES = ["calendar", "gear", "bell", "heart"] as const;
const images = resolve(import.meta.dir, "../docs/images");

const config = resolveConfig({
    seed: "readme",
    icons: { custom: [...NAMES] },
    custom: { dir: "source" },
    out: { dir: "pen", targets: ["svg"] },
});

/** A document's root `<svg>` element without `xmlns`, `width` and `height`, ready to place at x, y, width, height. */
const nestable = (svg: string): string =>
    svg
        .slice(svg.indexOf("<svg"), svg.lastIndexOf("</svg>") + "</svg>".length)
        .replace(/^<svg\b[^>]*>/, (open) =>
            open.replace(/\s(?:xmlns|width|height)="[^"]*"/g, "").replace(/^<svg/, "<svg {at}"),
        );

const CELL = 96;
const GAP = 24;
const LABEL = 88;
const INK = "#1c1c1c";

const sources: string[] = [];
const pens: string[] = [];
mkdirSync(resolve(images, "pen"), { recursive: true });
for (const name of NAMES) {
    const svg = readFileSync(resolve(images, "source", `${name}.svg`), "utf8");
    const drawn = drawIcon(drawRequestFor(config, "custom", name, svg));
    const body = drawn.drawings[0]?.body ?? "";
    writeFileSync(resolve(images, "pen", `${name}.svg`), `${svgDocument(body)}\n`);
    sources.push(nestable(svg));
    pens.push(nestable(svgDocument(body)));
}

/** A row of nestable `<svg>` elements, each placed in its cell. */
const row = (icons: string[], y: number, label: string): string =>
    [
        `<text x="${GAP}" y="${y + CELL / 2 + 5}" font-family="system-ui, sans-serif" font-size="15" fill="#666">${label}</text>`,
        ...icons.map((icon, i) =>
            icon.replace(
                "{at}",
                `x="${LABEL + GAP + i * (CELL + GAP)}" y="${y}" width="${CELL}" height="${CELL}" color="${INK}"`,
            ),
        ),
    ].join("\n");

const width = LABEL + GAP + NAMES.length * (CELL + GAP);
const height = 2 * CELL + 3 * GAP;
const sheet = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" rx="16" fill="#fbfaf7"/>`,
    row(sources, GAP, "Source"),
    row(pens, 2 * GAP + CELL, "Pen"),
    "</svg>",
    "",
].join("\n");
writeFileSync(resolve(images, "before-after.svg"), sheet);
console.log(
    `${NAMES.length} icons: ${resolve(images, "pen")}, ${resolve(images, "before-after.svg")}`,
);
