// The Pixelate style: public settings, their ranges, and the grid at each size.

import type { Style } from "../types.js";
import { type RangeTree, settingsValidator } from "../validate.js";
import { type Pixelate, pixelateBody, pixelateWork } from "./render.js";

export interface PixelateSettings {
    /** The plain icon's stroke width for a source stroke of 2. */
    width: number;
    /** Cells per side. */
    grid: number;
    /** The share of a cell's 5 sample points that must be inked. */
    coverage: number;
}

export const PIXELATE_DEFAULTS: PixelateSettings = {
    width: 2.0,
    grid: 16,
    coverage: 0.5,
};

export const PIXELATE_RANGES: RangeTree<PixelateSettings> = {
    width: [0.5, 4],
    grid: [8, 48],
    coverage: [0.1, 0.9],
};

const INTEGERS = ["grid"];

/** The renderer's grid at `size` pixels: the settings at every size (16 cells is pixel-exact at 16 px). */
export function pixelateForSize(s: PixelateSettings, _size: number | undefined): Pixelate {
    return { width: s.width, grid: s.grid, coverage: s.coverage };
}

export const pixelateStyle: Style<PixelateSettings> = {
    name: "pixelate",
    animation: null,
    defaults: PIXELATE_DEFAULTS,
    ranges: PIXELATE_RANGES,
    integers: INTEGERS,
    validate: settingsValidator(PIXELATE_DEFAULTS, PIXELATE_RANGES, INTEGERS),
    lineWidth: (s) => s.width,
    draw: (art, s, ctx) =>
        pixelateBody(art, {
            seed: ctx.seed,
            idPrefix: ctx.idPrefix,
            p: pixelateForSize(s, ctx.size),
        }),
    work: (art, s, size) => pixelateWork(art, pixelateForSize(s, size)),
};
