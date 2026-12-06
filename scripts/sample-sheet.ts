// The legibility sample's preview sheet: the three sample lists at default settings, seed `samples`, sizes 16
// and 24, with indices. Writes sample-sheet.html at the repository root (or the path given as the argument).
//
//   bun scripts/sample-sheet.ts [out.html]

import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { resolveConfig } from "../src/config/schema.js";
import { previewItems } from "../src/preview/run.js";
import { previewHtml } from "../src/preview/sheet.js";

const repo = resolve(import.meta.dir, "..");
const sample = (pack: string): unknown =>
    JSON.parse(readFileSync(resolve(repo, "samples", `${pack}.json`), "utf8"));

const config = resolveConfig({
    seed: "samples",
    sizes: [16, 24],
    icons: {
        lucide: sample("lucide"),
        tabler: sample("tabler"),
        "tabler-filled": sample("tabler-filled"),
    },
    out: { dir: "unused", targets: ["svg"] },
});
const items = await previewItems(config, repo);
const out = resolve(process.cwd(), process.argv[2] ?? resolve(repo, "sample-sheet.html"));
writeFileSync(out, previewHtml(items, { title: "Pen Icons legibility sample", indices: true }));
const failed = items.filter((i) => i.error !== null);
for (const i of failed) console.error(`${i.pack}/${i.name}: ${i.error}`);
console.log(`${items.length} icons, ${failed.length} failed: ${out}`);
process.exit(failed.length > 0 ? 1 : 0);
