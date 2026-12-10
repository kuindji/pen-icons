// The configurator's mark (configurator/mark.ts) drawn by Pen (pack `custom`, seed `configurator-mark`, BearingKind's finer
// icon pen), placed in BearingKind's 120-unit icon square at 1.2× about (60, 62), as its app icons
// are. Writes:
//   configurator/assets/mark.svg      the mark alone, ink `currentColor` (the header masks with it)
//   configurator/assets/favicon.svg   cream ink on the page's primary, full bleed
//
//   bun scripts/configurator-mark.ts           writes both
//   bun scripts/configurator-mark.ts --check   exits 1 when either is not what this script draws

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { MARK_VIEW, markSource, SQUARE } from "../configurator/mark.js";
import { resolveConfig } from "../src/config/schema.js";
import { drawIcon } from "../src/draw.js";
import { drawRequestFor } from "../src/generate/request.js";

const ASSETS = resolve(import.meta.dir, "../configurator/assets");
/** The page's light primary and BearingKind's cream. */
const BACKGROUND = "#873355";
const CREAM = "#F4E7CE";

/** Pen's drawing of `source`, placed in the icon square. */
export function markBody(source: string = markSource()): string {
    const config = resolveConfig({
        style: "pen",
        seed: "configurator-mark",
        // the finer pen BearingKind's drawn icons use at this scale (the default pen's lines read as blobs here)
        settings: {
            wobble: 0.1,
            outlineWidth: 0.75,
            lineWidth: 0.9,
            secondPass: 0.36,
            hatch: { angle: 60, spacing: 0.62, width: 0.24, opacity: 0.8, coverage: 0.55 },
        },
        icons: { custom: ["mark"] },
        custom: { dir: "mark" },
        out: { dir: "out", targets: ["svg"], idPrefix: "mark" },
    });
    const body = drawIcon(drawRequestFor(config, "custom", "mark", source)).drawings[0]?.body;
    if (body === undefined) throw new Error("Pen drew nothing for the mark");
    // Pen's 24 units back onto MARK_VIEW, then the icons' 1.2× about (60, 62)
    const v = MARK_VIEW;
    return `<g transform="translate(60 62) scale(1.2) translate(-60 -62)"><g transform="translate(${v.x} ${v.y}) scale(${v.side / 24})">${body}</g></g>`;
}

export function markFiles(): Map<string, string> {
    const body = markBody();
    const open = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SQUARE} ${SQUARE}"`;
    return new Map([
        ["mark.svg", `${open} color="#000">${body}</svg>\n`],
        [
            "favicon.svg",
            `${open} color="${CREAM}"><rect width="${SQUARE}" height="${SQUARE}" fill="${BACKGROUND}"/>${body}</svg>\n`,
        ],
    ]);
}

if (import.meta.main) {
    const files = markFiles();
    if (process.argv.includes("--check")) {
        for (const [name, content] of files) {
            let current = "";
            try {
                current = readFileSync(resolve(ASSETS, name), "utf8");
            } catch {
                // missing counts as stale
            }
            if (current !== content) {
                console.log(
                    `configurator/assets/${name} is stale; run \`bun scripts/configurator-mark.ts\``,
                );
                process.exit(1);
            }
        }
    } else {
        mkdirSync(ASSETS, { recursive: true });
        for (const [name, content] of files) {
            writeFileSync(resolve(ASSETS, name), content);
            console.log(`wrote configurator/assets/${name} (${content.length} bytes)`);
        }
    }
}
