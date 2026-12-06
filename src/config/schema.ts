// The config file's shape, and resolving a raw config into checked, defaulted values (core).

import { validateSizes } from "../draw.js";
import { ICON_NAME, PACK_IDS, type PackId } from "../packs/ids.js";
import { type BoundStyle, bindStyle, type StyleName } from "../styles/index.js";
import type { PenSettings } from "../styles/pen/style.js";
import type { HatchOverride } from "../svg/import.js";
import { ConfigError } from "./errors.js";

export type Target = "svg" | "react" | "react-native";

export const TARGETS: readonly Target[] = ["svg", "react", "react-native"];

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export type IconLists = Partial<Record<PackId, string[] | "*">>;

export interface IconOverride {
    hatch?: HatchOverride;
}

export interface PenIconsConfig {
    schema?: 1;
    style?: StyleName;
    settings?: DeepPartial<PenSettings>;
    seed?: string;
    sizes?: number[];
    icons: IconLists;
    custom?: { dir: string };
    /** Keyed `<pack>/<name>`. */
    overrides?: Record<string, IconOverride>;
    out: { dir: string; targets: Target[]; idPrefix?: string };
}

export interface ResolvedConfig {
    schema: 1;
    style: BoundStyle;
    seed: string;
    sizes: number[] | undefined;
    /** Names de-duplicated and sorted. */
    icons: IconLists;
    /** As written: relative to the config file's directory, or absolute. */
    customDir: string | undefined;
    overrides: Record<string, IconOverride>;
    out: { dir: string; targets: Target[]; idPrefix: string };
}

export const DEFAULT_STYLE: StyleName = "pen";
export const DEFAULT_SEED = "pen-icons";
export const DEFAULT_ID_PREFIX = "pi";
const ID_PREFIX = /^[a-z][a-z0-9-]*$/;

/** Identity: gives a config file its types. */
export function defineConfig(c: PenIconsConfig): PenIconsConfig {
    return c;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);

const join = (path: string, key: string | number): string =>
    path === "" ? String(key) : `${path}.${key}`;

/** `raw` as an object with only `allowed` own keys; a ConfigError naming the first other key. */
function record(raw: unknown, path: string, allowed?: readonly string[]): Record<string, unknown> {
    if (!isRecord(raw)) throw new ConfigError(path, "must be an object");
    if (allowed !== undefined)
        for (const key of Object.keys(raw))
            if (!allowed.includes(key))
                throw new ConfigError(join(path, key), "is not a known key");
    return raw;
}

/** Own value at `key`; a key present but undefined is a mistake. */
function field(obj: Record<string, unknown>, key: string, path: string): unknown {
    if (!Object.hasOwn(obj, key)) return undefined;
    const v = obj[key];
    if (v === undefined) throw new ConfigError(join(path, key), "is undefined");
    return v;
}

/** The items of a dense array, each checked by index. */
function list(raw: unknown, path: string): unknown[] {
    if (!Array.isArray(raw)) throw new ConfigError(path, "must be a list");
    const out: unknown[] = [];
    for (let i = 0; i < raw.length; i++) {
        if (!Object.hasOwn(raw, i)) throw new ConfigError(join(path, i), "is missing");
        out.push(raw[i]);
    }
    return out;
}

function nonEmptyString(raw: unknown, path: string): string {
    if (typeof raw !== "string" || raw === "")
        throw new ConfigError(path, "must be a non-empty string");
    return raw;
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The named style bound to its settings (errors at `style` and `settings.…`). */
export function resolveStyle(style: unknown, settings: unknown): BoundStyle {
    if (style !== undefined && typeof style !== "string")
        throw new ConfigError("style", "must be a string");
    return bindStyle(style ?? DEFAULT_STYLE, settings, "settings");
}

/** The config seed (errors at `seed`). */
export function resolveSeed(raw: unknown): string {
    if (raw === undefined) return DEFAULT_SEED;
    return nonEmptyString(raw, "seed");
}

/** Pixel sizes, de-duplicated and sorted (errors at `sizes.…`). */
export function resolveSizes(raw: unknown): number[] | undefined {
    return validateSizes(raw);
}

/** Icon lists by pack: names de-duplicated and sorted, or `"*"` (errors at `icons.…`). */
export function resolveIcons(raw: unknown, opts: { allowCustom: boolean }): IconLists {
    const allowed = opts.allowCustom ? PACK_IDS : PACK_IDS.filter((p) => p !== "custom");
    const obj = record(raw, "icons");
    const out: IconLists = {};
    for (const key of Object.keys(obj)) {
        const at = join("icons", key);
        const pack = allowed.find((p) => p === key);
        if (pack === undefined)
            throw new ConfigError(
                at,
                PACK_IDS.some((p) => p === key)
                    ? "is not allowed here"
                    : `is not a known pack (known: ${allowed.join(", ")})`,
            );
        const value = field(obj, key, "icons");
        if (value === "*") {
            out[pack] = "*";
            continue;
        }
        if (!Array.isArray(value))
            throw new ConfigError(at, 'must be a list of icon names, or "*" for the whole pack');
        const names = list(value, at).map((name, i) => {
            if (typeof name !== "string" || !ICON_NAME.test(name))
                throw new ConfigError(
                    join(at, i),
                    'must be an icon name (letters, digits, "-" and "_", starting with a letter or digit)',
                );
            return name;
        });
        out[pack] = [...new Set(names)].sort(byCodeUnit);
    }
    return out;
}

function resolveHatch(raw: unknown, path: string): HatchOverride {
    if (raw === "none" || raw === "all") return raw;
    if (!Array.isArray(raw))
        throw new ConfigError(path, 'must be "none", "all" or a list of subpath indices');
    const indices = list(raw, path).map((v, i) => {
        if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0)
            throw new ConfigError(join(path, i), "must be a subpath index (an integer from 0)");
        return v;
    });
    return [...new Set(indices)].sort((a, b) => a - b);
}

function resolveOverrides(raw: unknown, icons: IconLists): Record<string, IconOverride> {
    const out: Record<string, IconOverride> = {};
    if (raw === undefined) return out;
    const obj = record(raw, "overrides");
    for (const key of Object.keys(obj).sort(byCodeUnit)) {
        const at = join("overrides", key);
        const slash = key.indexOf("/");
        const pack = PACK_IDS.find((p) => p === key.slice(0, slash));
        const name = key.slice(slash + 1);
        if (slash < 0 || pack === undefined || !ICON_NAME.test(name))
            throw new ConfigError(at, "must be keyed <pack>/<icon name>, e.g. lucide/calendar");
        const listed = icons[pack];
        if (listed === undefined || (listed !== "*" && !listed.includes(name)))
            throw new ConfigError(at, `names an icon that icons.${pack} does not list`);
        const value = record(field(obj, key, "overrides"), at, ["hatch"]);
        const override: IconOverride = {};
        const hatch = field(value, "hatch", at);
        if (hatch !== undefined) override.hatch = resolveHatch(hatch, join(at, "hatch"));
        out[key] = override;
    }
    return out;
}

function resolveOut(raw: unknown): ResolvedConfig["out"] {
    const obj = record(raw, "out", ["dir", "targets", "idPrefix"]);
    const dir = nonEmptyString(field(obj, "dir", "out"), "out.dir");
    const rawTargets = field(obj, "targets", "out");
    const targets = list(rawTargets, "out.targets");
    if (targets.length === 0) throw new ConfigError("out.targets", "must name at least one target");
    const seen: Target[] = [];
    targets.forEach((t, i) => {
        const target = TARGETS.find((k) => k === t);
        if (target === undefined)
            throw new ConfigError(`out.targets.${i}`, `must be one of ${TARGETS.join(", ")}`);
        if (seen.includes(target)) throw new ConfigError(`out.targets.${i}`, "is listed twice");
        seen.push(target);
    });
    const rawPrefix = field(obj, "idPrefix", "out");
    let idPrefix = DEFAULT_ID_PREFIX;
    if (rawPrefix !== undefined) {
        if (typeof rawPrefix !== "string" || !ID_PREFIX.test(rawPrefix))
            throw new ConfigError(
                "out.idPrefix",
                "must start with a lowercase letter, then lowercase letters, digits and -",
            );
        idPrefix = rawPrefix;
    }
    return { dir, targets: seen, idPrefix };
}

const CONFIG_KEYS = [
    "schema",
    "style",
    "settings",
    "seed",
    "sizes",
    "icons",
    "custom",
    "overrides",
    "out",
] as const;

/** A raw config (a config file's default export or parsed JSON), checked and with defaults applied. */
export function resolveConfig(raw: unknown): ResolvedConfig {
    const obj = record(raw, "", CONFIG_KEYS);
    const get = (key: (typeof CONFIG_KEYS)[number]): unknown => field(obj, key, "");
    const schema = get("schema");
    if (schema !== undefined && schema !== 1)
        throw new ConfigError("schema", "must be 1 (the only config schema version)");
    const style = resolveStyle(get("style"), get("settings"));
    const seed = resolveSeed(get("seed"));
    const sizes = resolveSizes(get("sizes"));
    const iconsRaw = get("icons");
    if (iconsRaw === undefined) throw new ConfigError("icons", "is required");
    const icons = resolveIcons(iconsRaw, { allowCustom: true });
    const customRaw = get("custom");
    let customDir: string | undefined;
    if (customRaw !== undefined) {
        const custom = record(customRaw, "custom", ["dir"]);
        customDir = nonEmptyString(field(custom, "dir", "custom"), "custom.dir");
    }
    if (icons.custom !== undefined && customDir === undefined)
        throw new ConfigError("custom.dir", "is required when icons lists custom icons");
    const overrides = resolveOverrides(get("overrides"), icons);
    const outRaw = get("out");
    if (outRaw === undefined) throw new ConfigError("out", "is required");
    const out = resolveOut(outRaw);
    return { schema: 1, style, seed, sizes, icons, customDir, overrides, out };
}

/** JSON with every object's keys sorted (by code unit), so equal values print equally. */
export function canonicalJson(value: unknown): string {
    return JSON.stringify(value, (_key, v: unknown) => {
        if (!isRecord(v)) return v;
        // fromEntries defines own properties, so even a `__proto__` key survives
        return Object.fromEntries(
            Object.keys(v)
                .sort(byCodeUnit)
                .map((k) => [k, v[k]]),
        );
    });
}
