// One icon from SVG text to styled markup: import once, check the work, draw once per size.

import { animationCss, animationKey } from "./animate/css.js";
import { boilAmplitude, boilBody } from "./animate/draw.js";
import { type AnimateSettings, type AnimationKind, normalizeAnimate } from "./animate/settings.js";
import { ConfigError } from "./config/errors.js";
import { SvgError } from "./svg/errors.js";
import {
    type HatchOverride,
    type ImportOptions,
    type ImportThresholds,
    importSvg,
} from "./svg/import.js";
import type { BoundStyle } from "./styles/types.js";

export interface DrawRequest {
    svg: string;
    /** The pack id (a plain string in the core). */
    pack: string;
    name: string;
    style: BoundStyle;
    /** The config's seed; each icon draws with `<seed>/<pack>/<name>`. */
    seed: string;
    sizes?: readonly number[];
    idPrefix: string;
    hatch?: HatchOverride;
    thresholds?: ImportThresholds;
    /** Called once per drawing, in `drawings` order, with the work the style estimates, before the budget check. */
    onWork?: (size: number | undefined, work: number) => void;
    /** The config's `animate`: with it, each drawing of a style that animates also gets its animated body. */
    animate?: AnimateSettings;
}

export interface Drawing {
    size: number | undefined;
    idPrefix: string;
    /** The drawing at rest, exactly as without `animate`. */
    body: string;
    /** The animated inner markup (frames or tagged parts); absent without `animate`, for a style that doesn't
     * animate, or when it went over the markup budget. */
    animated?: string;
    /** Why this drawing's animated body was dropped (over the markup budget). */
    animationDropped?: string;
}

export interface DrawnIcon {
    pack: string;
    name: string;
    drawings: Drawing[];
    /** Present exactly when the request had `animate` and the style animates: the kind, its key and its CSS. */
    animation?: { kind: AnimationKind; key: string; css: string };
}

/** Points one drawing may take, as the style estimates them. */
export const WORK_BUDGET = 200_000;

/** Characters one drawing's body may take: droplets, speckles and fibres cannot make files huge. */
export const MARKUP_BUDGET = 262_144;

const MIN_SIZE = 8;
const MAX_SIZE = 256;

/** Sizes as configured: undefined for none, else integers in [8, 256], de-duplicated and ascending. */
export function validateSizes(raw: unknown): number[] | undefined {
    if (raw === undefined) return undefined;
    if (!Array.isArray(raw) || raw.length === 0)
        throw new ConfigError("sizes", "must be a non-empty list of pixel sizes");
    const sizes: number[] = [];
    // by index, so a hole in a sparse array is caught
    for (let i = 0; i < raw.length; i++) {
        const v: unknown = Object.hasOwn(raw, i) ? raw[i] : undefined;
        if (typeof v !== "number" || !Number.isInteger(v) || v < MIN_SIZE || v > MAX_SIZE)
            throw new ConfigError(
                `sizes.${i}`,
                `must be an integer from ${MIN_SIZE} to ${MAX_SIZE}`,
            );
        sizes.push(v);
    }
    return [...new Set(sizes)].sort((a, b) => a - b);
}

/** The importer's options for a request: the style's line width, the hatch override, the thresholds. */
export function importOptionsFor(req: DrawRequest): ImportOptions {
    const opts: ImportOptions = { lineWidth: req.style.lineWidth };
    if (req.hatch !== undefined) opts.hatch = req.hatch;
    if (req.thresholds !== undefined) opts.thresholds = req.thresholds;
    return opts;
}

export function drawIcon(req: DrawRequest): DrawnIcon {
    return drawIconWith(req, { markupBudget: MARKUP_BUDGET });
}

/** drawIcon with the markup budget for animated bodies as a parameter (tests force the fallback with it). */
export function drawIconWith(req: DrawRequest, limits: { markupBudget: number }): DrawnIcon {
    const animate = req.animate === undefined ? undefined : normalizeAnimate(req.animate);
    const kind = animate === undefined ? null : req.style.animation;
    const sizes = validateSizes(req.sizes);
    const { art } = importSvg(req.svg, importOptionsFor(req));
    const list: (number | undefined)[] = sizes ?? [undefined];
    for (const size of list) {
        const work = req.style.work(art, size);
        req.onWork?.(size, work);
        if (work > WORK_BUDGET)
            throw new SvgError(
                "too-complex",
                `drawing it takes about ${work} points${size === undefined ? "" : ` at ${size} px`}, over the budget of ${WORK_BUDGET}`,
            );
    }
    const seed = `${req.seed}/${req.pack}/${req.name}`;
    const icon: DrawnIcon = {
        pack: req.pack,
        name: req.name,
        drawings: list.map((size) => {
            const idPrefix = size === undefined ? req.idPrefix : `${req.idPrefix}-${size}`;
            const body = req.style.draw(art, { seed, size, idPrefix });
            if (body.length > MARKUP_BUDGET)
                throw new SvgError(
                    "too-complex",
                    `its drawing takes ${body.length} characters${size === undefined ? "" : ` at ${size} px`}, over the budget of ${MARKUP_BUDGET}`,
                );
            const d: Drawing = { size, idPrefix, body };
            if (kind !== null && animate !== undefined) {
                const animated =
                    kind === "boil"
                        ? boilBody(body, seed, idPrefix, boilAmplitude(animate.strength, size))
                        : req.style.draw(art, { seed, size, idPrefix, animated: true });
                if (animated.length > limits.markupBudget)
                    d.animationDropped = `animation dropped (${animated.length} characters, over the budget of ${limits.markupBudget})`;
                else d.animated = animated;
            }
            return d;
        }),
    };
    if (kind !== null && animate !== undefined)
        icon.animation = {
            kind,
            key: animationKey(kind, animate),
            css: animationCss(kind, animate),
        };
    return icon;
}

/**
 * The drawing to show at `size` px: the one made for the smallest size at or above it, else the largest; the
 * only drawing when the icon was drawn without sizes.
 */
export function pickDrawing(icon: DrawnIcon, size: number): Drawing {
    let best: Drawing | undefined;
    let largest: Drawing | undefined;
    for (const d of icon.drawings) {
        if (largest === undefined || (d.size ?? 0) > (largest.size ?? 0)) largest = d;
        if (
            d.size !== undefined &&
            d.size >= size &&
            (best?.size === undefined || d.size < best.size)
        )
            best = d;
    }
    const picked = best ?? largest;
    if (picked === undefined) throw new RangeError(`${icon.pack}/${icon.name} has no drawing`);
    return picked;
}

/**
 * A standalone 24 × 24 SVG document around a drawing's body. With `animation`, the root carries its key
 * (`data-pi-a`) and the CSS comes first; setting `data-pi-animate` on the inlined `<svg>` plays it.
 */
export function svgDocument(body: string, animation?: { key: string; css: string }): string {
    if (animation === undefined)
        return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${body}</svg>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" data-pi-a="${animation.key}"><style>${animation.css}</style>${body}</svg>`;
}

/** A drawing's SVG document: animated when it has an animated body, else exactly as without animation. */
export function drawingDocument(icon: DrawnIcon, d: Drawing): string {
    return d.animated !== undefined && icon.animation !== undefined
        ? svgDocument(d.animated, icon.animation)
        : svgDocument(d.body);
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every `id="<from>-…"` and `url(#<from>-…)` in `body` moved to prefix `to`; nothing else changes. */
export function reprefixIds(body: string, from: string, to: string): string {
    const f = escapeRegExp(from);
    // replacement callbacks, so `$` in `to` is inserted literally
    return body
        .replace(new RegExp(`(\\sid=")${f}-`, "g"), (_m, lead: string) => `${lead}${to}-`)
        .replace(new RegExp(`url\\(#${f}-`, "g"), () => `url(#${to}-`);
}
