// The legibility sample's preview sheet: the three sample lists at default settings, seed `samples`, sizes 16
// and 24, with indices, in one style (Pen by default). `--spot <n>` also writes a spot sheet: n icons per pack
// outside the sample, picked by a seeded draw from the sorted remaining names (the same picks for every style).
// Writes sample-sheet.html (Pen) or sample-sheet-<style>.html at the repository root, or the path given.
//
//   bun scripts/sample-sheet.ts [--style <id>] [--spot <n>] [out.html]

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { resolveConfig } from "../src/config/schema.js";
import { openPack } from "../src/packs/index.js";
import { previewItems } from "../src/preview/run.js";
import { type PreviewItem, previewHtml } from "../src/preview/sheet.js";
import { mulberry32, seedOf } from "../src/random.js";
import { STYLE_NAMES } from "../src/styles/index.js";

const repo = resolve(import.meta.dir, "..");
const PACKS = ["lucide", "tabler", "tabler-filled"] as const;

const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    options: { style: { type: "string" }, spot: { type: "string" } },
    allowPositionals: true,
});
const style = values.style ?? "pen";
if (!STYLE_NAMES.some((n) => n === style)) {
    console.error(`unknown style "${style}" (known: ${STYLE_NAMES.join(", ")})`);
    process.exit(1);
}
const spot = values.spot === undefined ? 0 : Number(values.spot);
if (!Number.isInteger(spot) || spot < (values.spot === undefined ? 0 : 1)) {
    console.error(`--spot must be a positive whole number, not "${values.spot}"`);
    process.exit(1);
}

const sample = (pack: string): string[] =>
    JSON.parse(readFileSync(resolve(repo, "samples", `${pack}.json`), "utf8")) as string[];

/** The items of a sheet of these icon lists, in the style, seed `samples`, sizes 16 and 24. */
async function sheetItems(lists: Record<(typeof PACKS)[number], string[]>): Promise<PreviewItem[]> {
    const config = resolveConfig({
        style,
        seed: "samples",
        sizes: [16, 24],
        icons: lists,
        out: { dir: "unused", targets: ["svg"] },
    });
    return previewItems(config, repo);
}

/** Writes the sheet, prints its failures and markup line; returns how many items failed. */
function writeSheet(path: string, title: string, items: readonly PreviewItem[]): number {
    writeFileSync(path, previewHtml(items, { title, indices: true }));
    // an item fails when it fails as configured or its drawing without sizes fails
    const failed = items.filter((i) => i.error !== null || typeof i.baseError === "string");
    for (const i of failed) console.error(`${i.pack}/${i.name}: ${i.error ?? i.baseError}`);
    const sizes: { n: number; key: string }[] = [];
    for (const i of items)
        for (const icon of [i.base, i.sized])
            for (const d of icon?.drawings ?? [])
                sizes.push({ n: d.body.length, key: `${i.pack}/${i.name}` });
    sizes.sort((a, b) => a.n - b.n);
    const max = sizes[sizes.length - 1];
    const median = sizes[Math.floor(sizes.length / 2)]?.n ?? 0;
    console.log(`${items.length} icons, ${failed.length} failed: ${path}`);
    console.log(`markup: median ${median}, max ${max?.n ?? 0} (${max?.key ?? "-"})`);
    return failed.length;
}

const out = resolve(
    process.cwd(),
    positionals[0] ??
        resolve(repo, style === "pen" ? "sample-sheet.html" : `sample-sheet-${style}.html`),
);
let failed = writeSheet(
    out,
    `Pen Icons legibility sample (${style})`,
    await sheetItems({
        lucide: sample("lucide"),
        tabler: sample("tabler"),
        "tabler-filled": sample("tabler-filled"),
    }),
);

if (spot > 0) {
    // one stream over the packs in order, a partial shuffle of each pack's sorted names outside the sample
    const rnd = mulberry32(seedOf("spot"));
    const lists = {} as Record<(typeof PACKS)[number], string[]>;
    for (const pack of PACKS) {
        const inSample = new Set(sample(pack));
        const rest = (await (await openPack(pack, { baseDir: repo })).list()).filter(
            (n) => !inSample.has(n),
        );
        const n = Math.min(spot, rest.length);
        if (n < spot) console.log(`note: ${pack} has only ${n} icons outside the sample`);
        for (let i = 0; i < n; i++) {
            const j = i + Math.floor(rnd() * (rest.length - i));
            [rest[i], rest[j]] = [rest[j]!, rest[i]!];
        }
        lists[pack] = rest.slice(0, n).sort();
    }
    failed += writeSheet(
        resolve(dirname(out), `spot-sheet-${style}.html`),
        `Pen Icons spot check (${style})`,
        await sheetItems(lists),
    );
}
process.exit(failed > 0 ? 1 : 0);
