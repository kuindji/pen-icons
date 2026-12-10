// The contract every drawing style meets, and a style bound to validated settings.

import type { AnimationKind } from "../animate/settings.js";
import type { Art } from "../geom/types.js";
import type { StyleName } from "./index.js";
import type { RangeTree } from "./validate.js";

export interface DrawContext {
    /** The icon's seed string, used as given. */
    seed: string;
    /** The pixel size this drawing is for; undefined for the one drawing of an icon without sizes. */
    size: number | undefined;
    /** Prefix for every id in the drawing. */
    idPrefix: string;
    /** Set only when drawing the animated body of a flicker, twinkle or flow style: tag the parts that move. */
    animated?: true;
}

export interface Style<S> {
    name: string;
    defaults: S;
    /** Each setting's inclusive `[min, max]`. */
    ranges: RangeTree<S>;
    /** Dotted key paths of the settings that are counts: rounded before their range check. */
    integers: readonly string[];
    /** `raw` merged over the defaults; a `ConfigError` naming the key path (under `path`) when it is wrong. */
    validate(raw: unknown, path: string): S;
    /** The style's hover animation; null for none. */
    animation: AnimationKind | null;
    /** The width the importer gives a source stroke of 2. */
    lineWidth(settings: S): number;
    /** The icon's inner SVG markup. */
    draw(art: Art, settings: S, ctx: DrawContext): string;
    /** Estimated points `draw` produces at `size`, checked against a budget before drawing. */
    work(art: Art, settings: S, size: number | undefined): number;
}

/** A style with its settings validated and applied. */
export interface BoundStyle {
    name: StyleName;
    settings: unknown;
    animation: AnimationKind | null;
    lineWidth: number;
    draw(art: Art, ctx: DrawContext): string;
    work(art: Art, size: number | undefined): number;
}
