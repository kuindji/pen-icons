// The README's images: the four source icons in docs/images/source/ redrawn at default settings, seed `readme`.
// Writes docs/images/pen/<name>.svg, docs/images/before-after.svg (source and Pen) and docs/images/styles.svg
// (every style, one row each), each sheet on a light card so it reads on GitHub's light and dark themes alike.
//
//   bun scripts/readme-images.ts

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { resolveConfig } from "../src/config/schema.js";
import { drawIcon, reprefixIds, svgDocument } from "../src/draw.js";
import { drawRequestFor } from "../src/generate/request.js";
import { STYLE_NAMES, type StyleName } from "../src/styles/index.js";

const NAMES = ["calendar", "gear", "bell", "heart"] as const;
const images = resolve(import.meta.dir, "../docs/images");
const sourceSvg = (name: string): string =>
    readFileSync(resolve(images, "source", `${name}.svg`), "utf8");

/** The drawing body of each README icon in `style`, its ids prefixed `<idPrefix>-<name>`. */
function drawAll(style: StyleName, idPrefix: string): string[] {
    const config = resolveConfig({
        style,
        seed: "readme",
        icons: { custom: [...NAMES] },
        custom: { dir: "source" },
        out: { dir: style, targets: ["svg"], idPrefix },
    });
    return NAMES.map((name) => {
        const drawn = drawIcon(drawRequestFor(config, "custom", name, sourceSvg(name)));
        return drawn.drawings[0]?.body ?? "";
    });
}

/** A document's root `<svg>` element without `xmlns`, `width` and `height`, ready to place at x, y, width, height. */
const nestable = (svg: string): string =>
    svg
        .slice(svg.indexOf("<svg"), svg.lastIndexOf("</svg>") + "</svg>".length)
        .replace(/^<svg\b[^>]*>/, (open) =>
            open.replace(/\s(?:xmlns|width|height)="[^"]*"/g, "").replace(/^<svg/, "<svg {at}"),
        );

const INK = "#1c1c1c";

interface Layout {
    cell: number;
    gap: number;
    label: number;
}

/** A row of nestable `<svg>` elements, each placed in its cell. */
const row = (icons: string[], y: number, label: string, l: Layout): string =>
    [
        `<text x="${l.gap}" y="${y + l.cell / 2 + 5}" font-family="system-ui, sans-serif" font-size="15" fill="#666">${label}</text>`,
        ...icons.map((icon, i) =>
            icon.replace(
                "{at}",
                `x="${l.label + l.gap + i * (l.cell + l.gap)}" y="${y}" width="${l.cell}" height="${l.cell}" color="${INK}"`,
            ),
        ),
    ].join("\n");

/** Labelled rows of icons on a light card. */
function sheet(rows: [label: string, icons: string[]][], l: Layout): string {
    const width = l.label + l.gap + NAMES.length * (l.cell + l.gap);
    const height = rows.length * (l.cell + l.gap) + l.gap;
    return [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
        `<rect width="${width}" height="${height}" rx="16" fill="#fbfaf7"/>`,
        ...rows.map(([label, icons], i) => row(icons, l.gap + i * (l.cell + l.gap), label, l)),
        "</svg>",
        "",
    ].join("\n");
}

// before-after.svg, and the Pen drawings as files
const pens = drawAll("pen", "pi");
mkdirSync(resolve(images, "pen"), { recursive: true });
NAMES.forEach((name, i) =>
    writeFileSync(resolve(images, "pen", `${name}.svg`), `${svgDocument(pens[i] ?? "")}\n`),
);
writeFileSync(
    resolve(images, "before-after.svg"),
    sheet(
        [
            ["Source", NAMES.map((name) => nestable(sourceSvg(name)))],
            ["Pen", pens.map((body) => nestable(svgDocument(body)))],
        ],
        { cell: 96, gap: 24, label: 88 },
    ),
);

// styles.svg: every style, ids moved to a prefix naming the style so rows never share one
const styleRows: [string, string[]][] = STYLE_NAMES.map((style) => [
    style,
    drawAll(style, "pi").map((body, i) =>
        nestable(svgDocument(reprefixIds(body, `pi-custom-${NAMES[i]}`, `${style}-${NAMES[i]}`))),
    ),
]);
writeFileSync(resolve(images, "styles.svg"), sheet(styleRows, { cell: 72, gap: 20, label: 112 }));
console.log(
    `${NAMES.length} icons in ${STYLE_NAMES.length} styles: ${resolve(images, "pen")}, ${resolve(images, "before-after.svg")}, ${resolve(images, "styles.svg")}`,
);
