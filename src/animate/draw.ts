// Boil frames around a rest drawing (core).

import { boilWarp, warpMarkup } from "./warp.js";

/** Boil's largest displacement, in pixels at the drawing's authored size, at strength 1. */
export const BOIL_MAX_PX = 1;

/** Boil amplitude in icon units for a drawing made for `size` px (24 when unsized). */
export function boilAmplitude(strength: number, size: number | undefined): number {
    return (strength * BOIL_MAX_PX * 24) / (size ?? 24);
}

/** How an animated part that starts hidden is marked (its tag is added beside it). */
export const HIDDEN = 'opacity="0" style="opacity:0"';

/**
 * The rest drawing as frame 0 and two warped copies, each in its own `data-pi-anim` group; frames 1 and 2 start at
 * opacity 0, so without CSS (or under reduced motion) only the rest drawing shows. Frame ids get `-f1`/`-f2`.
 * `HIDDEN` hides them: the attribute for renderers without CSS, the inline style so a page's own CSS can't show them
 * (a playing animation still overrides an inline style).
 */
export function boilBody(rest: string, seed: string, idPrefix: string, amplitude: number): string {
    let out = `<g data-pi-anim="f0">${rest}</g>`;
    for (const k of [1, 2])
        out += `<g data-pi-anim="f${k}" ${HIDDEN}>${warpMarkup(rest, boilWarp(seed, k, amplitude), { prefix: idPrefix, suffix: `f${k}` })}</g>`;
    return out;
}
