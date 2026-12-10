// The registered styles, and binding one to its settings by name.

import { ConfigError } from "../config/errors.js";
import { brushStyle } from "./brush/style.js";
import { constellationStyle } from "./constellation/style.js";
import { cutPaperStyle } from "./cut-paper/style.js";
import { dryBrushStyle } from "./dry-brush/style.js";
import { penStyle } from "./pen/style.js";
import { neonStyle } from "./neon/style.js";
import { pencilStyle } from "./pencil/style.js";
import { pixelateStyle } from "./pixelate/style.js";
import { roughStyle } from "./rough/style.js";
import { spatterStyle } from "./spatter/style.js";
import { stampStyle } from "./stamp/style.js";
import { windStyle } from "./wind/style.js";
import type { BoundStyle, Style } from "./types.js";

export type { BoundStyle, DrawContext, Style } from "./types.js";

/**
 * Every style, keyed by id in display order. Adding a style: its `style.ts` and `render.ts`, one line here, and its
 * exports in `src/index.ts`.
 */
const REGISTRY = {
    pen: penStyle,
    brush: brushStyle,
    "dry-brush": dryBrushStyle,
    pencil: pencilStyle,
    rough: roughStyle,
    spatter: spatterStyle,
    neon: neonStyle,
    constellation: constellationStyle,
    "cut-paper": cutPaperStyle,
    stamp: stampStyle,
    pixelate: pixelateStyle,
    wind: windStyle,
};

export type StyleName = keyof typeof REGISTRY;

/** Each style's settings type. */
export type StyleSettingsMap = {
    [K in StyleName]: (typeof REGISTRY)[K] extends Style<infer S> ? S : never;
};

/** The style ids in display order. */
export const STYLE_NAMES: readonly StyleName[] = Object.keys(REGISTRY) as StyleName[];

/** A style's settings as the web configurator reads them. */
export interface StyleSettingsInfo {
    defaults: unknown;
    ranges: unknown;
    /** Dotted key paths of the count settings (rounded). */
    integers: readonly string[];
}

/** Each style's defaults, ranges and count settings. */
export const STYLE_SETTINGS: { readonly [K in StyleName]: StyleSettingsInfo } = Object.fromEntries(
    STYLE_NAMES.map((name) => {
        const s: Style<unknown> = REGISTRY[name];
        return [name, { defaults: s.defaults, ranges: s.ranges, integers: s.integers }];
    }),
) as { readonly [K in StyleName]: StyleSettingsInfo };

function bind(
    name: StyleName,
    style: Style<unknown>,
    rawSettings: unknown,
    path: string,
): BoundStyle {
    const settings = style.validate(rawSettings, path);
    return {
        name,
        settings,
        animation: style.animation,
        lineWidth: style.lineWidth(settings),
        draw: (art, ctx) => style.draw(art, settings, ctx),
        work: (art, size) => style.work(art, settings, size),
    };
}

/** The style called `name`, its settings validated (errors under `path`). */
export function bindStyle(name: string, rawSettings: unknown, path = "settings"): BoundStyle {
    const style = STYLE_NAMES.find((n) => n === name);
    if (style === undefined)
        throw new ConfigError(
            "style",
            `unknown style "${name}" (known: ${STYLE_NAMES.join(", ")})`,
        );
    return bind(style, REGISTRY[style], rawSettings, path);
}
