// SVG text to the renderer's geometry: each subpath becomes a hatched body, a solid fill, a line, a dot or nothing.

import { centroid, ringInsideRegion, signedArea } from "../geom/polygon.js";
import type { Art, Dot, Line, P, Shape } from "../geom/types.js";
import { SvgError } from "./errors.js";
import { type FilledRegion, largestFilledArea, MAX_FILL_VERTICES, resolveFill } from "./fill.js";
import type { Subpath } from "./path.js";
import { collectShapes, type SourceShape } from "./shapes.js";

/** Which subpaths are hatched bodies: none, every eligible one, or those listed by index. */
export type HatchOverride = "none" | "all" | readonly number[];

export interface ImportThresholds {
    /** Smallest area (box units²) of a closed ring or filled region drawn as a body. */
    bodyArea: number;
    /** Largest radius of a circle drawn as a dot. */
    dotRadius: number;
}

/**
 * Tuned on the sample sheet (2026-12-06): below 30 units² (a circle of radius 3) hatching a body reads as a grey
 * blob at 16 px, so smaller filled regions stay solid ink and smaller stroked rings stay outlines.
 */
export const DEFAULT_THRESHOLDS: ImportThresholds = { bodyArea: 30, dotRadius: 1.25 };

export interface ImportOptions {
    /** The style's width for a source stroke of 2. */
    lineWidth: number;
    hatch?: HatchOverride;
    thresholds?: ImportThresholds;
}

export interface SubpathInfo {
    /** Counts every subpath of every shape in document order, from 0. */
    index: number;
    element: string;
    closed: boolean;
    role: "body" | "line" | "fill" | "dot" | "hole" | "ignored";
    centroid: P;
    /** In the 24 box; a closed ring does not repeat its first point. */
    pts: P[];
}

export interface ImportResult {
    art: Art;
    subpaths: SubpathInfo[];
}

/** Points closer than this are the same point. */
const SAME_POINT = 1e-9;
/**
 * An open subpath whose end is this close to its start (box units) is closed: pack sources end loops a few
 * thousandths short (Lucide `settings`, Tabler `heart`), a gap no round-capped stroke shows.
 */
const RETURNS = 0.05;
/** Filled area below this is none. */
const NO_AREA = 1e-6;

/** A filled region, with source indices counted over the whole icon. */
interface RegionItem {
    key: number;
    shape: Shape;
    outer: P[];
    holes: P[][];
    area: number;
    sources: number[];
}

/** A stroked closed subpath: a body or a closed line. */
interface Candidate {
    index: number;
    ring: P[];
    area: number;
    w: number;
}

/** Within `eps` of each other (Euclidean distance, compared squared). */
const near = (a: P, b: P, eps: number): boolean => {
    const dx = a[0] - b[0],
        dy = a[1] - b[1];
    return dx * dx + dy * dy <= eps * eps;
};

/** The points as a closed ring: without a final point within `eps` of the first. */
function ringOf(pts: readonly P[], eps: number): P[] {
    const first = pts[0],
        last = pts[pts.length - 1];
    return pts.length > 1 && first && last && near(first, last, eps)
        ? pts.slice(0, -1)
        : pts.map((p): P => [p[0], p[1]]);
}

/** True when an open subpath ends where it starts: drawn, it is a closed loop. */
function returnsToStart(sp: Subpath): boolean {
    const first = sp.pts[0],
        last = sp.pts[sp.pts.length - 1];
    return (
        sp.pts.length > 2 && first !== undefined && last !== undefined && near(first, last, RETURNS)
    );
}

const regionArea = (g: FilledRegion): number =>
    Math.abs(signedArea(g.outer)) - g.holes.reduce((s, h) => s + Math.abs(signedArea(h)), 0);

/** A stroked subpath as drawn: closed when it has `Z` or ends where it starts, and its points (a ring if closed). */
function strokeOutline(sp: Subpath): { closed: boolean; pts: P[] } {
    if (sp.closed) return { closed: true, pts: ringOf(sp.pts, SAME_POINT) };
    if (returnsToStart(sp)) return { closed: true, pts: ringOf(sp.pts, RETURNS) };
    return { closed: false, pts: sp.pts.map((p): P => [p[0], p[1]]) };
}

export function importSvg(svgText: string, opts: ImportOptions): ImportResult {
    const thresholds = opts.thresholds ?? DEFAULT_THRESHOLDS;
    const shapes = collectShapes(svgText);
    const infos: SubpathInfo[] = [];
    const dots: { key: number; dot: Dot }[] = [];
    const lines: { key: number; line: Line }[] = [];
    const regions: RegionItem[] = [];
    const candidates: Candidate[] = [];
    let fillVertices = 0;

    const info = (i: number): SubpathInfo => infos[i]!;

    /**
     * One stroked subpath: a line, a dot, a body candidate or nothing. `asLine`: a closed subpath is a closed line,
     * never a candidate, and only `Z` closes it.
     */
    const stroke = (
        i: number,
        sp: Subpath,
        shape: SourceShape,
        w: number,
        asLine = false,
    ): void => {
        const si = info(i);
        const outline = asLine
            ? { closed: sp.closed, pts: sp.closed ? ringOf(sp.pts, SAME_POINT) : sp.pts }
            : strokeOutline(sp);
        si.closed = outline.closed;
        si.pts = outline.pts;
        si.centroid = centroid(si.pts);
        if (!sp.drawn) return;
        const first = sp.pts[0];
        if (first === undefined) return;
        if (sp.pts.every((p) => near(p, first, SAME_POINT))) {
            if (shape.paint.lineCap !== "butt") {
                dots.push({ key: i, dot: [first[0], first[1], w / 2] });
                si.role = "dot";
            }
            return;
        }
        if (!outline.closed || asLine) {
            const line: Line = { pts: si.pts, w };
            if (outline.closed) line.closed = true;
            lines.push({ key: i, line });
            si.role = "line";
            return;
        }
        candidates.push({ index: i, ring: si.pts, area: Math.abs(signedArea(si.pts)), w });
    };

    for (const shape of shapes) {
        const base = infos.length;
        const { paint } = shape;
        const w = (paint.strokeWidth / 2) * opts.lineWidth;
        shape.subpaths.forEach((sp, k) => {
            const { closed, pts } = strokeOutline(sp);
            infos.push({
                index: base + k,
                element: shape.element,
                closed,
                role: "ignored",
                centroid: centroid(pts),
                pts,
            });
        });

        if (shape.circle && shape.circle.r <= thresholds.dotRadius) {
            const { cx, cy, r } = shape.circle;
            dots.push({ key: base, dot: [cx, cy, paint.fill ? r : r + w / 2] });
            for (let k = 0; k < shape.subpaths.length; k++) info(base + k).role = "dot";
            continue;
        }

        const strokeAll = (): void => {
            if (paint.stroke) shape.subpaths.forEach((sp, k) => stroke(base + k, sp, shape, w));
        };
        if (!paint.fill) {
            strokeAll();
            continue;
        }

        // exact: any distinct vertex can carry filled area
        const rings = shape.subpaths.map((sp) => ringOf(sp.pts, 0));
        const filled = resolveFill(rings, paint.fillRule, MAX_FILL_VERTICES - fillVertices);
        for (const g of filled)
            fillVertices += g.outer.length + g.holes.reduce((s, h) => s + h.length, 0);
        const areas = filled.map(regionArea);
        if (areas.reduce((s, a) => s + a, 0) < NO_AREA) {
            strokeAll();
            continue;
        }

        filled.forEach((g, n) => {
            const sources = g.outerSources.map((s) => base + s);
            regions.push({
                key: sources[0] ?? base,
                shape: g.holes.length ? [g.outer, ...g.holes] : g.outer,
                outer: g.outer,
                holes: g.holes,
                area: areas[n]!,
                sources,
            });
        });
        for (let k = 0; k < rings.length; k++) {
            const si = info(base + k);
            si.closed = true;
            si.pts = rings[k]!;
            si.centroid = centroid(si.pts);
            if (filled.some((g) => g.outerSources.includes(k))) si.role = "fill";
            else if (filled.some((g) => g.holeSources.includes(k))) si.role = "hole";
        }
        // a stroked subpath that adds no filled area of its own is drawn by its stroke, as a line (the probe only
        // measures area: its regions are not drawn, so they spend no vertex budget)
        if (paint.stroke) {
            const strokeOnly = new Set<number>();
            shape.subpaths.forEach((sp, k) => {
                if (largestFilledArea([rings[k]!], paint.fillRule) >= NO_AREA) return;
                info(base + k).role = "ignored";
                stroke(base + k, sp, shape, w, true);
                strokeOnly.add(base + k);
            });
            for (const g of regions) g.sources = g.sources.filter((i) => !strokeOnly.has(i));
        }
    }

    // which regions and candidates are bodies
    const hatch = opts.hatch;
    const regionBody: boolean[] = [];
    const candidateBody: boolean[] = [];
    if (hatch === "none") {
        regions.forEach(() => regionBody.push(false));
        candidates.forEach(() => candidateBody.push(false));
    } else if (hatch === "all") {
        regions.forEach(() => regionBody.push(true));
        candidates.forEach(() => candidateBody.push(true));
    } else if (hatch !== undefined) {
        const eligible = new Set<number>(candidates.map((c) => c.index));
        for (const g of regions) for (const s of g.sources) eligible.add(s);
        for (const i of hatch)
            if (!eligible.has(i))
                throw new SvgError(
                    "bad-override",
                    i >= 0 && i < infos.length && Number.isInteger(i)
                        ? `hatch index ${i} is not a closed ring or filled region`
                        : `hatch index ${i} is out of range (0…${infos.length - 1})`,
                );
        const listed = new Set(hatch);
        for (const g of regions) regionBody.push(g.sources.some((s) => listed.has(s)));
        for (const c of candidates) candidateBody.push(listed.has(c.index));
    } else {
        const accepted: { outer: P[]; holes: P[][] }[] = [];
        for (const g of regions) {
            const body = g.area >= thresholds.bodyArea;
            regionBody.push(body);
            if (body) accepted.push({ outer: g.outer, holes: g.holes });
        }
        const order = candidates
            .map((_, n) => n)
            .sort((a, b) => {
                const d = candidates[b]!.area - candidates[a]!.area;
                return d !== 0 ? d : candidates[a]!.index - candidates[b]!.index;
            });
        for (const n of order) candidateBody[n] = false;
        for (const n of order) {
            const c = candidates[n]!;
            if (c.area < thresholds.bodyArea) continue;
            if (accepted.some((b) => ringInsideRegion(c.ring, b.outer, b.holes))) continue;
            candidateBody[n] = true;
            accepted.push({ outer: c.ring, holes: [] });
        }
    }

    const bodies: { key: number; shape: Shape; filled: boolean }[] = [];
    const fills: { key: number; shape: Shape }[] = [];
    regions.forEach((g, n) => {
        if (regionBody[n]) {
            bodies.push({ key: g.key, shape: g.shape, filled: true });
            for (const s of g.sources) info(s).role = "body";
        } else fills.push({ key: g.key, shape: g.shape });
    });
    candidates.forEach((c, n) => {
        const si = info(c.index);
        if (candidateBody[n]) {
            bodies.push({ key: c.index, shape: c.ring, filled: false });
            si.role = "body";
        } else {
            lines.push({ key: c.index, line: { pts: c.ring, w: c.w, closed: true } });
            si.role = "line";
        }
    });

    const sorted = <T extends { key: number }>(items: T[]): T[] =>
        [...items].sort((a, b) => a.key - b.key);
    const art: Art = {};
    if (bodies.length) {
        const list = sorted(bodies);
        art.bodies = list.map((b) => b.shape);
        // indices into the sorted bodies of those that came from a fill
        const filled = list.flatMap((b, n) => (b.filled ? [n] : []));
        if (filled.length) art.filled = filled;
    }
    if (fills.length) art.fills = sorted(fills).map((f) => f.shape);
    if (lines.length) art.lines = sorted(lines).map((l) => l.line);
    if (dots.length) art.dots = sorted(dots).map((d) => d.dot);
    return { art, subpaths: infos };
}
