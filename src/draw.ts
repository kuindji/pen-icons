// One icon from SVG text to styled markup: import once, check the work, draw once per size.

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
}

export interface Drawing {
    size: number | undefined;
    idPrefix: string;
    body: string;
}

export interface DrawnIcon {
    pack: string;
    name: string;
    drawings: Drawing[];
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
    return {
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
            return { size, idPrefix, body };
        }),
    };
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

/** A standalone 24 × 24 SVG document around a drawing's body. */
export function svgDocument(body: string): string {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${body}</svg>`;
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
