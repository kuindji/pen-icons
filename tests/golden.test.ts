// Golden output: fixed icons drawn at the defaults must not change. `UPDATE_GOLDEN=1` rewrites the files.

import { expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { drawIcon, svgDocument } from "../src/draw.js";
import { bindStyle } from "../src/styles/index.js";

const ROOT = new URL("../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, ROOT), "utf8");

const CASES: { pack: string; name: string; file: string }[] = [
    ...["calendar", "settings", "ellipsis", "chevron-right"].map((name) => ({
        pack: "lucide",
        name,
        file: `node_modules/lucide-static/icons/${name}.svg`,
    })),
    {
        pack: "tabler",
        name: "calendar",
        file: "node_modules/@tabler/icons/icons/outline/calendar.svg",
    },
    {
        pack: "tabler-filled",
        name: "heart",
        file: "node_modules/@tabler/icons/icons/filled/heart.svg",
    },
    ...["boundary", "crossing", "ring"].map((name) => ({
        pack: "custom",
        name,
        file: `tests/fixtures/custom/${name}.svg`,
    })),
];

const update = process.env.UPDATE_GOLDEN === "1";

for (const c of CASES)
    test(`golden ${c.pack}/${c.name}`, () => {
        const icon = drawIcon({
            svg: read(c.file),
            pack: c.pack,
            name: c.name,
            style: bindStyle("pen", {}),
            seed: "golden",
            idPrefix: `pi-${c.pack}-${c.name}`,
        });
        const doc = svgDocument(icon.drawings[0]!.body) + "\n";
        const golden = new URL(`tests/fixtures/golden/${c.pack}-${c.name}.svg`, ROOT);
        if (update) writeFileSync(golden, doc);
        expect(existsSync(golden)).toBe(true);
        expect(doc).toBe(readFileSync(golden, "utf8"));
    });
