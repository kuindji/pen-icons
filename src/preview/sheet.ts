// The preview contact sheet: every icon's source, its drawings at several pixel sizes on a light and a dark band,
// and optionally its imported subpaths with their indices (core: one self-contained HTML document).

import { utf8ToBase64 } from "../base64.js";
import {
    type Drawing,
    type DrawnIcon,
    type DrawRequest,
    drawIcon,
    importOptionsFor,
    pickDrawing,
    reprefixIds,
} from "../draw.js";
import type { P } from "../geom/types.js";
import { SvgError } from "../svg/errors.js";
import { importSvg, type SubpathInfo } from "../svg/import.js";

export interface PreviewItem {
    pack: string;
    /** Empty for a row that reports a whole pack's failure. */
    name: string;
    /** The source SVG text; null when it could not be read. */
    source: string | null;
    /** Drawn without sizes. */
    base: DrawnIcon | null;
    /** Drawn with the config's sizes; null when the config has none. */
    sized: DrawnIcon | null;
    subpaths: SubpathInfo[];
    /** Why the icon fails as configured (what `generate` would report); null when it draws. */
    error: string | null;
    /**
     * Why the drawing without sizes failed when the configured sizes drew: shown in the row, not a failure, since
     * `generate` never draws it.
     */
    baseError?: string | null;
}

export const PREVIEW_SIZES: readonly number[] = [16, 20, 24, 32];

const WEBSITE = "https://pen-icons.bearingkind.com";

/** Pixel size of the index panel; the 24 box is drawn ×4. */
const PANEL = 96;
const PANEL_SCALE = PANEL / 24;

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** A row with no drawings: a source that could not be read, or a whole pack's failure (empty `name`). */
export function failedPreviewItem(pack: string, name: string, error: string): PreviewItem {
    return {
        pack,
        name,
        source: null,
        base: null,
        sized: null,
        subpaths: [],
        error,
        baseError: null,
    };
}

/**
 * The preview item for one icon: its subpaths, and its drawings without and (when `req` has sizes) with sizes, each
 * drawn on its own so one failing does not hide the other.
 */
export function previewItem(req: DrawRequest): PreviewItem {
    const item: PreviewItem = {
        pack: req.pack,
        name: req.name,
        source: req.svg,
        base: null,
        sized: null,
        subpaths: [],
        error: null,
        baseError: null,
    };
    try {
        item.subpaths = importSvg(req.svg, importOptionsFor(req)).subpaths;
    } catch (e) {
        item.error = describe(e);
        // a bad override index: show the indices without the override, so the right one can be picked
        if (e instanceof SvgError && e.code === "bad-override" && req.hatch !== undefined) {
            const { hatch: _, ...plain } = req;
            try {
                item.subpaths = importSvg(req.svg, importOptionsFor(plain)).subpaths;
            } catch {
                // the error above stands
            }
        }
        return item;
    }
    const { sizes, ...unsized } = req;
    let baseError: string | null = null;
    try {
        item.base = drawIcon(unsized);
    } catch (e) {
        baseError = describe(e);
    }
    if (sizes === undefined) item.error = baseError;
    else {
        try {
            item.sized = drawIcon(req);
            item.baseError = baseError;
        } catch (e) {
            item.error = describe(e);
        }
    }
    return item;
}

const ESCAPES: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
};
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);

const f = (n: number): string => (Math.round(n * 100) / 100).toString();

type Band = "light" | "dark";
type Kind = "base" | "sized";

/**
 * A row's drawings, each distinct body defined once (`<g id="r<row>-d<n>">`, its ids moved under that prefix) and
 * shown by `<use>` wherever it appears: a whole pack's sheet stays small enough for a browser (owner, 2026-12-06).
 */
class RowDrawings {
    readonly defs: string[] = [];
    private readonly ids = new Map<string, string>();

    constructor(private readonly row: number) {}

    /** The id of the group holding `d`'s body, defined on first use; equal bodies share one. */
    ref(d: Drawing): string {
        // the same body under any prefix is the same drawing ("#" never occurs in a prefix)
        const key = reprefixIds(d.body, d.idPrefix, "#");
        let id = this.ids.get(key);
        if (id === undefined) {
            id = `r${this.row}-d${this.ids.size}`;
            this.ids.set(key, id);
            this.defs.push(`<g id="${id}">${reprefixIds(d.body, d.idPrefix, id)}</g>`);
        }
        return id;
    }

    /** The hidden `<svg>` defining every group used; empty when none is. */
    html(): string {
        return this.defs.length === 0
            ? ""
            : `<svg class="defs" width="0" height="0" aria-hidden="true"><defs>${this.defs.join("")}</defs></svg>`;
    }
}

function drawingsHtml(drawings: RowDrawings, band: Band, kind: Kind, icon: DrawnIcon): string {
    return PREVIEW_SIZES.map((size) => {
        const id = drawings.ref(pickDrawing(icon, size));
        return `<svg data-drawing="${band}-${kind}-${size}" width="${size}" height="${size}" viewBox="0 0 24 24"><use href="#${id}"/></svg>`;
    }).join("");
}

function bandHtml(drawings: RowDrawings, band: Band, item: PreviewItem): string {
    const groups: string[] = [];
    if (item.base)
        groups.push(`<div class="set">${drawingsHtml(drawings, band, "base", item.base)}</div>`);
    if (item.sized)
        groups.push(
            `<div class="set sized">${drawingsHtml(drawings, band, "sized", item.sized)}</div>`,
        );
    return `<div class="band ${band}">${groups.join("")}</div>`;
}

/** A label's box in panel px: labels closer than this on both axes overlap. */
const LABEL_W = 12;
const LABEL_H = 10;
const CLEAR_SLACK = 1e-6;

/**
 * Where the label for a point at (x, y) goes, kept whole inside the panel: there when no earlier label is in the way,
 * else the free place nearest to it among those right beside an earlier label (above, below, left or right of it), so
 * labels of concentric shapes, whose centroids differ by a hair, stack without gaps. Records the place in `placed`.
 */
function labelAt(x: number, y: number, placed: P[]): P {
    const clampX = (v: number): number => Math.min(PANEL - LABEL_W / 2, Math.max(LABEL_W / 2, v));
    const clampY = (v: number): number => Math.min(PANEL - LABEL_H / 2, Math.max(LABEL_H / 2, v));
    const inside = (p: P): boolean =>
        p[0] >= LABEL_W / 2 &&
        p[0] <= PANEL - LABEL_W / 2 &&
        p[1] >= LABEL_H / 2 &&
        p[1] <= PANEL - LABEL_H / 2;
    // a hair of slack: a place one label from another must count as clear despite rounding in the subtraction
    const free = (p: P): boolean =>
        placed.every(
            (q) =>
                Math.abs(q[0] - p[0]) >= LABEL_W - CLEAR_SLACK ||
                Math.abs(q[1] - p[1]) >= LABEL_H - CLEAR_SLACK,
        );
    // on the grid the label is written on (f's hundredths), so whole-label steps stay whole once written
    const want: P = [Math.round(clampX(x) * 100) / 100, Math.round(clampY(y) * 100) / 100];
    let at = want;
    if (!free(want)) {
        let best = Infinity;
        for (const q of placed)
            for (const c of [
                [want[0], q[1] - LABEL_H],
                [want[0], q[1] + LABEL_H],
                [q[0] - LABEL_W, q[1]],
                [q[0] + LABEL_W, q[1]],
            ] satisfies P[]) {
                if (!inside(c) || !free(c)) continue;
                const dx = c[0] - want[0],
                    dy = c[1] - want[1];
                // strictly nearer: ties keep the earlier candidate
                if (dx * dx + dy * dy < best) {
                    best = dx * dx + dy * dy;
                    at = c;
                }
            }
    }
    placed.push(at);
    return at;
}

function indicesHtml(subpaths: readonly SubpathInfo[]): string {
    const parts: string[] = [];
    for (const s of subpaths) {
        const pts = s.closed && s.pts.length > 0 ? [...s.pts, s.pts[0]!] : s.pts;
        const points = pts.map((p) => `${f(p[0] * PANEL_SCALE)},${f(p[1] * PANEL_SCALE)}`);
        parts.push(`<polyline class="r-${s.role}" points="${points.join(" ")}"/>`);
    }
    const placed: P[] = [];
    for (const s of subpaths) {
        const [x, y] = labelAt(s.centroid[0] * PANEL_SCALE, s.centroid[1] * PANEL_SCALE, placed);
        parts.push(`<text x="${f(x)}" y="${f(y)}" class="r-${s.role}">${s.index}</text>`);
    }
    return `<svg class="idx" width="${PANEL}" height="${PANEL}" viewBox="0 0 ${PANEL} ${PANEL}">${parts.join("")}</svg>`;
}

function rowHtml(row: number, item: PreviewItem, indices: boolean): string {
    const key = item.name === "" ? item.pack : `${item.pack}/${item.name}`;
    const source =
        item.source === null
            ? `<div class="src"></div>`
            : `<div class="src"><img alt="" width="24" height="24" src="data:image/svg+xml;base64,${utf8ToBase64(item.source)}"></div>`;
    const parts = [`<div class="name">${esc(key)}</div>`, source];
    if (item.base || item.sized) {
        const drawings = new RowDrawings(row);
        const bands = [bandHtml(drawings, "light", item), bandHtml(drawings, "dark", item)];
        parts.push(drawings.html(), ...bands);
    }
    if (indices && item.subpaths.length > 0) parts.push(indicesHtml(item.subpaths));
    if (item.error !== null) parts.push(`<p class="error">${esc(item.error)}</p>`);
    if (typeof item.baseError === "string")
        parts.push(`<p class="note">Without sizes: ${esc(item.baseError)}</p>`);
    return `<section class="row" data-icon="${esc(key)}">${parts.join("")}</section>`;
}

const ROLES = ["body", "fill", "hole", "line", "dot", "ignored"] as const;

const STYLE = `
:root { color-scheme: light; font: 13px/1.4 system-ui, sans-serif; color: #1d1d1b; background: #ffffff; }
body { margin: 16px; }
header h1 { font-size: 18px; margin: 0 0 4px; }
header p { margin: 0 0 12px; color: #5c5c58; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 6px 0; border-top: 1px solid #e4e3dd; }
.name { width: 180px; overflow-wrap: anywhere; font-family: ui-monospace, monospace; }
.src { width: 24px; height: 24px; }
.band { display: flex; gap: 16px; padding: 8px 12px; border-radius: 6px; }
.band.light { background: #fafaf7; color: #1d1d1b; }
.band.dark { background: #1b1c1e; color: #ecebe6; }
.set { display: flex; align-items: flex-end; gap: 10px; }
.set.sized { padding-left: 16px; border-left: 1px dashed currentColor; }
.defs { position: absolute; width: 0; height: 0; overflow: hidden; }
.idx { background: #fafaf7; border: 1px solid #e4e3dd; }
.idx polyline { fill: none; stroke-width: 1; }
.idx text { font: 9px ui-monospace, monospace; text-anchor: middle; dominant-baseline: central; stroke: #fafaf7; stroke-width: 2px; paint-order: stroke; }
.error, .note { flex-basis: 100%; margin: 0; white-space: pre-wrap; }
.error { color: #b3261e; }
.note { color: #8a5a00; }
.key { padding: 0 4px; }
.r-body { stroke: #1f6feb; fill: #1f6feb; color: #1f6feb; }
.r-fill { stroke: #8250df; fill: #8250df; color: #8250df; }
.r-hole { stroke: #bf8700; fill: #bf8700; color: #bf8700; }
.r-line { stroke: #1a7f37; fill: #1a7f37; color: #1a7f37; }
.r-dot { stroke: #cf222e; fill: #cf222e; color: #cf222e; }
.r-ignored { stroke: #8c8c86; fill: #8c8c86; color: #8c8c86; }
`;

/** The sheet's opening, up to the first row. `sized`: rows carry drawings made for configured sizes. */
export function previewHead(opts: { title: string; indices: boolean; sized: boolean }): string {
    const sizes = PREVIEW_SIZES.join(", ");
    const legend = opts.indices
        ? ` Index roles: ${ROLES.map((r) => `<span class="key r-${r}">${r}</span>`).join("")}.`
        : "";
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(opts.title)}</title>
<style>${STYLE}</style>
</head>
<body>
<header>
<h1>${esc(opts.title)}</h1>
<p>Drawn by <a href="${WEBSITE}">Pen Icons</a>. Each row: the source at 24 px, then the drawing at ${sizes} px${opts.sized ? ", then the drawing made for each configured size (right of the dashed line)" : ""}, on a light and a dark band.${legend}</p>
</header>
`;
}

/** Row `row` of the sheet (rows are numbered from 0, so each copy of a drawing gets its own ids), with a newline. */
export function previewRow(row: number, item: PreviewItem, indices: boolean): string {
    return `${rowHtml(row, item, indices)}\n`;
}

export const PREVIEW_TAIL = "</body>\n</html>\n";

/**
 * One self-contained HTML document: no scripts, nothing loaded but `data:` images. A sheet of whole packs can be too
 * long for one string: write `previewHead`, each `previewRow` and `PREVIEW_TAIL` in turn instead.
 */
export function previewHtml(
    items: readonly PreviewItem[],
    opts: { title: string; indices: boolean },
): string {
    const sized = items.some((i) => i.sized !== null);
    return (
        previewHead({ ...opts, sized }) +
        items.map((item, i) => previewRow(i, item, opts.indices)).join("") +
        PREVIEW_TAIL
    );
}
