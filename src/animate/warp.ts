// Boil frames: a style's body pushed through a small, smooth, seeded displacement field (core). The geometry rules
// follow the markup styles emit: absolute and relative path commands, discs written as two arcs, circles, rotated
// ellipses, clip rects, a translated shadow, and the ids of clip paths and masks.

import type { P } from "../geom/types.js";
import { cos, PI, sin } from "../math.js";
import { mulberry32, seedOf } from "../random.js";
import { nums } from "../styles/shared/path.js";
import { numberList, Scanner } from "../svg/number.js";
import { writeSvgNode } from "../svg/write.js";
import { parseSvg, type SvgNode } from "../svg/xml.js";

export type Warp = (x: number, y: number) => P;

/** Sinusoids per axis in the field. */
const WAVES = 3;
const MIN_WAVELENGTH = 8;
const MAX_WAVELENGTH = 30;
const SQRT2 = 1.4142135623730951;

/**
 * A smooth displacement field over the 24-unit box, at most `amplitude` units anywhere, seeded by
 * `<seed>/boil/<frame>`: per axis a sum of sinusoids at seeded wavelengths, directions and phases, whose weights sum
 * to `amplitude / √2`, so the vector never exceeds `amplitude`. Amplitude 0 is the identity.
 */
export function boilWarp(seed: string, frame: number, amplitude: number): Warp {
    if (amplitude === 0) return (x, y) => [x, y];
    const rnd = mulberry32(seedOf(`${seed}/boil/${frame}`));
    const axis = (): { kx: number; ky: number; phase: number; weight: number }[] => {
        const waves = [];
        for (let i = 0; i < WAVES; i++) {
            const k = (2 * PI) / (MIN_WAVELENGTH + rnd() * (MAX_WAVELENGTH - MIN_WAVELENGTH));
            const dir = rnd() * 2 * PI;
            waves.push({
                kx: k * cos(dir),
                ky: k * sin(dir),
                phase: rnd() * 2 * PI,
                weight: 0.5 + rnd(),
            });
        }
        const total = waves.reduce((s, w) => s + w.weight, 0);
        const scale = amplitude / SQRT2 / total;
        for (const w of waves) w.weight *= scale;
        return waves;
    };
    const wx = axis(),
        wy = axis();
    const sum = (ws: ReturnType<typeof axis>, x: number, y: number): number =>
        ws.reduce((s, w) => s + w.weight * sin(w.kx * x + w.ky * y + w.phase), 0);
    return (x, y) => [x + sum(wx, x, y), y + sum(wy, x, y)];
}

const ARITY: Readonly<Record<string, number>> = { M: 2, L: 2, H: 1, V: 1, C: 6, A: 7, Z: 0 };

const bad = (why: string): Error => new Error(`warpMarkup: ${why}`);

/** A coordinate on the written grid (two decimals, as `nums` writes it). */
const grid = (v: number): number => Math.round(v * 100) / 100;

/**
 * Path data with every point moved by `warp`, written absolute (curves kept as curves, `H`/`V` as `L`). An arc's
 * endpoint is its written start plus the source arc's own offset, on the written grid, so a disc drawn as two arcs
 * is translated whole and its chord stays exactly its diameter.
 */
export function warpPath(d: string, warp: Warp): string {
    const sc = new Scanner(d);
    let fresh = true;
    const num = (): number => {
        if (fresh) sc.wsp();
        else sc.sep();
        fresh = false;
        const n = sc.number();
        if (n === undefined || !Number.isFinite(n))
            throw bad(`expected a number at ${sc.pos} in "${d}"`);
        return n;
    };
    const flag = (): number => {
        sc.sep();
        const c = sc.peek();
        if (c !== "0" && c !== "1") throw bad(`expected an arc flag at ${sc.pos} in "${d}"`);
        sc.pos++;
        return c === "1" ? 1 : 0;
    };
    let out = "";
    // the current point as the source has it, and as written; the same for the subpath's start
    let x = 0,
        y = 0,
        wx = 0,
        wy = 0;
    let sx = 0,
        sy = 0,
        swx = 0,
        swy = 0;
    const moved = (px: number, py: number): P => warp(px, py);
    const land = (px: number, py: number): P => {
        const [mx, my] = moved(px, py);
        x = px;
        y = py;
        wx = grid(mx);
        wy = grid(my);
        return [wx, wy];
    };
    sc.wsp();
    while (!sc.atEnd()) {
        const letter = sc.peek();
        const upper = letter.toUpperCase();
        if (!/[A-Za-z]/.test(letter) || ARITY[upper] === undefined)
            throw bad(`unsupported path command "${letter}" in "${d}"`);
        sc.pos++;
        fresh = true;
        const rel = letter !== upper;
        let cmd = upper;
        for (;;) {
            const ox = rel ? x : 0,
                oy = rel ? y : 0;
            switch (cmd) {
                case "M": {
                    const p = land(num() + ox, num() + oy);
                    sx = x;
                    sy = y;
                    swx = wx;
                    swy = wy;
                    out += `M${nums(p)}`;
                    cmd = "L";
                    break;
                }
                case "L":
                    out += `L${nums(land(num() + ox, num() + oy))}`;
                    break;
                case "H":
                    out += `L${nums(land(num() + (rel ? x : 0), y))}`;
                    break;
                case "V":
                    out += `L${nums(land(x, num() + (rel ? y : 0)))}`;
                    break;
                case "C": {
                    const c1 = moved(num() + ox, num() + oy);
                    const c2 = moved(num() + ox, num() + oy);
                    out += `C${nums([...c1, ...c2, ...land(num() + ox, num() + oy)])}`;
                    break;
                }
                case "A": {
                    const rx = num(),
                        ry = num(),
                        rot = num(),
                        large = flag(),
                        sweep = flag();
                    const ex = num() + ox,
                        ey = num() + oy;
                    // the source arc's offset from the written start: the arc moves rigidly
                    wx = grid(wx + (ex - x));
                    wy = grid(wy + (ey - y));
                    x = ex;
                    y = ey;
                    out += `A${nums([rx, ry, rot])} ${large} ${sweep} ${nums([wx, wy])}`;
                    break;
                }
                case "Z":
                    out += "Z";
                    x = sx;
                    y = sy;
                    wx = swx;
                    wy = swy;
                    break;
            }
            // another argument group of the same command, after optional comma-whitespace
            const comma = sc.sep();
            fresh = true;
            if (cmd !== "Z" && sc.startsNumber()) continue;
            if (comma) throw bad(`a comma with no arguments after it at ${sc.pos} in "${d}"`);
            break;
        }
    }
    return out;
}

/** The numbers of `transform="<name>(…)"`, read with the SVG number grammar; undefined for anything else. */
function transformArgs(
    transform: string,
    name: string,
    counts: readonly number[],
): number[] | undefined {
    const m = new RegExp(`^\\s*${name}\\(([^)]*)\\)\\s*$`).exec(transform);
    if (m === null) return undefined;
    const args = numberList(m[1] ?? "");
    if (args === undefined || !counts.includes(args.length) || !args.every(Number.isFinite))
        return undefined;
    return args;
}

const numberAttr = (n: SvgNode, key: string): number => {
    const v = Number(n.attrs[key] ?? "0");
    if (!Number.isFinite(v)) throw bad(`${key}="${n.attrs[key]}" on <${n.name}>`);
    return v;
};

/** The warp seen from inside `translate(tx ty)`: points warped where they land, then moved back. */
const translated =
    (warp: Warp, tx: number, ty: number): Warp =>
    (x, y) => {
        const [wx, wy] = warp(x + tx, y + ty);
        return [wx - tx, wy - ty];
    };

/** The longest piece a clip rect's edge is cut into before warping, so the boundary bends with the field. */
const RECT_STEP = 1;
const BOX = 24;

function rectPath(n: SvgNode, warp: Warp): string {
    const x = numberAttr(n, "x"),
        y = numberAttr(n, "y"),
        w = numberAttr(n, "width"),
        h = numberAttr(n, "height");
    const corners: P[] = [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
    ];
    let d = "";
    for (let i = 0; i < 4; i++) {
        const [ax, ay] = corners[i] as P;
        const [bx, by] = corners[(i + 1) % 4] as P;
        const steps = Math.max(
            1,
            Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) / RECT_STEP),
        );
        for (let s = 0; s < steps; s++) {
            const t = s / steps;
            d += `${i === 0 && s === 0 ? "M" : "L"}${nums(warp(ax + (bx - ax) * t, ay + (by - ay) * t))}`;
        }
    }
    return `${d}Z`;
}

const CONTAINERS = new Set(["defs", "g", "clipPath", "mask"]);

function renamed(value: string, prefix: string, suffix: string): string {
    return value.replace(/url\(#([^)]*)\)/g, (m, id: string) =>
        id.startsWith(`${prefix}-`) ? `url(#${id}-${suffix})` : m,
    );
}

/** Where translate() may appear (Cut paper's shadow is a translated path). */
const TRANSLATABLE = new Set(["path", "g"]);

function warpNode(
    n: SvgNode,
    warp: Warp,
    ids: { prefix: string; suffix: string },
    offset: P,
): SvgNode {
    const attrs: Record<string, string> = {};
    for (const [k, v] of Object.entries(n.attrs)) {
        if (k === "id") attrs[k] = v.startsWith(`${ids.prefix}-`) ? `${v}-${ids.suffix}` : v;
        else attrs[k] = renamed(v, ids.prefix, ids.suffix);
    }
    let w = warp;
    let at = offset;
    const transform = n.attrs.transform;
    if (transform !== undefined && n.name !== "ellipse") {
        const t = TRANSLATABLE.has(n.name)
            ? transformArgs(transform, "translate", [1, 2])
            : undefined;
        if (t === undefined) throw bad(`unsupported transform "${transform}" on <${n.name}>`);
        const tx = t[0] ?? 0,
            ty = t[1] ?? 0;
        w = translated(warp, tx, ty);
        at = [offset[0] + tx, offset[1] + ty];
    }
    const children = (): SvgNode[] => n.children.map((c) => warpNode(c, w, ids, at));
    switch (n.name) {
        case "path":
            attrs.d = warpPath(n.attrs.d ?? "", w);
            return { name: "path", attrs, children: children() };
        case "circle": {
            const [cx, cy] = w(numberAttr(n, "cx"), numberAttr(n, "cy"));
            attrs.cx = nums([cx]);
            attrs.cy = nums([cy]);
            return { name: "circle", attrs, children: children() };
        }
        case "ellipse": {
            const [cx, cy] = w(numberAttr(n, "cx"), numberAttr(n, "cy"));
            attrs.cx = nums([cx]);
            attrs.cy = nums([cy]);
            if (transform !== undefined) {
                const r = transformArgs(transform, "rotate", [3]);
                if (r === undefined) throw bad(`unsupported transform "${transform}" on <ellipse>`);
                attrs.transform = `rotate(${nums([r[0] ?? 0])} ${nums([cx])} ${nums([cy])})`;
            }
            return { name: "ellipse", attrs, children: children() };
        }
        case "rect": {
            // a mask background covering the whole canvas (where it lands, translations included) stays as is
            const x = numberAttr(n, "x") + at[0],
                y = numberAttr(n, "y") + at[1];
            if (
                x <= 0 &&
                y <= 0 &&
                x + numberAttr(n, "width") >= BOX &&
                y + numberAttr(n, "height") >= BOX
            )
                return { name: "rect", attrs, children: children() };
            const path: Record<string, string> = {};
            for (const [k, v] of Object.entries(attrs))
                if (!["x", "y", "width", "height", "rx", "ry"].includes(k)) path[k] = v;
            path.d = rectPath(n, w);
            return { name: "path", attrs: path, children: children() };
        }
        default:
            if (!CONTAINERS.has(n.name)) throw bad(`unexpected element <${n.name}>`);
            return { name: n.name, attrs, children: children() };
    }
}

/**
 * `body` (a style's inner markup) with every coordinate moved by `warp`, and every id `<prefix>-<local>` (and each
 * `url(#…)` naming one) renamed `<prefix>-<local>-<suffix>`: the suffix goes after the local id, so one icon's
 * frames can't collide with another icon whose name ends in the suffix.
 */
export function warpMarkup(
    body: string,
    warp: Warp,
    ids: { prefix: string; suffix: string },
): string {
    const root = parseSvg(`<svg>${body}</svg>`);
    return root.children.map((c) => writeSvgNode(warpNode(c, warp, ids, [0, 0]))).join("");
}
