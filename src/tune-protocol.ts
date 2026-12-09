// What the configurator page and the `tune` server send each other (core: the page imports it too).

import { ConfigError } from "./config/errors.js";
import { isPlainRecord, toPlainData } from "./config/plain.js";
import type { IconOverride, Target } from "./config/schema.js";
import type { ConfigFormat } from "./config/source.js";
import { type TunePayload, validateTunePayload } from "./config/url.js";
import { ICON_NAME, type PackId } from "./packs/ids.js";

/** A pack as the server reports it. */
export interface PackInfo {
    id: PackId;
    version: string | null;
    license: { spdx: string; text: string } | null;
    names: string[];
    /** Set when the pack is installed but cannot be listed (then `names` is empty). */
    error: string | null;
}

/** A named set of icons the page can show (a fixture, a sample, a pack's names). */
export interface IconSet {
    id: string;
    label: string;
    icons: { pack: PackId; name: string }[];
}

/** What the page starts from under `tune`. */
export interface TuneInitial {
    payload: TunePayload;
    custom: string[] | "*";
    customDir: string | null;
    overrides: Record<string, IconOverride>;
    idPrefix: string;
    targets: Target[];
    /**
     * The config file, or null when there is none. `revision`: SHA-256 hex over the config's absolute path, its
     * bytes, each of its dependencies (path and bytes, in order) and the canonical JSON of the loaded values
     * (`configHashInput` plus `out.dir` and `types`); "" when there was no config file.
     */
    file: { name: string; format: ConfigFormat; revision: string } | null;
    canSave: boolean;
    /** `pen-icons@<version>`, for the manifest. */
    generator: string;
}

/** Asks for the text a save would write. */
export interface ConfigTextRequest {
    payload: TunePayload;
    custom: string[] | "*";
    revision: string;
}

/** Writes the config: `text` is the exact new file text the user confirmed. */
export interface SaveRequest extends ConfigTextRequest {
    text: string;
}

export interface ConfigText {
    text: string;
    /** The current file's text; null when there is none. */
    old: string | null;
    /** Whether writing drops code or comments the writer cannot express. */
    replaces: boolean;
}

export type SaveResult =
    /** `revision` null: saved, but reading it back failed; the page must reload. */
    | { ok: true; path: string; backup: string | null; revision: string | null }
    | { ok: false; reason: "changed" | "invalid"; message: string };

const REVISION = /^[0-9a-f]{64}$/;

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function custom(raw: unknown): string[] | "*" {
    if (raw === "*") return "*";
    if (!Array.isArray(raw))
        throw new ConfigError("custom", 'must be a list of custom icon names, or "*"');
    const names: string[] = [];
    for (let i = 0; i < raw.length; i++) {
        const name: unknown = Object.hasOwn(raw, i) ? raw[i] : undefined;
        if (typeof name !== "string" || !ICON_NAME.test(name))
            throw new ConfigError(
                `custom.${i}`,
                'must be an icon name (letters, digits, "-" and "_", starting with a letter or digit)',
            );
        names.push(name);
    }
    return [...new Set(names)].sort(byCodeUnit);
}

function request(raw: unknown, withText: boolean): SaveRequest | ConfigTextRequest {
    const obj = toPlainData(raw);
    if (!isPlainRecord(obj)) throw new ConfigError("", "must be an object");
    const keys = withText
        ? ["payload", "custom", "revision", "text"]
        : ["payload", "custom", "revision"];
    for (const key of Object.keys(obj))
        if (!keys.includes(key)) throw new ConfigError(key, "is not a known key");
    for (const key of keys)
        if (!Object.hasOwn(obj, key) || obj[key] === undefined)
            throw new ConfigError(key, "is required");
    let payload: TunePayload;
    try {
        payload = validateTunePayload(obj.payload);
    } catch (e) {
        if (!(e instanceof ConfigError)) throw e;
        throw new ConfigError(e.path === "" ? "payload" : `payload.${e.path}`, e.reason);
    }
    const revision = obj.revision;
    if (typeof revision !== "string" || (revision !== "" && !REVISION.test(revision)))
        throw new ConfigError("revision", 'must be "" or 64 lowercase hex digits');
    const out: ConfigTextRequest = { payload, custom: custom(obj.custom), revision };
    if (!withText) return out;
    if (typeof obj.text !== "string") throw new ConfigError("text", "must be a string");
    return { ...out, text: obj.text };
}

/** A config text request, checked: the payload by the config's rules, custom names, the revision; a ConfigError. */
export function validateConfigTextRequest(raw: unknown): ConfigTextRequest {
    return request(raw, false);
}

/** A save request, checked as validateConfigTextRequest, plus the confirmed text; a ConfigError. */
export function validateSaveRequest(raw: unknown): SaveRequest {
    const r = request(raw, true);
    if (!("text" in r)) throw new ConfigError("text", "is required");
    return r;
}
