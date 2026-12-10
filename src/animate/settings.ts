// The config's `animate` key: how strong and how fast the icons' hover animation is (core).

import { ConfigError } from "../config/errors.js";
import { isPlainRecord } from "../config/plain.js";

export interface AnimateSettings {
    /** How far boil moves the drawing, how deep flicker and twinkle go, how wide flow's gaps are: 0 to 1. */
    strength: number;
    /** A multiplier on each animation's base rate: 1 is the base cycle, 2 twice as fast. */
    speed: number;
}

/** One animation per style; Pixelate has none. */
export type AnimationKind = "boil" | "flicker" | "twinkle" | "flow";

export const ANIMATE_DEFAULTS: AnimateSettings = { strength: 0.25, speed: 1 };

export const ANIMATE_RANGES: {
    readonly strength: readonly [0, 1];
    readonly speed: readonly [0.25, 4];
} = { strength: [0, 1], speed: [0.25, 4] };

const KEYS = ["strength", "speed"] as const;

const thousandths = (v: number): number => Math.round(v * 1000) / 1000;

/**
 * Both values rounded to three decimals. Every entry point taking settings normalizes first, so the animation key,
 * the CSS and the frames always come from the same values.
 */
export function normalizeAnimate(a: AnimateSettings): AnimateSettings {
    return { strength: thousandths(a.strength), speed: thousandths(a.speed) };
}

/** `raw` (an object with optional `strength` and `speed`) over the defaults, in range and normalized. */
export function validateAnimate(raw: unknown, path: string): AnimateSettings {
    if (!isPlainRecord(raw)) throw new ConfigError(path, "must be an object");
    const out: AnimateSettings = { ...ANIMATE_DEFAULTS };
    for (const key of Object.keys(raw))
        if (!(KEYS as readonly string[]).includes(key))
            throw new ConfigError(`${path}.${key}`, "is not a known key");
    for (const key of KEYS) {
        if (!Object.hasOwn(raw, key)) continue;
        const v = raw[key];
        const [min, max] = ANIMATE_RANGES[key];
        if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max)
            throw new ConfigError(`${path}.${key}`, `must be a number from ${min} to ${max}`);
        out[key] = v;
    }
    return normalizeAnimate(out);
}
