// Settings validation shared by styles: a nested object of numbers merged over defaults, each within a range.

import { ConfigError } from "../config/errors.js";
import { isPlainRecord } from "../config/plain.js";

/** A settings shape (numbers, or nested groups of them) with `[min, max]` (inclusive) in place of each number. */
export type RangeTree<T> = {
    readonly [K in keyof T]: T[K] extends number ? readonly [number, number] : RangeTree<T[K]>;
};

/** `raw` (an object, or undefined for none) merged over `defaults`. Unknown keys, non-numbers and numbers out of range throw. */
export function mergeNumbers<T extends object>(
    raw: unknown,
    defaults: T,
    ranges: RangeTree<T>,
    path: string,
): T {
    // a fresh copy of the defaults, built in this realm (no structuredClone: core runs in any JS sandbox)
    if (raw === undefined) return mergeNumbers({}, defaults, ranges, path);
    if (!isPlainRecord(raw)) throw new ConfigError(path, "must be an object");
    const defs = defaults as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(raw))
        if (!Object.hasOwn(defs, key))
            throw new ConfigError(`${path}.${key}`, "is not a known setting");
    for (const key of Object.keys(defs)) {
        const def = defs[key];
        const range = (ranges as Record<string, unknown>)[key];
        const at = `${path}.${key}`;
        // own keys only: an inherited value is not a setting; a key given as undefined is a mistake
        const given = Object.hasOwn(raw, key);
        const value = given ? raw[key] : undefined;
        if (given && value === undefined) throw new ConfigError(at, "is undefined");
        if (typeof def === "number") {
            const [min, max] = range as readonly [number, number];
            if (!given) out[key] = def;
            else if (typeof value !== "number" || !Number.isFinite(value))
                throw new ConfigError(at, "must be a number");
            else if (value < min || value > max)
                throw new ConfigError(at, `must be between ${min} and ${max}`);
            else out[key] = value;
        } else
            out[key] = mergeNumbers(
                given ? value : undefined,
                def as object,
                range as RangeTree<object>,
                at,
            );
    }
    return out as T;
}

/** `raw` with the number at each dotted path rounded, copied along the way (the caller's object is not changed). */
function roundAt(raw: unknown, keys: readonly string[]): unknown {
    const [key, ...rest] = keys;
    if (key === undefined)
        return typeof raw === "number" && Number.isFinite(raw) ? Math.round(raw) : raw;
    if (!isPlainRecord(raw) || !Object.hasOwn(raw, key)) return raw;
    return { ...raw, [key]: roundAt(raw[key], rest) };
}

/**
 * A style's `validate`: `mergeNumbers` over `defaults` within `ranges`, with the count settings at `integers` (dotted
 * key paths) rounded before their range check.
 */
export function settingsValidator<S extends object>(
    defaults: S,
    ranges: RangeTree<S>,
    integers: readonly string[],
): (raw: unknown, path: string) => S {
    return (raw, path) =>
        mergeNumbers(
            integers.reduce((r, at) => roundAt(r, at.split(".")), raw),
            defaults,
            ranges,
            path,
        );
}
