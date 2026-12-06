// The registered styles, and binding one to its settings by name.

import { ConfigError } from "../config/errors.js";
import { penStyle } from "./pen/style.js";
import type { BoundStyle, Style, StyleName } from "./types.js";

export type { BoundStyle, DrawContext, Style, StyleName } from "./types.js";

export const STYLE_NAMES: readonly StyleName[] = ["pen"];

const STYLES: { readonly [K in StyleName]: (raw: unknown, path: string) => BoundStyle } = {
    pen: (raw, path) => bind("pen", penStyle, raw, path),
};

function bind<S>(name: StyleName, style: Style<S>, rawSettings: unknown, path: string): BoundStyle {
    const settings = style.validate(rawSettings, path);
    return {
        name,
        settings,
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
    return STYLES[style](rawSettings, path);
}
