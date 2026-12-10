// The Pen style: public settings, their ranges, and how they become the renderer's pen at each size.

import type { Art } from "../../geom/types.js";
import type { Style } from "../types.js";
import { type RangeTree, settingsValidator } from "../validate.js";
import { type Pen, penBody, penWork } from "./render.js";

export interface PenSettings {
    wobble: number;
    outlineWidth: number;
    lineWidth: number;
    /** The second outline pass's width; 0 turns it off. */
    secondPass: number;
    hatch: { angle: number; spacing: number; width: number; opacity: number; coverage: number };
}

/** BearingKind's icon pen. */
export const PEN_DEFAULTS: PenSettings = {
    wobble: 0.2,
    outlineWidth: 1.6,
    lineWidth: 1.75,
    secondPass: 0.7,
    hatch: { angle: 60, spacing: 1.5, width: 0.5, opacity: 0.7, coverage: 0.55 },
};

export const PEN_RANGES: RangeTree<PenSettings> = {
    wobble: [0, 1],
    outlineWidth: [0.2, 4],
    lineWidth: [0.2, 4],
    secondPass: [0, 4],
    hatch: {
        angle: [0, 180],
        spacing: [0.5, 8],
        width: [0.1, 2],
        opacity: [0, 1],
        coverage: [0, 1],
    },
};

/** Sizes at or below this get the light pen in full; at or above FULL_SIZE, the settings as given. */
const LIGHT_SIZE = 16;
/** Sizes at or below this drop the second outline pass. */
const SECOND_PASS_SIZE = 14;
const FULL_SIZE = 20;

/**
 * The light pen relative to the icon pen, applied at LIGHT_SIZE and below: BearingKind's light-b pen, with its
 * hatching sparser (2.8, not 2.4) and fainter (0.5, not 0.6) so detail inside a body survives at 16 px (tuned on the
 * sample sheet, 2026-12-06).
 */
const LIGHT = {
    amp: 0.8,
    outline: 1.15 / 1.6,
    lineW: 1.3 / 1.75,
    lineScale: 1.3 / 1.75,
    sp: 2.8 / 1.5,
    w: 0.42 / 0.5,
    o: 0.5 / 0.7,
    frac: 0.5 / 0.55,
};

/** The renderer's pen for a drawing at `size` pixels. */
export function penForSize(s: PenSettings, size: number | undefined): Pen {
    const h = s.hatch;
    if (size === undefined || size >= FULL_SIZE)
        return {
            amp: s.wobble,
            outline: s.outlineWidth,
            lineW: s.lineWidth,
            lineScale: 1,
            second: s.secondPass,
            hatch: { angle: h.angle, sp: h.spacing, w: h.width, o: h.opacity, frac: h.coverage },
        };
    // 0 at LIGHT_SIZE and below, 1 at FULL_SIZE
    const t = Math.max(0, (size - LIGHT_SIZE) / (FULL_SIZE - LIGHT_SIZE));
    const k = (light: number): number => light + (1 - light) * t;
    return {
        amp: s.wobble * k(LIGHT.amp),
        outline: s.outlineWidth * k(LIGHT.outline),
        lineW: s.lineWidth * k(LIGHT.lineW),
        lineScale: k(LIGHT.lineScale),
        second: size > SECOND_PASS_SIZE ? s.secondPass : 0,
        hatch: {
            angle: h.angle,
            sp: h.spacing * k(LIGHT.sp),
            w: h.width * k(LIGHT.w),
            o: h.opacity * k(LIGHT.o),
            frac: h.coverage * k(LIGHT.frac),
        },
    };
}

export const penStyle: Style<PenSettings> = {
    name: "pen",
    animation: "boil",
    defaults: PEN_DEFAULTS,
    ranges: PEN_RANGES,
    integers: [],
    validate: settingsValidator(PEN_DEFAULTS, PEN_RANGES, []),
    lineWidth: (s) => s.lineWidth,
    draw: (art: Art, s, ctx) =>
        penBody(art, { seed: ctx.seed, idPrefix: ctx.idPrefix, pen: penForSize(s, ctx.size) }),
    work: (art, s, size) => penWork(art, penForSize(s, size)),
};
