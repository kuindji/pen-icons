// A stub `pen-icons` package in a temp project, so a config file's `import … from "pen-icons"` resolves as written.

import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const INDEX = resolve(import.meta.dir, "../src/index.ts");

/** `dir/node_modules/pen-icons/`: an ES module package whose entry re-exports this repository's core. */
export function stubPenIcons(dir: string): void {
    const pkg = join(dir, "node_modules", "pen-icons");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(
        join(pkg, "package.json"),
        JSON.stringify({ name: "pen-icons", type: "module", exports: "./index.ts" }),
    );
    writeFileSync(join(pkg, "index.ts"), `export * from ${JSON.stringify(INDEX)};\n`);
}
