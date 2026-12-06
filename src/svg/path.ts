// SVG path data flattened to polylines: one subpath per `M`, curves sampled, arcs per SVG 2's implementation notes.

import type { P } from "../geom/types.js";
import { PI, atan2, cos, sin } from "../math.js";
import { SvgError } from "./errors.js";
import { Scanner } from "./number.js";
import { sinCosDeg } from "./transform.js";

export interface Subpath {
    pts: P[];
    closed: boolean;
    /** False only for a bare `M` with no drawing command after it. */
    drawn: boolean;
}

const CUBIC_SEGMENTS = 10;
const QUAD_SEGMENTS = 8;
const ARC_STEP = PI / 18; // 10 degrees

const ARGS: Readonly<Record<string, number>> = {
    M: 2,
    L: 2,
    H: 1,
    V: 1,
    C: 6,
    S: 4,
    Q: 4,
    T: 2,
    A: 7,
    Z: 0,
};

class Builder {
    readonly out: Subpath[] = [];
    cur: Subpath | undefined;
    x = 0;
    y = 0;
    /** Start of the current (or last closed) subpath. */
    sx = 0;
    sy = 0;

    /** Points kept so far, across subpaths. */
    count = 0;

    constructor(
        readonly d: string,
        readonly maxPoints: number,
    ) {}

    bad(why: string): SvgError {
        const shown = this.d.length > 60 ? `${this.d.slice(0, 60)}…` : this.d;
        return new SvgError("bad-path", `path data "${shown}": ${why}`);
    }

    moveTo(x: number, y: number): Subpath {
        const s: Subpath = { pts: [], closed: false, drawn: false };
        this.cur = s;
        this.out.push(s);
        this.sx = x;
        this.sy = y;
        this.push(x, y);
        return s;
    }

    /** The subpath drawing commands extend: after `Z`, a new one at the closed one's start. */
    open(): Subpath {
        return this.cur ?? this.moveTo(this.sx, this.sy);
    }

    push(x: number, y: number): void {
        if (!Number.isFinite(x) || !Number.isFinite(y)) throw this.bad("non-finite coordinate");
        const pts = this.open().pts;
        const last = pts[pts.length - 1];
        if (!last || last[0] !== x || last[1] !== y) {
            this.checkBudget(); // an earlier point over budget that Z did not remove
            const first = pts[0];
            // a point back at the start may yet be removed by Z: its charge is checked at the next point or the end
            const mayClose = first !== undefined && first[0] === x && first[1] === y;
            if (++this.count > this.maxPoints && !mayClose) this.checkBudget();
            pts.push([x, y]);
        }
        this.x = x;
        this.y = y;
    }

    checkBudget(): void {
        if (this.count > this.maxPoints)
            throw new SvgError("too-complex", `more than ${this.maxPoints} points`);
    }

    draw(): void {
        this.open().drawn = true;
    }

    /** `Z`: closes the current subpath, or (after another `Z`) a new one at the same start. A closed subpath is drawn. */
    close(): void {
        const s = this.open();
        s.closed = true;
        s.drawn = true;
        const first = s.pts[0],
            last = s.pts[s.pts.length - 1];
        if (s.pts.length > 1 && first && last && first[0] === last[0] && first[1] === last[1]) {
            s.pts.pop();
            this.count--;
        }
        this.cur = undefined;
        this.x = this.sx;
        this.y = this.sy;
    }

    cubic(x1: number, y1: number, x2: number, y2: number, x: number, y: number): void {
        const x0 = this.x,
            y0 = this.y;
        for (let i = 1; i < CUBIC_SEGMENTS; i++) {
            const t = i / CUBIC_SEGMENTS,
                u = 1 - t;
            const a = u * u * u,
                b = 3 * u * u * t,
                c = 3 * u * t * t,
                e = t * t * t;
            this.push(a * x0 + b * x1 + c * x2 + e * x, a * y0 + b * y1 + c * y2 + e * y);
        }
        this.push(x, y);
    }

    quad(x1: number, y1: number, x: number, y: number): void {
        const x0 = this.x,
            y0 = this.y;
        for (let i = 1; i < QUAD_SEGMENTS; i++) {
            const t = i / QUAD_SEGMENTS,
                u = 1 - t;
            const a = u * u,
                b = 2 * u * t,
                c = t * t;
            this.push(a * x0 + b * x1 + c * x, a * y0 + b * y1 + c * y);
        }
        this.push(x, y);
    }

    /** SVG 2 implementation notes, F.6.5 and F.6.6. Coincident endpoints draw nothing, as if the arc were absent. */
    arc(
        rx: number,
        ry: number,
        rotDeg: number,
        large: boolean,
        sweep: boolean,
        x: number,
        y: number,
    ): void {
        const x1 = this.x,
            y1 = this.y;
        if (x1 === x && y1 === y) return;
        this.draw();
        rx = Math.abs(rx);
        ry = Math.abs(ry);
        if (rx === 0 || ry === 0) {
            this.push(x, y);
            return;
        }
        const [sp, cp] = sinCosDeg(rotDeg);
        const dx = (x1 - x) / 2,
            dy = (y1 - y) / 2;
        const xp = cp * dx + sp * dy,
            yp = -sp * dx + cp * dy;
        // sqrt(lambda), scaled so that radii far smaller than the chord do not overflow
        const ax = Math.abs(xp / rx),
            ay = Math.abs(yp / ry);
        const big = Math.max(ax, ay);
        const nx = ax / big,
            ny = ay / big;
        const rootLambda = big * Math.sqrt(nx * nx + ny * ny);
        let coef = 0; // radii scaled up: the centre is the chord's midpoint
        if (rootLambda > 1) {
            rx *= rootLambda;
            ry *= rootLambda;
        } else {
            const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp,
                den = rx * rx * yp * yp + ry * ry * xp * xp;
            const ratio = num / den; // NaN only when the arithmetic overflows: treat as the minimum radii
            coef = (large !== sweep ? 1 : -1) * Math.sqrt(ratio > 0 ? ratio : 0);
        }
        const cxp = (coef * rx * yp) / ry,
            cyp = (-coef * ry * xp) / rx;
        const cx = cp * cxp - sp * cyp + (x1 + x) / 2,
            cy = sp * cxp + cp * cyp + (y1 + y) / 2;
        const ux = (xp - cxp) / rx,
            uy = (yp - cyp) / ry,
            vx = (-xp - cxp) / rx,
            vy = (-yp - cyp) / ry;
        let theta1: number, delta: number;
        try {
            theta1 = atan2(uy, ux);
            delta = atan2(ux * vy - uy * vx, ux * vx + uy * vy);
        } catch (e) {
            // non-finite intermediates: an arc far outside any icon
            if (e instanceof RangeError) throw this.bad("arc out of range");
            throw e;
        }
        if (!sweep && delta > 0) delta -= 2 * PI;
        else if (sweep && delta < 0) delta += 2 * PI;
        // the tolerance keeps exact multiples of 10° (60°, a semicircle) from gaining a segment to rounding
        const n = Math.max(2, Math.ceil(Math.abs(delta) / ARC_STEP - 1e-9));
        for (let i = 1; i < n; i++) {
            const t = theta1 + (delta * i) / n;
            const ex = rx * cos(t),
                ey = ry * sin(t);
            this.push(cp * ex - sp * ey + cx, sp * ex + cp * ey + cy);
        }
        this.push(x, y);
    }
}

/** `d` as polylines. Expanding more than `maxPoints` points throws `too-complex` as soon as it happens. */
export function flattenPath(d: string, maxPoints = Infinity): Subpath[] {
    const b = new Builder(d, maxPoints);
    const sc = new Scanner(d);
    let fresh = true; // the next number is a command's first: only whitespace may precede it
    const num = (): number => {
        if (fresh) sc.wsp();
        else sc.sep();
        fresh = false;
        const n = sc.number();
        if (n === undefined) throw b.bad(`expected a number at ${sc.pos}`);
        if (!Number.isFinite(n)) throw b.bad("non-finite number");
        return n;
    };
    const flag = (): boolean => {
        sc.sep();
        const c = sc.peek();
        if (c !== "0" && c !== "1") throw b.bad(`expected an arc flag at ${sc.pos}`);
        sc.pos++;
        return c === "1";
    };

    let prev = ""; // previous command, upper case
    let cx2 = 0, // last control point, for S and T
        cy2 = 0;
    let first = true;
    sc.wsp();
    while (!sc.atEnd()) {
        const letter = sc.peek();
        const upper = letter.toUpperCase();
        const arity = ARGS[upper];
        if (arity === undefined || !/[A-Za-z]/.test(letter))
            throw b.bad(`unexpected "${letter}" at ${sc.pos}`);
        if (first && upper !== "M") throw b.bad("path data must start with M");
        first = false;
        sc.pos++;
        fresh = true;
        const rel = letter !== upper;
        let cmd = upper;
        let repeat = false;
        do {
            const ox = rel ? b.x : 0,
                oy = rel ? b.y : 0;
            switch (cmd) {
                case "M":
                    b.moveTo(num() + ox, num() + oy);
                    cmd = "L"; // further pairs are implicit L
                    break;
                case "L":
                    b.draw();
                    b.push(num() + ox, num() + oy);
                    break;
                case "H":
                    b.draw();
                    b.push(num() + ox, b.y);
                    break;
                case "V":
                    b.draw();
                    b.push(b.x, num() + oy);
                    break;
                case "C": {
                    const x1 = num() + ox,
                        y1 = num() + oy,
                        x2 = num() + ox,
                        y2 = num() + oy,
                        x = num() + ox,
                        y = num() + oy;
                    b.draw();
                    b.cubic(x1, y1, x2, y2, x, y);
                    cx2 = x2;
                    cy2 = y2;
                    break;
                }
                case "S": {
                    const reflect = prev === "C" || prev === "S";
                    const x1 = reflect ? 2 * b.x - cx2 : b.x,
                        y1 = reflect ? 2 * b.y - cy2 : b.y;
                    const x2 = num() + ox,
                        y2 = num() + oy,
                        x = num() + ox,
                        y = num() + oy;
                    b.draw();
                    b.cubic(x1, y1, x2, y2, x, y);
                    cx2 = x2;
                    cy2 = y2;
                    break;
                }
                case "Q": {
                    const x1 = num() + ox,
                        y1 = num() + oy,
                        x = num() + ox,
                        y = num() + oy;
                    b.draw();
                    b.quad(x1, y1, x, y);
                    cx2 = x1;
                    cy2 = y1;
                    break;
                }
                case "T": {
                    const reflect = prev === "Q" || prev === "T";
                    const x1 = reflect ? 2 * b.x - cx2 : b.x,
                        y1 = reflect ? 2 * b.y - cy2 : b.y;
                    const x = num() + ox,
                        y = num() + oy;
                    b.draw();
                    b.quad(x1, y1, x, y);
                    cx2 = x1;
                    cy2 = y1;
                    break;
                }
                case "A": {
                    const rx = num(),
                        ry = num(),
                        rot = num(),
                        large = flag(),
                        sweep = flag(),
                        x = num() + ox,
                        y = num() + oy;
                    b.arc(rx, ry, rot, large, sweep, x, y);
                    break;
                }
                default:
                    b.close();
            }
            prev = cmd;
            repeat = false;
            if (arity > 0) {
                const comma = sc.sep();
                repeat = sc.startsNumber();
                if (comma && !repeat) throw b.bad(`a comma before "${sc.peek()}" at ${sc.pos}`);
            }
        } while (repeat);
        sc.wsp();
    }
    b.checkBudget();
    return b.out;
}
