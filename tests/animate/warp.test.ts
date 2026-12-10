import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { boilWarp, warpMarkup, warpPath } from "../../src/animate/warp.js";
import { drawIcon } from "../../src/draw.js";
import { markupTree } from "../../src/generate/markup.js";
import { bindStyle } from "../../src/styles/index.js";
import { discs } from "../../src/styles/shared/path.js";
import { flattenPath } from "../../src/svg/path.js";
import { parseSvg, type SvgNode } from "../../src/svg/xml.js";

const identity = (x: number, y: number): [number, number] => [x, y];

const nodes = (body: string): SvgNode[] => parseSvg(`<svg>${body}</svg>`).children;
const walk = (ns: SvgNode[], visit: (n: SvgNode) => void): void => {
    for (const n of ns) {
        visit(n);
        walk(n.children, visit);
    }
};
const ids = (body: string): string[] => {
    const out: string[] = [];
    walk(nodes(body), (n) => {
        if (n.attrs.id !== undefined) out.push(n.attrs.id);
    });
    return out;
};
const refs = (body: string): string[] =>
    [...body.matchAll(/url\(#([^)]*)\)/g)].map((m) => m[1] ?? "");
const points = (d: string): number[][] => flattenPath(d).flatMap((s) => s.pts.map((p) => [...p]));

const ALL_COMMANDS =
    "M2 3L4 5l1 1H8h1V9v1C10 11 12 12 13 14c1 0 2 1 3 2Z m1 1 2 2 L20 20 21 21 M1.5.5.5 1.5z";

describe("boilWarp", () => {
    test("amplitude 0 is the identity", () => {
        const w = boilWarp("s", 1, 0);
        for (let i = 0; i < 100; i++) expect(w(i * 0.31, i * 0.17)).toEqual([i * 0.31, i * 0.17]);
    });

    test("bounded, actually moving, smooth, seeded per frame, deterministic", () => {
        const w = boilWarp("seed/lucide/bell", 1, 0.3);
        const w2 = boilWarp("seed/lucide/bell", 2, 0.3);
        const again = boilWarp("seed/lucide/bell", 1, 0.3);
        let most = 0,
            differs = false;
        for (let x = -4; x <= 28; x += 0.5)
            for (let y = -4; y <= 28; y += 0.5) {
                const [wx, wy] = w(x, y);
                const d = Math.hypot(wx - x, wy - y);
                expect(d).toBeLessThanOrEqual(0.3 + 1e-9);
                most = Math.max(most, d);
                if (Math.hypot(w2(x, y)[0] - wx, w2(x, y)[1] - wy) > 1e-6) differs = true;
                expect(again(x, y)).toEqual([wx, wy]);
                const [nx, ny] = w(x + 0.1, y);
                expect(Math.hypot(nx - 0.1 - wx, ny - wy)).toBeLessThan(0.05);
            }
        expect(most).toBeGreaterThan(0.15);
        expect(differs).toBe(true);
    });
});

describe("warpPath", () => {
    test("the identity keeps every point of every command (absolute output)", () => {
        const out = warpPath(ALL_COMMANDS, identity);
        expect(out).not.toMatch(/[a-z]/);
        const a = points(ALL_COMMANDS),
            b = points(out);
        expect(b.length).toBe(a.length);
        a.forEach((p, i) => {
            expect(b[i]?.[0]).toBeCloseTo(p[0] ?? Number.NaN, 9);
            expect(b[i]?.[1]).toBeCloseTo(p[1] ?? Number.NaN, 9);
        });
    });

    test("a disc drawn by discs() stays a disc: radius kept, endpoints 2r apart", () => {
        const d = discs([
            [5, 5, 1],
            [12.5, 7.25, 0.6],
        ]);
        expect(points(warpPath(d, identity)).length).toBe(points(d).length);
        const out = warpPath(d, boilWarp("disc", 1, 0.3));
        const arcs = [...out.matchAll(/M(-?[\d.]+)[ ,]?(-?[\d.]+)?/g)];
        expect(arcs.length).toBe(2);
        const parts = out.split("M").filter((s) => s !== "");
        const radii = [1, 0.6];
        parts.forEach((part, i) => {
            const n = [...part.matchAll(/-?\d*\.?\d+/g)].map((m) => Number(m[0]));
            // start x y, then A rx ry rot large sweep ex ey, twice
            const [sx, sy, rx1, ry1, , , , ex1, ey1, rx2, , , , , ex2, ey2] = n;
            const r = radii[i] ?? 0;
            expect(rx1).toBeCloseTo(r, 9);
            expect(ry1).toBeCloseTo(r, 9);
            expect(rx2).toBeCloseTo(r, 9);
            expect((ex1 ?? 0) - (sx ?? 0)).toBeCloseTo(2 * r, 1);
            expect((ey1 ?? 0) - (sy ?? 0)).toBeCloseTo(0, 1);
            expect(ex2).toBeCloseTo(sx ?? Number.NaN, 1);
            expect(ey2).toBeCloseTo(sy ?? Number.NaN, 1);
        });
    });

    test("commands no style emits throw", () => {
        expect(() => warpPath("M0 0S1 1 2 2", identity)).toThrow();
        expect(() => warpPath("M0 0Q1 1 2 2", identity)).toThrow();
    });
});

const BODY =
    '<defs><clipPath id="pi-x-c1"><rect x="3" y="4" width="10" height="6"/></clipPath>' +
    '<mask id="pi-x-m2" maskUnits="userSpaceOnUse" x="-4" y="-4" width="32" height="32"><rect x="-4" y="-4" width="32" height="32" fill="#fff"/><path d="M5 5L9 9"/></mask></defs>' +
    `<g mask="url(#pi-x-m2)"><path clip-path="url(#pi-x-c1)" d="${ALL_COMMANDS}"/>` +
    `<path d="${discs([[6, 6, 1]])}"/><circle cx="3" cy="4" r="1"/>` +
    '<ellipse cx="10" cy="11" rx="2" ry="1" transform="rotate(30 10 11)"/>' +
    '<path transform="translate(0.5 0.75)" d="M1 1L5 5"/>' +
    '<g transform="translate(1 2)"><path d="M2 2L3 3"/></g></g>';

describe("warpMarkup", () => {
    test("the identity keeps every coordinate; a clip rect becomes a path along its edges", () => {
        const out = warpMarkup(BODY, identity, { prefix: "pi-x", suffix: "f1" });
        const coords = (ns: SvgNode[]): number[] => {
            const v: number[] = [];
            walk(ns, (n) => {
                if (
                    n.name === "path" &&
                    n.attrs.d !== undefined &&
                    n.attrs["clip-rule"] === undefined
                )
                    for (const p of points(n.attrs.d)) v.push(...p);
                for (const k of ["cx", "cy", "x", "y", "width", "height"])
                    if (n.attrs[k] !== undefined) v.push(Number(n.attrs[k]));
            });
            return v;
        };
        const a = nodes(BODY),
            b = nodes(out);
        const rect = b[0]?.children[0]?.children[0];
        expect(rect?.name).toBe("path");
        for (const [x, y] of points(rect?.attrs.d ?? "")) {
            const onEdge =
                ((x === 3 || x === 13) && (y ?? 0) >= 4 && (y ?? 0) <= 10) ||
                ((y === 4 || y === 10) && (x ?? 0) >= 3 && (x ?? 0) <= 13);
            expect(onEdge).toBe(true);
        }
        // everything but the clip rect, element by element
        if (a[0]?.children[0]) a[0].children[0].children = [];
        if (b[0]?.children[0]) b[0].children[0].children = [];
        const ca = coords(a),
            cb = coords(b);
        expect(cb.length).toBe(ca.length);
        ca.forEach((v, i) => expect(cb[i]).toBeCloseTo(v, 9));
    });

    test("a nonzero warp: mask rect kept, clip rect bent, ids suffixed and resolving", () => {
        const out = warpMarkup(BODY, boilWarp("pi-x", 1, 0.3), { prefix: "pi-x", suffix: "f1" });
        expect(out).toContain('<rect x="-4" y="-4" width="32" height="32" fill="#fff"/>');
        const clip = nodes(out)[0]?.children[0]?.children[0];
        expect(clip?.name).toBe("path");
        expect(points(clip?.attrs.d ?? "").length).toBeGreaterThan(4);
        expect(ids(out)).toEqual(["pi-x-c1-f1", "pi-x-m2-f1"]);
        for (const r of refs(out)) expect(ids(out)).toContain(r);
        expect(out).toContain("rotate(30 ");
        expect(out).toContain('transform="translate(0.5 0.75)"');
    });

    test("the output goes through markupTree in both modes", () => {
        const out = warpMarkup(BODY, boilWarp("pi-x", 2, 0.3), { prefix: "pi-x", suffix: "f2" });
        for (const mode of ["react", "react-native"] as const)
            expect(() => markupTree(out, { mode, idPrefix: "pi-x", idVar: "p" })).not.toThrow();
    });

    test("unsupported markup throws", () => {
        const opts = { prefix: "pi-x", suffix: "f1" };
        expect(() =>
            warpMarkup('<path transform="scale(2)" d="M0 0L1 1"/>', identity, opts),
        ).toThrow();
        expect(() => warpMarkup('<text x="1">a</text>', identity, opts)).toThrow();
    });

    test("frames of icon foo never share an id with icon foo-f1", () => {
        const svg = readFileSync(join(import.meta.dir, "../fixtures/custom/ring.svg"), "utf8");
        const style = bindStyle("pen", {});
        const draw = (name: string): string => {
            const icon = drawIcon({
                svg,
                pack: "custom",
                name,
                style,
                seed: "s",
                idPrefix: `pi-custom-${name}`,
            });
            return icon.drawings[0]?.body ?? "";
        };
        const foo = draw("foo"),
            fooF1 = draw("foo-f1");
        expect(ids(foo).length).toBeGreaterThan(0);
        const frame = warpMarkup(foo, boilWarp("s", 1, 0.3), {
            prefix: "pi-custom-foo",
            suffix: "f1",
        });
        const shared = ids(frame).filter((id) => ids(fooF1).includes(id));
        expect(shared).toEqual([]);
    });
});

describe("the warp, checked against a known field", () => {
    // a shear: every expected coordinate is exact on the written grid
    const shear = (x: number, y: number): [number, number] => [x + 0.1 * y, y + 0.2 * x];

    test("repeated argument groups after commas; a dangling comma throws", () => {
        expect(warpPath("M1,2,3,4", identity)).toBe("M1 2L3 4");
        expect(warpPath("M0 0L1,1,2,2", identity)).toBe("M0 0L1 1L2 2");
        expect(() => warpPath("M0 0L1 1,", identity)).toThrow();
    });

    test("a disc's written chord is exactly its diameter, even for tiny discs", () => {
        const d = discs([[0.04, 5, 0.02]]);
        const out = warpPath(d, (x, y) => [x + 0.125, y]);
        const n = [...out.matchAll(/-?\d*\.?\d+/g)].map((m) => Number(m[0]));
        const [sx, , , , , , , ex] = n;
        expect((ex ?? 0) - (sx ?? 0)).toBeCloseTo(0.04, 9);
        expect(warpPath(discs([[6, 6, 1]]), shear)).toBe("M5.6 7A1 1 0 1 0 7.6 7A1 1 0 1 0 5.6 7");
    });

    test("translated paths, circles, ellipse pivots and references, exactly", () => {
        const out = warpMarkup(BODY, shear, { prefix: "pi-x", suffix: "f1" });
        expect(out).toContain('<path transform="translate(0.5 0.75)" d="M');
        expect(
            warpMarkup('<path transform="translate(1 2)" d="M1 1L5 5"/>', shear, {
                prefix: "pi-x",
                suffix: "f1",
            }),
        ).toBe('<path transform="translate(1 2)" d="M1.3 1.4L5.7 6.2"/>');
        expect(out).toContain('<circle cx="3.4" cy="4.6" r="1"/>');
        expect(out).toContain('cx="11.1" cy="13" rx="2" ry="1" transform="rotate(30 11.1 13)"');
        expect(out).toContain('mask="url(#pi-x-m2-f1)"');
        expect(out).toContain('clip-path="url(#pi-x-c1-f1)"');
        expect(refs(out).sort()).toEqual(["pi-x-c1-f1", "pi-x-m2-f1"]);
    });

    test("a clip rect's edges are cut into pieces of at most 1 unit", () => {
        const out = warpMarkup('<rect x="3" y="4" width="10" height="6"/>', identity, {
            prefix: "pi-x",
            suffix: "f1",
        });
        const [sub] = flattenPath(nodes(out)[0]?.attrs.d ?? "");
        const pts = sub?.pts ?? [];
        expect(pts.length).toBeGreaterThanOrEqual(32);
        pts.forEach((p, i) => {
            const q = pts[(i + 1) % pts.length] ?? p;
            expect(Math.hypot(q[0] - p[0], q[1] - p[1])).toBeLessThanOrEqual(1 + 1e-9);
        });
    });

    test("a canvas-sized rect moved by a translation is a clip like any other", () => {
        const out = warpMarkup(
            '<g transform="translate(1 0)"><rect x="0" y="0" width="24" height="24"/></g>',
            identity,
            { prefix: "pi-x", suffix: "f1" },
        );
        expect(out).not.toContain("<rect");
    });

    test("different seeds, different fields", () => {
        const a = boilWarp("a", 1, 0.3),
            b = boilWarp("b", 1, 0.3);
        expect(a(7, 9)).not.toEqual(b(7, 9));
    });

    test("transforms outside the emitted set throw", () => {
        const opts = { prefix: "pi-x", suffix: "f1" };
        expect(() =>
            warpMarkup('<circle transform="translate(3 4)" r="1"/>', identity, opts),
        ).toThrow();
        expect(() =>
            warpMarkup(
                '<ellipse cx="1" cy="2" rx="1" ry="1" transform="rotate(oops 1 2)"/>',
                identity,
                opts,
            ),
        ).toThrow();
    });
});
