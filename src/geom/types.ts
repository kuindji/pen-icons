// Geometry for 24-unit icons: polylines and polygons the renderer inks. The shape of BearingKind's `geom.ts`.

export type P = [number, number];
/** One polygon, or several rings filled even-odd (a gear with its hole). */
export type Shape = P[] | P[][];
export interface Line {
    pts: P[];
    w?: number;
    closed?: boolean;
}
/** A solid dot: centre x, centre y, radius. */
export type Dot = [number, number, number];
export interface Art {
    /** Outlined twice and hatched on the shaded side. */
    bodies?: Shape[];
    /** Solid ink. */
    fills?: Shape[];
    /** Ink strokes. */
    lines?: Line[];
    dots?: Dot[];
    /** Regions erased from this art before `over` is drawn on top (a badge on a person). */
    clear?: P[][];
    over?: Art;
    /**
     * Indices into `bodies` (ascending) of the bodies that came from a filled region; absent when none. Solid in every
     * style but Pen (which hatches them as before) and Neon.
     */
    filled?: number[];
    /** Line-width factor for this level (a scaled-down badge keeps its strokes proportionate). */
    wk?: number;
    /**
     * The fraction of each body's width hatched, from its right-hand edge, in place of the pen's (1: the whole body).
     * A pen without hatching still draws none.
     */
    hatch?: number;
}

// a point is two numbers, so a first element that is an empty list is an (empty) ring
const isRings = (s: Shape): s is P[][] =>
    Array.isArray(s[0]) &&
    ((s[0] as unknown[]).length === 0 || Array.isArray((s[0] as unknown[])[0]));
/** A shape's rings: itself when it is one polygon. */
export const rings = (s: Shape): P[][] => (isRings(s) ? s : [s as P[]]);
