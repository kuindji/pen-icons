// The settings panel's model: one control per setting a style declares (from STYLE_SETTINGS, never per style),
// reading and writing settings by dotted path, the sizes field and the seed.

import { resolveSizes, type StyleSettingsInfo } from "../../src/index.js";

export interface Control {
    /** Dotted (`hatch.angle`). */
    path: string;
    label: string;
    min: number;
    max: number;
    step: number;
    integer: boolean;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);

/** The last segment of `path`, split at camel humps and lower-cased (`lineWidth` → "line width"). */
export function labelOf(path: string): string {
    const last = path.slice(path.lastIndexOf(".") + 1);
    return last.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
}

/** The power of ten at or below `x` (exact for negative powers: 0.001, not 0.0010000000000000002). */
function powerOfTenAtOrBelow(x: number): number {
    const e = Math.floor(Math.log10(x));
    return e >= 0 ? 10 ** e : 1 / 10 ** -e;
}

/** Every leaf of `info.ranges`, depth-first in key order. */
export function controlsFor(info: StyleSettingsInfo): Control[] {
    const out: Control[] = [];
    const walk = (tree: unknown, prefix: string): void => {
        if (!isRecord(tree)) return;
        for (const [key, v] of Object.entries(tree)) {
            const path = prefix === "" ? key : `${prefix}.${key}`;
            if (Array.isArray(v)) {
                const [min, max] = v as [number, number];
                const integer = info.integers.includes(path);
                out.push({
                    path,
                    label: labelOf(path),
                    min,
                    max,
                    step: integer ? 1 : powerOfTenAtOrBelow((max - min) / 200),
                    integer,
                });
            } else walk(v, path);
        }
    };
    walk(info.ranges, "");
    return out;
}

export function valueAt(settings: unknown, path: string): number {
    let at: unknown = settings;
    for (const key of path.split(".")) {
        if (!isRecord(at) || !Object.hasOwn(at, key)) throw new RangeError(`no setting ${path}`);
        at = at[key];
    }
    if (typeof at !== "number") throw new RangeError(`setting ${path} is not a number`);
    return at;
}

/** A copy of `settings` with `value` at `path`; the input is not changed. */
export function withValue(settings: unknown, path: string, value: number): unknown {
    const [key, ...rest] = path.split(".");
    if (key === undefined || !isRecord(settings) || !Object.hasOwn(settings, key))
        throw new RangeError(`no setting ${path}`);
    return {
        ...settings,
        [key]: rest.length === 0 ? value : withValue(settings[key], rest.join("."), value),
    };
}

/** `value` within the control's range, rounded when it is a count; NaN stays NaN (the caller ignores it). */
export function clampValue(c: Control, value: number): number {
    if (Number.isNaN(value)) return value;
    const v = Math.min(c.max, Math.max(c.min, value));
    return c.integer ? Math.round(v) : v;
}

/** `clampValue`, then rounded to the step's decimals (a slider's float noise dropped). */
export function snapValue(c: Control, value: number): number {
    const v = clampValue(c, value);
    const decimals = Math.max(0, -Math.floor(Math.log10(c.step)));
    return Number(v.toFixed(decimals));
}

/** "16, 24" → [16, 24]; "" → undefined (unsized); anything else an error, checked by the config's own rules. */
export function parseSizes(text: string): { sizes: number[] | undefined; error: string | null } {
    if (text.trim() === "") return { sizes: undefined, error: null };
    const tokens = text.split(",").flatMap((t) => t.trim().split(/\s+/));
    const numbers: number[] = [];
    for (const t of tokens) {
        if (!/^\d+$/.test(t))
            return {
                sizes: undefined,
                error: t === "" ? "an empty size between commas" : `"${t}" is not a whole number`,
            };
        numbers.push(Number(t));
    }
    try {
        return { sizes: resolveSizes(numbers), error: null };
    } catch (e) {
        return { sizes: undefined, error: e instanceof Error ? e.message : String(e) };
    }
}

/** 8 base36 characters from crypto.getRandomValues. */
export function newSeed(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    let out = "";
    for (const b of bytes) out += (b % 36).toString(36);
    return out;
}
