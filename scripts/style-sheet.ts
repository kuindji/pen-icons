// The comparison sheet: a set of icons in every style at 16, 24 and 48 px, one table per theme (light, then dark),
// for tuning and for the owner. Defaults: every registered style, the device fixture's icons and seed.
//
//   bun scripts/style-sheet.ts [--styles <id>,…] [--icons <pack>/<name>,…] [--seed <s>] [out.html]

import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { utf8ToBase64 } from "../src/base64.js";
import { type DrawnIcon, drawIcon, pickDrawing, reprefixIds } from "../src/draw.js";
import { bindStyle, STYLE_NAMES, type StyleName } from "../src/styles/index.js";
import { FIXTURE_ICONS, FIXTURE_SEED, FIXTURE_SIZES, fixtureSvg } from "./fixture.js";

const repo = resolve(import.meta.dir, "..");
const SHOWN = [16, 24, 48];
const THEMES = [
    { id: "light", bg: "#ffffff", ink: "#1c1c1c" },
    { id: "dark", bg: "#17181b", ink: "#ececec" },
];

const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    options: { styles: { type: "string" }, icons: { type: "string" }, seed: { type: "string" } },
    allowPositionals: true,
});

// each listed once: a repeat would repeat its ids on the sheet
const styles: StyleName[] =
    values.styles === undefined
        ? [...STYLE_NAMES]
        : [...new Set(values.styles.split(","))].map((s) => {
              const id = STYLE_NAMES.find((n) => n === s);
              if (id === undefined) {
                  console.error(`unknown style "${s}" (known: ${STYLE_NAMES.join(", ")})`);
                  process.exit(1);
              }
              return id;
          });
const icons =
    values.icons === undefined
        ? FIXTURE_ICONS
        : [...new Set(values.icons.split(","))].map((key) => {
              const at = key.indexOf("/");
              return { pack: key.slice(0, at), name: key.slice(at + 1) };
          });
const seed = values.seed ?? FIXTURE_SEED;
const out = resolve(process.cwd(), positionals[0] ?? resolve(repo, "style-sheet.html"));

const esc = (s: string): string =>
    s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Each style's drawn icons (or the error), drawn once and shown in both themes. */
const drawn = new Map<string, DrawnIcon | string>();
let failures = 0;
for (const style of styles) {
    const bound = bindStyle(style, {});
    for (const { pack, name } of icons) {
        try {
            drawn.set(
                `${style}/${pack}/${name}`,
                drawIcon({
                    svg: fixtureSvg(pack, name),
                    pack,
                    name,
                    style: bound,
                    seed,
                    sizes: FIXTURE_SIZES,
                    idPrefix: `pi-${pack}-${name}`,
                }),
            );
        } catch (e) {
            failures++;
            drawn.set(`${style}/${pack}/${name}`, (e as Error).message);
            console.error(`${style} ${pack}/${name}: ${(e as Error).message}`);
        }
    }
}

function cell(style: StyleName, pack: string, name: string, theme: string): string {
    const icon = drawn.get(`${style}/${pack}/${name}`)!;
    if (typeof icon === "string") return `<td class="error">${esc(icon)}</td>`;
    return `<td>${SHOWN.map((size) => {
        const d = pickDrawing(icon, size);
        // every copy its own ids: the 24 and 48 px copies show the same drawing
        const body = reprefixIds(d.body, d.idPrefix, `s-${style}-${pack}-${name}-${theme}-${size}`);
        return `<svg width="${size}" height="${size}" viewBox="0 0 24 24">${body}</svg>`;
    }).join("")}</td>`;
}

function table(theme: (typeof THEMES)[number]): string {
    const head = icons.map((i) => `<th>${esc(`${i.pack}/${i.name}`)}</th>`).join("");
    const source = icons
        .map((i) => {
            let svg: string;
            try {
                svg = fixtureSvg(i.pack, i.name);
            } catch (e) {
                return `<td class="error">${esc((e as Error).message)}</td>`;
            }
            const src = `data:image/svg+xml;base64,${utf8ToBase64(svg)}`;
            return `<td>${SHOWN.map((size) => `<img alt="" width="${size}" height="${size}" src="${src}">`).join("")}</td>`;
        })
        .join("");
    const rows = styles
        .map(
            (s) =>
                `<tr><th>${s}</th>${icons.map((i) => cell(s, i.pack, i.name, theme.id)).join("")}</tr>`,
        )
        .join("\n");
    return `<h2>${theme.id}</h2>
<table class="${theme.id}" style="background:${theme.bg};color:${theme.ink}">
<tr><th></th>${head}</tr>
<tr><th>source</th>${source}</tr>
${rows}
</table>`;
}

writeFileSync(
    out,
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pen Icons styles</title>
<style>
body { margin: 16px; font: 13px/1.4 system-ui, sans-serif; color: #1d1d1b; background: #f4f4f1; }
table { border-collapse: collapse; margin-bottom: 24px; }
th, td { padding: 8px 10px; vertical-align: bottom; white-space: nowrap; }
th { font: 11px ui-monospace, monospace; text-align: left; }
td svg, td img { margin-right: 8px; vertical-align: bottom; }
.light img { background: #fff; }
.dark img { background: #fff; border-radius: 3px; }
td.error { color: #d9534f; max-width: 160px; font-size: 11px; white-space: normal; }
</style>
</head>
<body>
<h1>Pen Icons styles</h1>
<p>Seed <code>${esc(seed)}</code>, sizes ${FIXTURE_SIZES.join(" and ")} drawn; each cell at ${SHOWN.join(", ")} px.</p>
${THEMES.map(table).join("\n")}
</body>
</html>
`,
);
console.log(`${styles.length} styles × ${icons.length} icons, ${failures} failed: ${out}`);
process.exit(failures > 0 ? 1 : 0);
