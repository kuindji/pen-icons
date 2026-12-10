// Writing a config file from a resolved config (core): the text `tune` saves, in the file's own format.

import { validateAnimate } from "../animate/settings.js";
import { PACK_IDS } from "../packs/ids.js";
import { ConfigError } from "./errors.js";
import { isPlainRecord } from "./plain.js";
import {
    DEFAULT_ID_PREFIX,
    DEFAULT_TYPES,
    type IconLists,
    type ResolvedConfig,
    resolveIcons,
    resolveSeed,
    resolveSizes,
    resolveStyle,
} from "./schema.js";
import type { TunePayload } from "./url.js";

export type ConfigFormat = "ts" | "mjs" | "js" | "json";

const FORMATS: readonly ConfigFormat[] = ["ts", "mjs", "js", "json"];

/** The config format a file name says, by its extension alone; a ConfigError for any other extension. */
export function configFormatOf(path: string): ConfigFormat {
    const name = path.replace(/^.*[\\/]/, "");
    const dot = name.lastIndexOf(".");
    const format = dot <= 0 ? undefined : FORMATS.find((f) => f === name.slice(dot + 1));
    if (format === undefined)
        throw new ConfigError(
            "",
            `${path}: a config file must end in ${FORMATS.map((f) => `.${f}`).join(", ")}`,
        );
    return format;
}

/**
 * `c` with the tuned style (settings complete), seed, sizes and selection from `p` (resolved by the config's rules),
 * and `custom` as the custom icons (none: no entry); everything else (`customDir`, `overrides`, `out`, `types`) as in
 * `c`. A selection of no icon at all is `{}` when `c` listed icons (generate then clears its files) and unset when it
 * did not.
 */
export function withTuned(
    c: ResolvedConfig,
    p: TunePayload,
    custom: readonly string[] | "*",
): ResolvedConfig {
    const raw: Record<string, unknown> = {};
    for (const pack of PACK_IDS) {
        if (pack === "custom") {
            // no custom icons is no custom entry
            if (custom === "*" || custom.length > 0) raw.custom = custom;
        } else if (p.icons[pack] !== undefined) raw[pack] = p.icons[pack];
    }
    const selected = resolveIcons(raw, { allowCustom: true });
    if (selected.custom !== undefined && c.customDir === undefined)
        throw new ConfigError("custom.dir", "is required when icons lists custom icons");
    const lists = Object.values(selected);
    const empty = lists.every((list) => list !== "*" && list.length === 0);
    let icons: IconLists | undefined = selected;
    if (empty) icons = c.icons === undefined ? undefined : {};
    return {
        ...c,
        style: resolveStyle(p.style, p.settings),
        seed: resolveSeed(p.seed),
        sizes: resolveSizes(p.sizes),
        animate: p.animate === undefined ? undefined : validateAnimate(p.animate, "animate"),
        icons,
    };
}

/** The config file's object: keys in a fixed order, each only when set (`settings` always, complete). */
function fileObject(c: ResolvedConfig): Record<string, unknown> {
    const obj: Record<string, unknown> = {
        style: c.style.name,
        settings: c.style.settings,
        seed: c.seed,
    };
    if (c.sizes !== undefined) obj.sizes = c.sizes;
    if (c.animate !== undefined)
        obj.animate = { strength: c.animate.strength, speed: c.animate.speed };
    if (c.icons !== undefined) {
        const icons: Record<string, unknown> = {};
        for (const pack of PACK_IDS) {
            const value = c.icons[pack];
            if (value !== undefined) icons[pack] = value;
        }
        obj.icons = icons;
    }
    if (c.customDir !== undefined) obj.custom = { dir: c.customDir };
    if (Object.keys(c.overrides).length > 0) obj.overrides = c.overrides;
    const out: Record<string, unknown> = {};
    if (c.out.dir !== undefined) out.dir = c.out.dir;
    if (c.out.targets !== undefined) out.targets = c.out.targets;
    if (c.out.idPrefix !== DEFAULT_ID_PREFIX) out.idPrefix = c.out.idPrefix;
    if (Object.keys(out).length > 0) obj.out = out;
    if (c.types === null) obj.types = false;
    else if (c.types !== DEFAULT_TYPES) obj.types = c.types;
    return obj;
}

const INDENT = "    ";
const PRINT_WIDTH = 100;
const BARE_KEY = /^[A-Za-z_$][\w$]*$/;

const keyText = (key: string): string => (BARE_KEY.test(key) ? key : JSON.stringify(key));

/** `value` as a JavaScript literal at `depth`; `used` is how much of its first line is already taken. */
function literal(value: unknown, depth: number, used: number): string {
    const inner = INDENT.repeat(depth + 1);
    const close = INDENT.repeat(depth);
    if (Array.isArray(value)) {
        if (value.length === 0) return "[]";
        const items = value.map((v) => literal(v, depth + 1, inner.length));
        const inline = `[${items.join(", ")}]`;
        // the inline form plus the trailing comma fits the line
        if (!inline.includes("\n") && used + inline.length + 1 <= PRINT_WIDTH) return inline;
        return `[\n${items.map((item) => `${inner}${item},\n`).join("")}${close}]`;
    }
    if (isPlainRecord(value)) {
        const keys = Object.keys(value);
        if (keys.length === 0) return "{}";
        const lines = keys.map((k) => {
            const head = `${inner}${keyText(k)}: `;
            return `${head}${literal(value[k], depth + 1, head.length)},\n`;
        });
        return `{\n${lines.join("")}${close}}`;
    }
    return JSON.stringify(value);
}

/** The text of a config file holding `c`, in `format`, ending in a newline. */
export function configSource(c: ResolvedConfig, format: ConfigFormat): string {
    const obj = fileObject(c);
    if (format === "json") return `${JSON.stringify(obj, null, 4)}\n`;
    return `import { defineConfig } from "pen-icons";\n\nexport default defineConfig(${literal(obj, 0, 0)});\n`;
}
