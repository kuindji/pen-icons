// The package's files tsc does not emit: the stubs and type files under dist/virtual, and dist/types/<target>.d.ts
// (the exact text `generate` writes to <target>/types.ts, plus the PenIcon type). Run by `bun run build` after tsc.

import { chmodSync, copyFileSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { supportFiles } from "../src/generate/targets.js";

const repo = resolve(import.meta.dir, "..");
const from = join(repo, "src/virtual");
const virtual = join(repo, "dist/virtual");
const types = join(repo, "dist/types");
mkdirSync(virtual, { recursive: true });
mkdirSync(types, { recursive: true });

// each per-icon `.d.ts` also as `.d.cts` (same text), for the `require` condition
const PER_ICON = ["react-icon.d.ts", "react-native-icon.d.ts", "svg.d.ts"];
for (const name of readdirSync(from)) {
    copyFileSync(join(from, name), join(virtual, name));
    if (PER_ICON.includes(name))
        copyFileSync(join(from, name), join(virtual, name.replace(/\.d\.ts$/, ".d.cts")));
}

const PEN_ICON = `import type { ReactElement } from "react";

/** A Pen Icons component. */
export type PenIcon = (props: PenIconProps) => ReactElement | null;
`;
for (const target of ["react", "react-native"] as const) {
    const file = supportFiles(target, []).find((f) => f.path === `${target}/types.ts`);
    if (file === undefined) throw new Error(`no ${target}/types.ts in supportFiles`);
    const text = `${file.content}\n${PEN_ICON}`;
    writeFileSync(join(types, `${target}.d.ts`), text);
    writeFileSync(join(types, `${target}.d.cts`), text);
}
chmodSync(join(repo, "dist/cli/bin.js"), 0o755);
