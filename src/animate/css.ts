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

/** Twinkle's and flow's phase groups: Constellation and Wind deal their parts into this many. */
export const TWINKLE_GROUPS = 4;
export const FLOW_GROUPS = 3;
/** Flow's dash length in units; its gap is `FLOW_GAP × strength`. */
const FLOW_DASH = 4;
const FLOW_GAP = 1.6;

const num = (v: number): string => (Math.round(v * 10000) / 10000).toString();
const ms = (v: number): string => `${num(v)}ms`;

type Frames = readonly (readonly [percent: string, decls: string])[];

const keyframes = (name: string, frames: Frames): string =>
    `@keyframes ${name}{${frames.map(([p, d]) => `${p}{${d}}`).join("")}}`;

/** Every part tag any animation uses: each has its custom property `--pi-<tag>`. */
export const ANIMATION_TAGS: readonly string[] = [
    "f0",
    "f1",
    "f2",
    "glow",
    "stars",
    ...Array.from({ length: TWINKLE_GROUPS }, (_, k) => `tw${k}`),
    "streaks",
    ...Array.from({ length: FLOW_GROUPS }, (_, k) => `flow${k}`),
];

/**
 * Every icon root sets every part's `--pi-<tag>` to `none`, and every part plays `var(--pi-<tag>)`: custom
 * properties inherit, so a part follows its nearest icon root only (an icon nested in another plays, or stays
 * still, by its own markers and settings). The same text in every animation's CSS.
 */
const SHARED =
    `svg[data-pi-a]{${ANIMATION_TAGS.map((t) => `--pi-${t}:none`).join(";")}}` +
    ANIMATION_TAGS.map(
        (t) => `svg[data-pi-a] [data-pi-anim="${t}"]{animation:var(--pi-${t})}`,
    ).join("");

/**
 * The CSS for one animation kind at these settings: `""` at strength 0 (no motion). All of it sits in
 * `@media (prefers-reduced-motion: no-preference)`: the shared reset and part rules, this kind's keyframes, and
 * one rule on `svg[data-pi-a="<key>"][data-pi-animate]` that sets the parts' `--pi-<tag>` animations. Everything a
 * playing part shows (opacity, dashes) comes from its keyframes, so an idle part keeps its own attributes.
 */
export function animationCss(kind: AnimationKind, settings: AnimateSettings): string {
    const a = normalizeAnimate(settings);
    if (a.strength === 0) return "";
    const key = animationKey(kind, a);
    const name = (s: string): string => `pi-${key}-${s}`;
    const dur = BASE_CYCLE_MS[kind] / a.speed;
    const s = a.strength;
    const blocks: string[] = [];
    const vars: string[] = [];
    const play = (tag: string, animation: string): void => {
        vars.push(`--pi-${tag}:${animation}`);
    };
    const hide = (): string => {
        blocks.push(
            keyframes(name("hide"), [
                ["0%", "opacity:0"],
                ["100%", "opacity:0"],
            ]),
        );
        return `${name("hide")} ${ms(dur)} linear infinite`;
    };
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
                blocks.push(keyframes(name(tag), frames));
                play(tag, `${name(tag)} ${ms(dur)} step-end infinite`);
            }
            break;
        }
        case "flicker":
            blocks.push(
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
            play("glow", `${name("glow")} ${ms(dur)} linear infinite`);
            break;
        case "twinkle":
            blocks.push(
                keyframes(name("tw"), [
                    ["0%", "opacity:1"],
                    ["50%", `opacity:${num(1 - 0.8 * s)}`],
                    ["100%", "opacity:1"],
                ]),
            );
            play("stars", hide());
            for (let k = 0; k < TWINKLE_GROUPS; k++)
                play(
                    `tw${k}`,
                    `${name("tw")} ${ms(dur)} ease-in-out ${ms((-k * dur) / TWINKLE_GROUPS)} infinite`,
                );
            break;
        case "flow": {
            const gap = FLOW_GAP * s;
            const dashes = `opacity:1;stroke-dasharray:${num(FLOW_DASH)} ${num(gap)}`;
            blocks.push(
                keyframes(name("flow"), [
                    ["0%", `${dashes};stroke-dashoffset:${num(FLOW_DASH + gap)}`],
                    ["100%", `${dashes};stroke-dashoffset:0`],
                ]),
            );
            play("streaks", hide());
            for (let k = 0; k < FLOW_GROUPS; k++)
                play(
                    `flow${k}`,
                    `${name("flow")} ${ms(dur)} linear ${ms((-k * dur) / FLOW_GROUPS)} infinite`,
                );
            break;
        }
    }
    const root = `svg[data-pi-a="${key}"][data-pi-animate]{${vars.join(";")}}`;
    return `@media (prefers-reduced-motion: no-preference){${SHARED}${blocks.join("")}${root}}`;
}
