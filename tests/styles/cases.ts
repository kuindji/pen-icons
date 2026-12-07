// The icons every style is checked and pinned on.

import type { Art } from "../../src/geom/types.js";

export interface StyleCase {
    pack: string;
    name: string;
    /** Relative to the repository root. */
    file: string;
}

const lucide = (name: string): StyleCase => ({
    pack: "lucide",
    name,
    file: `node_modules/lucide-static/icons/${name}.svg`,
});
const custom = (name: string): StyleCase => ({
    pack: "custom",
    name,
    file: `tests/fixtures/custom/${name}.svg`,
});
const TABLER_CALENDAR: StyleCase = {
    pack: "tabler",
    name: "calendar",
    file: "node_modules/@tabler/icons/icons/outline/calendar.svg",
};
export const TABLER_FILLED_HEART: StyleCase = {
    pack: "tabler-filled",
    name: "heart",
    file: "node_modules/@tabler/icons/icons/filled/heart.svg",
};
export const LUCIDE_CALENDAR = lucide("calendar");

/** Pen's golden files (`tests/fixtures/golden/<pack>-<name>.svg`), and the conformance suite's icons. */
export const GOLDEN_CASES: readonly StyleCase[] = [
    ...["calendar", "settings", "ellipsis", "chevron-right"].map(lucide),
    TABLER_CALENDAR,
    TABLER_FILLED_HEART,
    ...["boundary", "crossing", "ring"].map(custom),
];

/** The other styles' golden table (`tests/fixtures/golden/styles.json`). */
export const STYLE_GOLDEN_CASES: readonly StyleCase[] = [
    LUCIDE_CALENDAR,
    lucide("ellipsis"),
    TABLER_FILLED_HEART,
    custom("ring"),
    custom("crossing"),
];

const square = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
];

/**
 * Every part of an `Art` at once: a stroked and a filled body, a line without its own width, a dot, `wk`, a `clear`
 * that erases the first body's top-left corner, and an `over` dot at the centre of an otherwise empty cell of
 * Pixelate's default grid (so every style's drawing changes with it).
 */
export const LAYERED_ART: Art = {
    bodies: [square(4, 4, 20, 20), square(9, 9, 15, 15)],
    filled: [1],
    lines: [
        {
            pts: [
                [2, 22],
                [22, 22],
            ],
        },
    ],
    dots: [[12, 2, 1]],
    wk: 0.8,
    clear: [square(2, 2, 7, 7)],
    over: { dots: [[18.75, 6.75, 1]] },
};
