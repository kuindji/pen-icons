// The config file's shape, and resolving a raw config into checked, defaulted values (core).

import { type AnimateSettings, validateAnimate } from "../animate/settings.js";
import { validateSizes } from "../draw.js";
import { ICON_NAME, PACK_IDS, type PackId } from "../packs/ids.js";
import {
    type BoundStyle,
    bindStyle,
    type StyleName,
    type StyleSettingsMap,
} from "../styles/index.js";
import type { HatchOverride } from "../svg/import.js";
import { ConfigError } from "./errors.js";
import { isPlainRecord, toPlainData } from "./plain.js";

export type Target = "svg" | "react" | "react-native";

export const TARGETS: readonly Target[] = ["svg", "react", "react-native"];

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export type IconLists = Partial<Record<PackId, string[] | "*">>;

export interface IconOverride {
    hatch?: HatchOverride;
}

/** The config's `style` and its `settings`: Pen when no style is named, else the named style's settings. */
export type StyleChoice = {
    [K in StyleName]: K extends "pen"
        ? { style?: K; settings?: DeepPartial<StyleSettingsMap[K]> }
        : { style: K; settings?: DeepPartial<StyleSettingsMap[K]> };
}[StyleName];

/** A config file's contents: the style choice and the settings every style shares. */
export type PenIconsConfig = StyleChoice & ConfigCommon;

export interface ConfigCommon {
    schema?: 1;
    seed?: string;
    sizes?: number[];
    /** Loop each icon's animation while its `animate` prop (or the inline SVG's `data-pi-animate`) is set. */
    animate?: Partial<AnimateSettings>;
    /** Needed by `generate`, `preview`, `tune`, the barrel and mode B; per-icon imports draw any icon. */
    icons?: IconLists;
    custom?: { dir: string };
    /** Keyed `<pack>/<name>`. */
    overrides?: Record<string, IconOverride>;
    /** `dir` and `targets` are needed by `generate`. */
    out?: { dir?: string; targets?: Target[]; idPrefix?: string };
    /** The barrel's declaration file, relative to the config file; `false` writes none. Default `pen-icons.d.ts`. */
    types?: string | false;
}

export interface ResolvedConfig {
    schema: 1;
    style: BoundStyle;
    seed: string;
    sizes: number[] | undefined;
    /** Undefined when the config has no `animate` key: then no animation markup is generated at all. */
    animate: AnimateSettings | undefined;
    /** Names de-duplicated and sorted; undefined when the config lists none. */
    icons: IconLists | undefined;
    /** As written: relative to the config file's directory, or absolute. */
    customDir: string | undefined;
    overrides: Record<string, IconOverride>;
    out: { dir: string | undefined; targets: Target[] | undefined; idPrefix: string };
    /** The declaration file as written (relative to the config file); null for none. */
    types: string | null;
}

/** A config with everything `generate` needs. */
export type GenerateConfig = ResolvedConfig & {
    icons: IconLists;
    out: { dir: string; targets: Target[]; idPrefix: string };
};

export const DEFAULT_STYLE: StyleName = "pen";
export const DEFAULT_SEED = "pen-icons";
export const DEFAULT_ID_PREFIX = "pi";
export const DEFAULT_TYPES = "pen-icons.d.ts";
const ID_PREFIX = /^[a-z][a-z0-9-]*$/;

/** Identity: gives a config file its types. */
export function defineConfig(c: PenIconsConfig): PenIconsConfig {
    return c;
}

const join = (path: string, key: string | number): string =>
    path === "" ? String(key) : `${path}.${key}`;

/** `raw` as an object with only `allowed` own keys; a ConfigError naming the first other key. */
function record(raw: unknown, path: string, allowed?: readonly string[]): Record<string, unknown> {
    if (!isPlainRecord(raw)) throw new ConfigError(path, "must be an object");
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
    if (typeof raw !== "string") throw new ConfigError("seed", "must be a string");
    return raw;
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

/** Overrides by `<pack>/<name>`; whether that icon is generated is checked by `generate`. */
function resolveOverrides(raw: unknown): Record<string, IconOverride> {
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
    const rawDir = field(obj, "dir", "out");
    const dir = rawDir === undefined ? undefined : nonEmptyString(rawDir, "out.dir");
    const rawTargets = field(obj, "targets", "out");
    let targets: Target[] | undefined;
    if (rawTargets !== undefined) {
        const listed = list(rawTargets, "out.targets");
        if (listed.length === 0)
            throw new ConfigError("out.targets", "must name at least one target");
        targets = [];
        for (const [i, t] of listed.entries()) {
            const target = TARGETS.find((k) => k === t);
            if (target === undefined)
                throw new ConfigError(`out.targets.${i}`, `must be one of ${TARGETS.join(", ")}`);
            if (targets.includes(target))
                throw new ConfigError(`out.targets.${i}`, "is listed twice");
            targets.push(target);
        }
    }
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
    return { dir, targets, idPrefix };
}

function resolveTypes(raw: unknown): string | null {
    if (raw === undefined) return DEFAULT_TYPES;
    if (raw === false) return null;
    if (typeof raw !== "string" || raw === "")
        throw new ConfigError("types", "must be a file path (a non-empty string) or false");
    return raw;
}

const CONFIG_KEYS = [
    "schema",
    "style",
    "settings",
    "seed",
    "sizes",
    "animate",
    "icons",
    "custom",
    "overrides",
    "out",
    "types",
] as const;

/** A raw config (a config file's default export or parsed JSON), checked and with defaults applied. */
export function resolveConfig(raw: unknown): ResolvedConfig {
    // one read of a plain copy: no getter runs twice, nothing the copy drops goes unnoticed
    const obj = record(toPlainData(raw), "", CONFIG_KEYS);
    const get = (key: (typeof CONFIG_KEYS)[number]): unknown => field(obj, key, "");
    const schema = get("schema");
    if (schema !== undefined && schema !== 1)
        throw new ConfigError("schema", "must be 1 (the only config schema version)");
    const style = resolveStyle(get("style"), get("settings"));
    const seed = resolveSeed(get("seed"));
    const sizes = resolveSizes(get("sizes"));
    const animateRaw = get("animate");
    const animate = animateRaw === undefined ? undefined : validateAnimate(animateRaw, "animate");
    const iconsRaw = get("icons");
    const icons =
        iconsRaw === undefined ? undefined : resolveIcons(iconsRaw, { allowCustom: true });
    const customRaw = get("custom");
    let customDir: string | undefined;
    if (customRaw !== undefined) {
        const custom = record(customRaw, "custom", ["dir"]);
        customDir = nonEmptyString(field(custom, "dir", "custom"), "custom.dir");
    }
    if (icons?.custom !== undefined && customDir === undefined)
        throw new ConfigError("custom.dir", "is required when icons lists custom icons");
    const overrides = resolveOverrides(get("overrides"));
    const outRaw = get("out");
    const out =
        outRaw === undefined
            ? { dir: undefined, targets: undefined, idPrefix: DEFAULT_ID_PREFIX }
            : resolveOut(outRaw);
    const types = resolveTypes(get("types"));
    return { schema: 1, style, seed, sizes, animate, icons, customDir, overrides, out, types };
}

/** The config's icon lists; a ConfigError at `icons` saying `purpose` needs them. */
export function requireIcons(c: ResolvedConfig, purpose: string): IconLists {
    if (c.icons === undefined) throw new ConfigError("icons", `is required for ${purpose}`);
    return c.icons;
}

/** The config, narrowed to what `generate` needs; a ConfigError at the first missing key. */
export function requireForGenerate(c: ResolvedConfig): GenerateConfig {
    const icons = requireIcons(c, "generate");
    const { dir, targets, idPrefix } = c.out;
    if (dir === undefined) throw new ConfigError("out.dir", "is required for generate");
    if (targets === undefined) throw new ConfigError("out.targets", "is required for generate");
    return { ...c, icons, out: { dir, targets, idPrefix } };
}

/** JSON with every object's keys sorted (by code unit), so equal values print equally. */
export function canonicalJson(value: unknown): string {
    return JSON.stringify(value, (_key, v: unknown) => {
        if (!isPlainRecord(v)) return v;
        // fromEntries defines own properties, so even a `__proto__` key survives
        return Object.fromEntries(
            Object.keys(v)
                .sort(byCodeUnit)
                .map((k) => [k, v[k]]),
        );
    });
}
