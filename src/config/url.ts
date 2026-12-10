// The tune URL: style, settings, seed, sizes and pack icon lists in a fragment the website reads (core).

import { type AnimateSettings, validateAnimate } from "../animate/settings.js";
import { base64ToUtf8, utf8ToBase64 } from "../base64.js";
import type { PackId } from "../packs/ids.js";
import type { StyleName } from "../styles/index.js";
import { ConfigError } from "./errors.js";
import { isPlainRecord, toPlainData } from "./plain.js";
import {
    canonicalJson,
    type ResolvedConfig,
    resolveIcons,
    resolveSeed,
    resolveSizes,
    resolveStyle,
} from "./schema.js";

export const TUNE_URL = "https://pen-icons.bearingkind.com/";

/** The fragment's format version. */
export const TUNE_VERSION = 1;

export interface TunePayload {
    style: StyleName;
    settings: unknown;
    seed: string;
    sizes?: number[];
    /** Complete when present; absent means no animation (and in every link made before it existed). */
    animate?: AnimateSettings;
    /** Never custom icons: their names and SVGs stay on the user's machine. */
    icons: Partial<Record<Exclude<PackId, "custom">, string[] | "*">>;
}

const PAYLOAD_KEYS = ["style", "settings", "seed", "sizes", "animate", "icons"];
/** Everything but `sizes` is on the wire; `settings` may still be partial (merged over the defaults). */
const REQUIRED_KEYS = ["style", "settings", "seed", "icons"];

/** What `tune` sends for a config: no custom icons, `sizes` only when set; a config without icons has none. */
export function tunePayload(c: ResolvedConfig): TunePayload {
    const { custom: _, ...icons } = c.icons ?? {};
    const p: TunePayload = { style: c.style.name, settings: c.style.settings, seed: c.seed, icons };
    if (c.sizes !== undefined) p.sizes = c.sizes;
    if (c.animate !== undefined) p.animate = c.animate;
    return p;
}

/** `raw` checked by the config's own rules, in canonical shape (settings complete, names sorted); only `sizes` may be absent. */
export function validateTunePayload(raw: unknown): TunePayload {
    const obj = toPlainData(raw);
    if (!isPlainRecord(obj)) throw new ConfigError("", "must be an object");
    for (const key of Object.keys(obj))
        if (!PAYLOAD_KEYS.includes(key)) throw new ConfigError(key, "is not a known key");
    for (const key of REQUIRED_KEYS)
        if (!Object.hasOwn(obj, key) || obj[key] === undefined)
            throw new ConfigError(key, "is required");
    const get = (key: string): unknown => (Object.hasOwn(obj, key) ? obj[key] : undefined);
    const style = resolveStyle(get("style"), get("settings"));
    const p: TunePayload = {
        style: style.name,
        settings: style.settings,
        seed: resolveSeed(get("seed")),
        icons: resolveIcons(get("icons"), { allowCustom: false }),
    };
    const sizes = resolveSizes(get("sizes"));
    if (sizes !== undefined) p.sizes = sizes;
    const animate = get("animate");
    if (animate !== undefined) p.animate = validateAnimate(animate, "animate");
    return p;
}

const toBase64Url = (b: string): string =>
    b.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

function fromBase64Url(s: string): string {
    if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1)
        throw new ConfigError("url", "the c parameter is not base64url");
    const b = s.replace(/-/g, "+").replace(/_/g, "/");
    return b + "=".repeat((4 - (b.length % 4)) % 4);
}

/** `<base>#v=1&c=<base64url of the payload's canonical JSON>`; any fragment of `base` is replaced. */
export function encodeTuneUrl(p: TunePayload, base: string = TUNE_URL): string {
    let url: URL;
    try {
        url = new URL(base);
    } catch {
        throw new ConfigError("url", `"${base}" is not a URL`);
    }
    if (url.protocol !== "https:" && url.protocol !== "http:")
        throw new ConfigError("url", `must be an http or https URL, not ${url.protocol}`);
    const json = canonicalJson(validateTunePayload(p));
    url.hash = `v=${TUNE_VERSION}&c=${toBase64Url(utf8ToBase64(json))}`;
    return url.href;
}

/** The payload in a tune URL's fragment (with or without `#`). */
export function decodeTuneFragment(fragment: string): TunePayload {
    const params = new URLSearchParams(fragment.startsWith("#") ? fragment.slice(1) : fragment);
    const one = (key: string): string => {
        const values = params.getAll(key);
        if (values.length !== 1)
            throw new ConfigError("url", `the fragment must have exactly one ${key} parameter`);
        return values[0] ?? "";
    };
    const v = one("v");
    if (v !== String(TUNE_VERSION))
        throw new ConfigError("url", `unsupported tune URL version "${v}" (this package reads 1)`);
    let json: string;
    try {
        json = base64ToUtf8(fromBase64Url(one("c")));
    } catch (e) {
        if (e instanceof ConfigError) throw e;
        throw new ConfigError("url", "the c parameter is not base64url of UTF-8 text");
    }
    let raw: unknown;
    try {
        raw = JSON.parse(json);
    } catch {
        throw new ConfigError("url", "the c parameter is not JSON");
    }
    return validateTunePayload(raw);
}
