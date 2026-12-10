// The animation's CSS: keyframes and rules scoped by an animation key, all inside a reduced-motion query (core).
// Markers: the root `<svg>` carries `data-pi-a="<key>"` always and `data-pi-animate` while playing; the parts that
// move carry `data-pi-anim="<tag>"`. The text has no `<`, `>` or `&` (it is printed as a JSX child and in SVG files).

import { type AnimateSettings, type AnimationKind, normalizeAnimate } from "./settings.js";

/** `<kind>-<strength × 1000>-<speed × 1000>`: equal keys mean equal CSS. */
export function animationKey(kind: AnimationKind, a: AnimateSettings): string {
    const n = normalizeAnimate(a);
    return `${kind}-${Math.round(n.strength * 1000)}-${Math.round(n.speed * 1000)}`;
}

/** Base cycles in ms at speed 1. */
export const BASE_CYCLE_MS: Readonly<Record<AnimationKind, number>> = {
    boil: 937.5,
    flicker: 2400,
    twinkle: 1800,
    flow: 1200,
};

const TWINKLE_GROUPS = 4;
const FLOW_GROUPS = 3;
/** Flow's dash length in units; its gap is `FLOW_GAP × strength`. */
const FLOW_DASH = 4;
const FLOW_GAP = 1.6;

const num = (v: number): string => (Math.round(v * 10000) / 10000).toString();
const ms = (v: number): string => `${num(v)}ms`;

type Frames = readonly (readonly [percent: string, decls: string])[];

const keyframes = (name: string, frames: Frames): string =>
    `@keyframes ${name}{${frames.map(([p, d]) => `${p}{${d}}`).join("")}}`;

/**
 * The CSS for one animation kind at these settings: `""` at strength 0 (no motion). Every selector starts
 * `svg[data-pi-a="<key>"][data-pi-animate] `, every rule and keyframes block sits in
 * `@media (prefers-reduced-motion: no-preference)`.
 */
export function animationCss(kind: AnimationKind, settings: AnimateSettings): string {
    const a = normalizeAnimate(settings);
    if (a.strength === 0) return "";
    const key = animationKey(kind, a);
    const root = `svg[data-pi-a="${key}"][data-pi-animate]`;
    // never a part of another icon nested inside this one that isn't playing
    const part = (tag: string): string =>
        `${root} [data-pi-anim="${tag}"]:not(svg[data-pi-a]:not([data-pi-animate]) *)`;
    const name = (s: string): string => `pi-${key}-${s}`;
    const dur = BASE_CYCLE_MS[kind] / a.speed;
    const s = a.strength;
    const rules: string[] = [];
    switch (kind) {
        case "boil": {
            // one track per frame on one timeline, same breakpoints: exactly one frame at opacity 1 at any instant
            const tracks: Record<string, Frames> = {
                f0: [
                    ["0%", "opacity:1"],
                    ["33.3333%", "opacity:0"],
                    ["100%", "opacity:0"],
                ],
                f1: [
                    ["0%", "opacity:0"],
                    ["33.3333%", "opacity:1"],
                    ["66.6667%", "opacity:0"],
                    ["100%", "opacity:0"],
                ],
                f2: [
                    ["0%", "opacity:0"],
                    ["66.6667%", "opacity:1"],
                    ["100%", "opacity:1"],
                ],
            };
            for (const [tag, frames] of Object.entries(tracks)) {
                rules.push(keyframes(name(tag), frames));
                rules.push(`${part(tag)}{animation:${name(tag)} ${ms(dur)} step-end infinite}`);
            }
            break;
        }
        case "flicker":
            rules.push(
                keyframes(name("glow"), [
                    ["0%", "opacity:1"],
                    ["8%", "opacity:1"],
                    ["9%", `opacity:${num(1 - 0.6 * s)}`],
                    ["11%", "opacity:1"],
                    ["46%", "opacity:1"],
                    ["47%", `opacity:${num(1 - s)}`],
                    ["48.5%", `opacity:${num(1 - 0.35 * s)}`],
                    ["50%", "opacity:1"],
                    ["100%", "opacity:1"],
                ]),
            );
            rules.push(`${part("glow")}{animation:${name("glow")} ${ms(dur)} linear infinite}`);
            break;
        case "twinkle":
            rules.push(
                keyframes(name("tw"), [
                    ["0%", "opacity:1"],
                    ["50%", `opacity:${num(1 - 0.8 * s)}`],
                    ["100%", "opacity:1"],
                ]),
            );
            rules.push(`${part("stars")}{opacity:0}`);
            for (let k = 0; k < TWINKLE_GROUPS; k++)
                rules.push(
                    `${part(`tw${k}`)}{opacity:1;animation:${name("tw")} ${ms(dur)} ease-in-out ${ms((-k * dur) / TWINKLE_GROUPS)} infinite}`,
                );
            break;
        case "flow": {
            const gap = FLOW_GAP * s;
            rules.push(
                keyframes(name("flow"), [
                    ["0%", `stroke-dashoffset:${num(FLOW_DASH + gap)}`],
                    ["100%", "stroke-dashoffset:0"],
                ]),
            );
            rules.push(`${part("streaks")}{opacity:0}`);
            for (let k = 0; k < FLOW_GROUPS; k++)
                rules.push(
                    `${part(`flow${k}`)}{opacity:1;stroke-dasharray:${num(FLOW_DASH)} ${num(gap)};animation:${name("flow")} ${ms(dur)} linear ${ms((-k * dur) / FLOW_GROUPS)} infinite}`,
                );
            break;
        }
    }
    return `@media (prefers-reduced-motion: no-preference){${rules.join("")}}`;
}
