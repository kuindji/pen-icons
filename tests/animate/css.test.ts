import { describe, expect, test } from "bun:test";
import {
    ANIMATE_DEFAULTS,
    type AnimationKind,
    animationCss,
    animationKey,
} from "../../src/index.js";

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

describe("animationCss", () => {
    for (const kind of KINDS)
        test(`${kind}: one reduced-motion block, scoped selectors, no < > &`, () => {
            const css = animationCss(kind, ANIMATE_DEFAULTS);
            const key = animationKey(kind, ANIMATE_DEFAULTS);
            expect(css).not.toMatch(/[<>&]/);
            expect(css.startsWith("@media (prefers-reduced-motion: no-preference){")).toBe(true);
            expect(css.endsWith("}")).toBe(true);
            expect(css.match(/@media/g)?.length).toBe(1);
            const rs = rules(css);
            expect(rs.length).toBeGreaterThan(0);
            for (const r of rs) {
                expect(r.selector.startsWith(`svg[data-pi-a="${key}"][data-pi-animate] `)).toBe(
                    true,
                );
                // a nested icon that isn't playing is left alone
                expect(r.selector.endsWith(":not(svg[data-pi-a]:not([data-pi-animate]) *)")).toBe(
                    true,
                );
            }
            expect(css).not.toContain("animation-delay:-0");
        });

    test("two settings never match each other's root", () => {
        const a = animationCss("boil", ANIMATE_DEFAULTS);
        const b = animationCss("boil", { strength: 0.6, speed: 1 });
        const ka = animationKey("boil", ANIMATE_DEFAULTS),
            kb = animationKey("boil", { strength: 0.6, speed: 1 });
        expect(ka).not.toBe(kb);
        for (const r of rules(a)) expect(r.selector).not.toContain(kb);
        for (const r of rules(b)) expect(r.selector).not.toContain(ka);
        expect(a.includes(`pi-${kb}`)).toBe(false);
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
        expect(css).toContain("937.5ms step-end infinite");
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
        for (const r of rules(css)) {
            expect(r.block).toMatch(/ 937\.5ms step-end infinite$/);
            expect(r.block).not.toContain("delay");
        }
    });

    test("flicker never goes below 1 - strength; twinkle dims to 1 - 0.8 strength", () => {
        const s = 0.6;
        const flicker = animationCss("flicker", { strength: s, speed: 1 });
        const lows = [...flicker.matchAll(/opacity:([\d.]+)/g)].map((m) => Number(m[1]));
        expect(Math.min(...lows)).toBeCloseTo(1 - s, 6);
        expect(lows.filter((v) => v < 1).length).toBeGreaterThanOrEqual(2);
        const twinkle = animationCss("twinkle", { strength: s, speed: 1 });
        expect(twinkle).toContain(`opacity:${1 - 0.8 * s}`);
        expect(twinkle).toContain(
            '[data-pi-anim="stars"]:not(svg[data-pi-a]:not([data-pi-animate]) *){opacity:0}',
        );
    });

    test("phase groups: one delay each, a fraction of the cycle apart", () => {
        const delays = (css: string, re: RegExp, part: string): (string | undefined)[] =>
            rules(css)
                .filter((r) => r.selector.includes(part))
                .map((r) => re.exec(r.block)?.[1]);
        expect(
            delays(
                animationCss("twinkle", ANIMATE_DEFAULTS),
                /ease-in-out (-?[\d.]+)ms/,
                'anim="tw',
            ),
        ).toEqual(["0", "-450", "-900", "-1350"]);
        expect(
            delays(animationCss("flow", ANIMATE_DEFAULTS), /linear (-?[\d.]+)ms/, 'anim="flow'),
        ).toEqual(["0", "-400", "-800"]);
    });

    test("flow: dash 4, gap 1.6 × strength, offset from dash + gap down to 0 (downwind)", () => {
        // the pattern starts dash + gap behind and ends at 0: it moves forward along each streak
        const k = animationKey("flow", { strength: 0.5, speed: 1 });
        expect(animationCss("flow", { strength: 0.5, speed: 1 })).toContain(
            `@keyframes pi-${k}-flow{0%{stroke-dashoffset:4.8}100%{stroke-dashoffset:0}}`,
        );
        const css = animationCss("flow", { strength: 0.5, speed: 1 });
        expect(css).toContain("stroke-dasharray:4 0.8");
        expect(css).toContain("stroke-dashoffset:4.8");
        expect(css).toContain(
            '[data-pi-anim="streaks"]:not(svg[data-pi-a]:not([data-pi-animate]) *){opacity:0}',
        );
        expect(css).toContain('[data-pi-anim="flow2"]');
    });
});
