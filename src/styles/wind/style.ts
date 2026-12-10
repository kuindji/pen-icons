// The Wind style: public settings, their ranges, and the gust at each size.

import type { Style } from "../types.js";
import { isSmall, lerp, smallness } from "../shared/size.js";
import { type RangeTree, settingsValidator } from "../validate.js";
import { type Wind, windBody, windWork } from "./render.js";

export interface WindSettings {
    /** The plain icon's stroke width for a source stroke of 2. */
    width: number;
    /** Where the wind blows toward, degrees (0: left to right, 90: downward). */
    direction: number;
    /** The icon's scale about the box's centre. */
    scale: number;
    streaks: {
        /** Between scan rows across the wind. */
        spacing: number;
        /** The chance of a streak at each trailing edge. */
        density: number;
        /** The longest streak, units (seeded, skewed short). */
        length: number;
        /** The streaks' mean opacity (seeded ± 0.25). */
        opacity: number;
    };
}

export const WIND_DEFAULTS: WindSettings = {
    width: 1.8,
    direction: 0,
    scale: 0.84,
    streaks: { spacing: 0.45, density: 0.65, length: 7, opacity: 0.6 },
};

export const WIND_RANGES: RangeTree<WindSettings> = {
    width: [0.5, 4],
    direction: [0, 360],
    scale: [0.6, 1],
    streaks: { spacing: [0.2, 2], density: [0, 1], length: [0, 12], opacity: [0, 1] },
};

const INTEGERS: string[] = [];

/** The shortest streak drawn, full size. */
const SHORTEST = 0.3;

/** The small form's factors, in full at 16 px and below; `scale` moves this share of the way to 1 (0.84 → 0.9). */
const SMALL = {
    spacing: 2,
    minSpacing: 1.5,
    density: 0.6,
    length: 1,
    scale: 0.375,
    opacity: 0.2,
    lead: 1,
    shortest: 1.8,
};

/** The renderer's gust at `size` pixels: fewer, thicker, shorter streaks and a larger icon when small. */
export function windForSize(s: WindSettings, size: number | undefined): Wind {
    const t = smallness(size);
    return {
        width: s.width,
        direction: s.direction,
        scale: lerp(s.scale, s.scale + (1 - s.scale) * SMALL.scale, t),
        spacing: lerp(
            s.streaks.spacing,
            Math.max(SMALL.minSpacing, s.streaks.spacing * SMALL.spacing),
            t,
        ),
        density: lerp(s.streaks.density, s.streaks.density * SMALL.density, t),
        length: lerp(s.streaks.length, s.streaks.length * SMALL.length, t),
        opacity: lerp(s.streaks.opacity, Math.min(1, s.streaks.opacity + SMALL.opacity), t),
        lead: lerp(0, SMALL.lead, t),
        shortest: lerp(SHORTEST, SMALL.shortest, t),
        inner: !isSmall(size),
    };
}

export const windStyle: Style<WindSettings> = {
    name: "wind",
    animation: "flow",
    defaults: WIND_DEFAULTS,
    ranges: WIND_RANGES,
    integers: INTEGERS,
    validate: settingsValidator(WIND_DEFAULTS, WIND_RANGES, INTEGERS),
    lineWidth: (s) => s.width,
    draw: (art, s, ctx) =>
        windBody(art, {
            seed: ctx.seed,
            idPrefix: ctx.idPrefix,
            p: windForSize(s, ctx.size),
            animated: ctx.animated === true,
        }),
    work: (art, s, size) => windWork(art, windForSize(s, size)),
};
