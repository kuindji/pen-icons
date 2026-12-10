import { describe, expect, test } from "bun:test";
import {
    ANIMATE_DEFAULTS,
    type AnimationKind,
    animationCss,
    animationKey,
} from "../../src/index.js";
import { ANIMATION_TAGS } from "../../src/animate/css.js";

const KINDS: readonly AnimationKind[] = ["boil", "flicker", "twinkle", "flow"];

/** The rules (selector and block) inside the one media block, keyframes blocks excluded. */
function rules(css: string): { selector: string; block: string }[] {
    const inner = css.slice(css.indexOf("{") + 1, -1);
    const out: { selector: string; block: string }[] = [];
    let i = 0;
    while (i < inner.length) {
        const open = inner.indexOf("{", i);
        const head = inner.slice(i, open);
        if (head.startsWith("@keyframes")) {
            let depth = 1,
                j = open + 1;
            while (depth > 0) {
                if (inner[j] === "{") depth++;
                if (inner[j] === "}") depth--;
                j++;
            }
            i = j;
            continue;
        }
        const close = inner.indexOf("}", open);
        out.push({ selector: head, block: inner.slice(open + 1, close) });
        i = close + 1;
    }
    return out;
}

/** A keyframes block's stops: percent → opacity. */
function stops(css: string, name: string): [number, number][] {
    const start = css.indexOf(`@keyframes ${name}{`);
    expect(start).toBeGreaterThanOrEqual(0);
    const body = css.slice(start + `@keyframes ${name}{`.length, css.indexOf("}}", start) + 1);
    return [...body.matchAll(/([\d.]+)%\{opacity:([\d.]+)\}/g)].map((m) => [
        Number(m[1]),
        Number(m[2]),
    ]);
}

describe("animationKey", () => {
    test("kind and thousandths of strength and speed", () => {
        expect(animationKey("boil", { strength: 0.25, speed: 1 })).toBe("boil-250-1000");
        expect(animationKey("flow", { strength: 0.0004, speed: 1 })).toBe(
            animationKey("flow", { strength: 0, speed: 1 }),
        );
    });
});

/** What a playing root sets: tag → its `animation` value. */
function played(css: string, key: string): Map<string, string> {
    const root = rules(css).filter(
        (r) => r.selector === `svg[data-pi-a="${key}"][data-pi-animate]`,
    );
    expect(root.length).toBe(1);
    return new Map(
        (root[0]?.block ?? "").split(";").map((d) => {
            const m = /^--pi-([a-z0-9]+):(.+)$/.exec(d);
            if (m === null) throw new Error(`not a part's animation: ${d}`);
            return [m[1] ?? "", m[2] ?? ""];
        }),
    );
}

describe("animationCss", () => {
    for (const kind of KINDS)
        test(`${kind}: one reduced-motion block; parts follow their nearest icon root; no < > &`, () => {
            const css = animationCss(kind, ANIMATE_DEFAULTS);
            const key = animationKey(kind, ANIMATE_DEFAULTS);
            expect(css).not.toMatch(/[<>&]/);
            expect(css.startsWith("@media (prefers-reduced-motion: no-preference){")).toBe(true);
            expect(css.endsWith("}")).toBe(true);
            expect(css.match(/@media/g)?.length).toBe(1);
            const rs = rules(css);
            // every icon root resets every part's animation (so an outer icon's never reaches a nested one) ...
            expect(rs[0]).toEqual({
                selector: "svg[data-pi-a]",
                block: ANIMATION_TAGS.map((t) => `--pi-${t}:none`).join(";"),
            });
            // ... every part plays only what its nearest root sets ...
            for (const t of ANIMATION_TAGS)
                expect(rs).toContainEqual({
                    selector: `svg[data-pi-a] [data-pi-anim="${t}"]`,
                    block: `animation:var(--pi-${t})`,
                });
            // ... and the playing root sets nothing else
            const others = rs.filter(
                (r) =>
                    r.selector !== "svg[data-pi-a]" &&
                    !r.selector.startsWith("svg[data-pi-a] [data-pi-anim="),
            );
            expect(others.map((r) => r.selector)).toEqual([
                `svg[data-pi-a="${key}"][data-pi-animate]`,
            ]);
            for (const tag of played(css, key).keys()) expect(ANIMATION_TAGS).toContain(tag);
            // every animation it names exists here, with this key
            for (const v of played(css, key).values()) {
                const n = v.split(" ")[0] ?? "";
                expect(n.startsWith(`pi-${key}-`)).toBe(true);
                expect(css).toContain(`@keyframes ${n}{`);
            }
            // nothing a playing part shows sits outside its keyframes
            for (const r of rs) expect(r.block).not.toMatch(/opacity|stroke-dash/);
        });

    test("the shared rules are the same text in every animation's CSS", () => {
        const shared = (css: string): string => css.slice(0, css.indexOf("@keyframes"));
        const all = KINDS.map((k) => shared(animationCss(k, ANIMATE_DEFAULTS)));
        expect(new Set(all).size).toBe(1);
        expect(shared(animationCss("boil", { strength: 0.9, speed: 3 }))).toBe(all[0] ?? "");
    });

    test("two settings never match each other's root", () => {
        const a = animationCss("boil", ANIMATE_DEFAULTS);
        const b = animationCss("boil", { strength: 0.6, speed: 1 });
        const ka = animationKey("boil", ANIMATE_DEFAULTS),
            kb = animationKey("boil", { strength: 0.6, speed: 1 });
        expect(ka).not.toBe(kb);
        expect(a.includes(kb)).toBe(false);
        expect(b.includes(ka)).toBe(false);
    });

    test("normalized: same bucket, same CSS; strength 0 is no CSS", () => {
        expect(animationCss("flicker", { strength: 0.2501, speed: 1 })).toBe(
            animationCss("flicker", { strength: 0.2504, speed: 1 }),
        );
        for (const kind of KINDS) {
            expect(animationCss(kind, { strength: 0, speed: 1 })).toBe("");
            expect(animationCss(kind, { strength: 0.0004, speed: 1 })).toBe("");
        }
    });

    test("boil: three tracks, no delays, exactly one frame opaque at every instant", () => {
        const css = animationCss("boil", ANIMATE_DEFAULTS);
        const key = animationKey("boil", ANIMATE_DEFAULTS);
        expect(animationCss("boil", { strength: 0.25, speed: 2 })).toContain("468.75ms");
        const tracks = ["f0", "f1", "f2"].map((f) => stops(css, `pi-${key}-${f}`));
        // step-end: a stop's value holds until the next stop
        const at = (track: [number, number][], t: number): number => {
            let v = track[0]?.[1] ?? Number.NaN;
            for (const [p, o] of track) if (p <= t) v = o;
            return v;
        };
        const breakpoints = tracks.flatMap((t) => t.map(([p]) => p));
        const instants = [
            ...breakpoints,
            ...breakpoints.map((p) => p + 1e-4),
            ...breakpoints.map((p) => p - 1e-4),
        ]
            .filter((t) => t >= 0 && t < 100)
            .concat(Array.from({ length: 100 }, (_, i) => i + 0.5));
        for (const tr of tracks) {
            expect(tr[0]?.[0]).toBe(0);
            expect(tr[tr.length - 1]?.[0]).toBe(100);
        }
        for (const t of instants) expect(tracks.map((tr) => at(tr, t)).sort()).toEqual([0, 0, 1]);
        // the loop boundary: the last instant shows f2, the first f0
        expect(tracks.map((tr) => at(tr, 99.9999))).toEqual([0, 0, 1]);
        expect(tracks.map((tr) => at(tr, 0))).toEqual([1, 0, 0]);
        expect(Object.fromEntries(played(css, key))).toEqual({
            f0: `pi-${key}-f0 937.5ms step-end infinite`,
            f1: `pi-${key}-f1 937.5ms step-end infinite`,
            f2: `pi-${key}-f2 937.5ms step-end infinite`,
        });
    });

    test("flicker never goes below 1 - strength; twinkle dims to 1 - 0.8 strength and hides the rest stars", () => {
        const s = 0.6;
        const flicker = animationCss("flicker", { strength: s, speed: 1 });
        const lows = [...flicker.matchAll(/opacity:([\d.]+)/g)].map((m) => Number(m[1]));
        expect(Math.min(...lows)).toBeCloseTo(1 - s, 6);
        expect(lows.filter((v) => v < 1).length).toBeGreaterThanOrEqual(2);
        const fk = animationKey("flicker", { strength: s, speed: 1 });
        expect(Object.fromEntries(played(flicker, fk))).toEqual({
            glow: `pi-${fk}-glow 2400ms linear infinite`,
        });
        const twinkle = animationCss("twinkle", { strength: s, speed: 1 });
        const tk = animationKey("twinkle", { strength: s, speed: 1 });
        expect(twinkle).toContain(
            `@keyframes pi-${tk}-tw{0%{opacity:1}50%{opacity:${1 - 0.8 * s}}100%{opacity:1}}`,
        );
        expect(twinkle).toContain(`@keyframes pi-${tk}-hide{0%{opacity:0}100%{opacity:0}}`);
        expect(played(twinkle, tk).get("stars")).toBe(`pi-${tk}-hide 1800ms linear infinite`);
    });

    test("phase groups: one delay each, a fraction of the cycle apart", () => {
        const tk = animationKey("twinkle", ANIMATE_DEFAULTS);
        const tw = played(animationCss("twinkle", ANIMATE_DEFAULTS), tk);
        expect([0, 1, 2, 3].map((k) => tw.get(`tw${k}`))).toEqual(
            ["0", "-450", "-900", "-1350"].map(
                (d) => `pi-${tk}-tw 1800ms ease-in-out ${d}ms infinite`,
            ),
        );
        const fk = animationKey("flow", ANIMATE_DEFAULTS);
        const fl = played(animationCss("flow", ANIMATE_DEFAULTS), fk);
        expect([0, 1, 2].map((k) => fl.get(`flow${k}`))).toEqual(
            ["0", "-400", "-800"].map((d) => `pi-${fk}-flow 1200ms linear ${d}ms infinite`),
        );
    });

    test("flow: dash 4, gap 1.6 × strength, offset from dash + gap down to 0 (downwind); rest streaks hidden", () => {
        // the pattern starts dash + gap behind and ends at 0: it moves forward along each streak
        const k = animationKey("flow", { strength: 0.5, speed: 1 });
        const css = animationCss("flow", { strength: 0.5, speed: 1 });
        expect(css).toContain(
            `@keyframes pi-${k}-flow{0%{opacity:1;stroke-dasharray:4 0.8;stroke-dashoffset:4.8}100%{opacity:1;stroke-dasharray:4 0.8;stroke-dashoffset:0}}`,
        );
        expect(played(css, k).get("streaks")).toBe(`pi-${k}-hide 1200ms linear infinite`);
    });
});
