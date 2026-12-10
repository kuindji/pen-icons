// The Cut paper style: public settings, their ranges, and the paper at each size.

import type { Style } from "../types.js";
import { lerp, smallness } from "../shared/size.js";
import { type RangeTree, settingsValidator } from "../validate.js";
import { cutPaperBody, cutPaperWork, type Paper } from "./render.js";

export interface CutPaperSettings {
    /** A torn strip's width for a source stroke of 2 (the importer's line width). */
    width: number;
    /** The torn edge's jag, in units: each edge point moves up to half this either way on each axis. */
    tear: number;
    /** The largest turn of a piece, in degrees: each piece is turned by a seeded angle within ±tilt/2. */
    tilt: number;
    /** The largest shift of a piece, in units: each piece moves by a seeded amount within ±shift/2 on each axis. */
    shift: number;
    shadow: {
        /** The shadow's offset. */
        x: number;
        y: number;
        opacity: number;
    };
}

export const CUT_PAPER_DEFAULTS: CutPaperSettings = {
    width: 2.0,
    tear: 0.4,
    tilt: 6,
    shift: 0.6,
    shadow: { x: 0.7, y: 0.9, opacity: 0.25 },
};

export const CUT_PAPER_RANGES: RangeTree<CutPaperSettings> = {
    width: [0.5, 4],
    tear: [0, 1.5],
    tilt: [0, 20],
    shift: [0, 2],
    shadow: { x: [-3, 3], y: [-3, 3], opacity: [0, 1] },
};

const INTEGERS: string[] = [];

/** The small form, in full at 16 px and below: less tilt, finer tears, less shift, a closer shadow. */
const SMALL = { tilt: 0.5, tear: 0.6, shift: 0.6, shadow: 0.7 };

/** The renderer's paper for a drawing at `size` pixels. */
export function cutPaperForSize(s: CutPaperSettings, size: number | undefined): Paper {
    const t = smallness(size);
    return {
        width: s.width,
        tear: lerp(s.tear, s.tear * SMALL.tear, t),
        tilt: lerp(s.tilt, s.tilt * SMALL.tilt, t),
        shift: lerp(s.shift, s.shift * SMALL.shift, t),
        shadow: {
            x: lerp(s.shadow.x, s.shadow.x * SMALL.shadow, t),
            y: lerp(s.shadow.y, s.shadow.y * SMALL.shadow, t),
            opacity: s.shadow.opacity,
        },
    };
}

export const cutPaperStyle: Style<CutPaperSettings> = {
    name: "cut-paper",
    animation: "boil",
    defaults: CUT_PAPER_DEFAULTS,
    ranges: CUT_PAPER_RANGES,
    integers: INTEGERS,
    validate: settingsValidator(CUT_PAPER_DEFAULTS, CUT_PAPER_RANGES, INTEGERS),
    lineWidth: (s) => s.width,
    draw: (art, s, ctx) =>
        cutPaperBody(art, {
            seed: ctx.seed,
            idPrefix: ctx.idPrefix,
            p: cutPaperForSize(s, ctx.size),
        }),
    work: (art, s, size) => cutPaperWork(art, cutPaperForSize(s, size)),
};
