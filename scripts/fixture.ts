// The icons, seed and sizes the comparison sheet and the device fixture share, so the iPhone shows exactly the
// sheet's drawings.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const repo = resolve(import.meta.dir, "..");

export const FIXTURE_SEED = "fixture";
export const FIXTURE_SIZES: number[] = [16, 24];

export const FIXTURE_ICONS: { pack: string; name: string }[] = [
    ...["calendar", "bell", "settings", "bot", "ellipsis", "shopping-cart"].map((name) => ({
        pack: "lucide",
        name,
    })),
    { pack: "tabler", name: "calendar" },
    ...["heart", "keyboard", "star"].map((name) => ({ pack: "tabler-filled", name })),
    { pack: "custom", name: "ring" },
    { pack: "custom", name: "crossing" },
];

const DIRS: Record<string, string> = {
    lucide: "node_modules/lucide-static/icons",
    tabler: "node_modules/@tabler/icons/icons/outline",
    "tabler-filled": "node_modules/@tabler/icons/icons/filled",
    custom: "tests/fixtures/custom",
};

/** The icon's SVG text: a pack's file, or `tests/fixtures/custom/<name>.svg`. */
export function fixtureSvg(pack: string, name: string): string {
    const dir = DIRS[pack];
    if (dir === undefined) throw new Error(`unknown pack ${pack}`);
    return readFileSync(resolve(repo, dir, `${name}.svg`), "utf8");
}
