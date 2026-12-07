// The device fixture's icons: each listed style's React Native components for the fixture icons (the comparison
// sheet's icons, seed and sizes, default settings), laid out as `generate` writes them, and an index the fixture
// app renders.
//
//   bun scripts/device-fixture.ts --styles <id>,…

import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { drawIcon } from "../src/draw.js";
import { componentName } from "../src/generate/names.js";
import { reactNativeFile, supportFiles } from "../src/generate/targets.js";
import { bindStyle, STYLE_NAMES, type StyleName } from "../src/styles/index.js";
import { FIXTURE_ICONS, FIXTURE_SEED, FIXTURE_SIZES, fixtureSvg } from "./fixture.js";

const repo = resolve(import.meta.dir, "..");
const root = join(repo, "tests/device/icons");

const { values } = parseArgs({
    args: process.argv.slice(2),
    options: { styles: { type: "string" } },
});
if (values.styles === undefined) {
    console.error("usage: bun scripts/device-fixture.ts --styles <id>,…");
    process.exit(1);
}
// each listed once: a repeat would import the same module twice under one name
const styles: StyleName[] = [...new Set(values.styles.split(","))].map((s) => {
    const id = STYLE_NAMES.find((n) => n === s);
    if (id === undefined) {
        console.error(`unknown style "${s}" (known: ${STYLE_NAMES.join(", ")})`);
        process.exit(1);
    }
    return id;
});

rmSync(root, { recursive: true, force: true });
const write = (path: string, content: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
};

for (const style of styles) {
    const bound = bindStyle(style, {});
    const icons = FIXTURE_ICONS.map(({ pack, name }) =>
        drawIcon({
            svg: fixtureSvg(pack, name),
            pack,
            name,
            style: bound,
            seed: FIXTURE_SEED,
            sizes: FIXTURE_SIZES,
            idPrefix: `pi-${pack}-${name}`,
        }),
    );
    for (const f of [...icons.map(reactNativeFile), ...supportFiles("react-native", icons)])
        write(`${style}/${f.path}`, f.content);
}

const ident = (style: string): string => `s_${style.replace(/-/g, "_")}`;
write(
    "index.ts",
    `// Written by scripts/device-fixture.ts: the fixture's styles and icons, in order.
import type { ComponentType } from "react";
import type { PenIconProps } from "./${styles[0]}/react-native/types";
${styles.map((s) => `import * as ${ident(s)} from "./${s}/react-native/index";`).join("\n")}

export const FIXTURE: { style: string; icons: { name: string; Icon: ComponentType<PenIconProps> }[] }[] = [
${styles
    .map(
        (s) =>
            `    {\n        style: "${s}",\n        icons: [\n${FIXTURE_ICONS.map((i) => `            { name: "${i.pack}/${i.name}", Icon: ${ident(s)}.${componentName(i.pack, i.name)} },`).join("\n")}\n        ],\n    },`,
    )
    .join("\n")}
];
`,
);
console.log(`${styles.length} styles × ${FIXTURE_ICONS.length} icons: ${root}`);
