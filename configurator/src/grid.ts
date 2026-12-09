// The icon area: a light and a dark band (the sheets' colours), each icon at 16, 24 and 48 px, with the compare
// drawing beside it when compare is on. Cells are kept by key and redrawn only when their drawings changed, so a
// reply costs one cell, not the grid.

import { type Drawing, pickDrawing, reprefixIds } from "../../src/index.js";
import type { Drawn } from "./draw-job.js";
import type { IconRef } from "./sets.js";
import type { Theme } from "./state.js";
import { type BudgetLevel, worstLevel } from "./stats.js";

export const SHOWN_SIZES = [16, 24, 48];

export const BANDS = [
    { id: "light", bg: "#ffffff", ink: "#1c1c1c" },
    { id: "dark", bg: "#17181b", ink: "#ececec" },
] as const;

const SVG_NS = "http://www.w3.org/2000/svg";

/** Every copy of a drawing on the page gets its own id prefix from here. */
let serial = 0;

/** `d` as an SVG element `px` wide, with ids no other copy on the page has. */
export function drawingSvg(d: Drawing | null, px: number): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("width", String(px));
    svg.setAttribute("height", String(px));
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    if (d !== null) {
        serial += 1;
        // the core's own markup (numbers and validated ids), each copy re-prefixed
        svg.innerHTML = reprefixIds(d.body, d.idPrefix, `g${serial}`);
    }
    return svg;
}

export interface GridExtra {
    /** The main channel's latest job: older drawings are dimmed (still drawing). */
    latest?: number;
    focus?: string | null;
    /** The compare column's drawings; null when compare is off. */
    compare?: Map<string, Drawn> | null;
    compareLatest?: number;
    /** Whether an icon is in the selection; null when it cannot be selected (custom icons without a folder). */
    picked?: (icon: IconRef) => boolean | null;
}

/** What a cell shows now, so an unchanged cell is left alone. */
interface Shown {
    main: Drawn | undefined;
    compare: Drawn | undefined | null;
    stale: boolean;
    compareStale: boolean;
    focused: boolean;
}

const shown = new WeakMap<HTMLElement, Shown>();

function art(reply: Drawn | undefined, compare: boolean): HTMLElement {
    const box = document.createElement("div");
    box.className = compare ? "art compare" : "art";
    if (reply?.error != null) {
        const p = document.createElement("p");
        p.className = "error";
        p.textContent = reply.error;
        box.append(p);
        return box;
    }
    const icon = reply?.icon ?? null;
    for (const size of SHOWN_SIZES)
        box.append(drawingSvg(icon === null ? null : pickDrawing(icon, size), size));
    return box;
}

const LEVELS: readonly BudgetLevel[] = ["ok", "high", "over"];

/** The worse level of the cell's two drawings. */
function cellLevel(now: Shown): BudgetLevel {
    const levels = [now.main, now.compare].map((r) =>
        r == null ? 0 : LEVELS.indexOf(worstLevel(r)),
    );
    return LEVELS[Math.max(...levels)] ?? "ok";
}

/**
 * Brings the cell from `before` to `now`, replacing only the drawing whose reply changed: a new main drawing
 * leaves the compare column's SVGs alone, and the other way round.
 */
function fillCell(cell: HTMLElement, icon: IconRef, before: Shown | undefined, now: Shown): void {
    let arts = cell.querySelector<HTMLElement>(":scope > .arts");
    if (before === undefined || arts === null) {
        cell.replaceChildren();
        arts = document.createElement("div");
        arts.className = "arts";
        arts.append(art(now.main, false));
        if (now.compare !== null) arts.append(art(now.compare, true));
        const name = document.createElement("span");
        name.className = "name";
        name.textContent = icon.pack === "custom" ? `custom/${icon.name}` : icon.name;
        const pick = document.createElement("input");
        pick.type = "checkbox";
        pick.className = "pick";
        pick.setAttribute("aria-label", `select ${icon.pack}/${icon.name}`);
        cell.append(pick, arts, name);
    } else {
        if (before.main !== now.main)
            arts.querySelector(":scope > .art:not(.compare)")?.replaceWith(art(now.main, false));
        if (before.compare !== now.compare) {
            const old = arts.querySelector(":scope > .art.compare");
            if (now.compare === null) old?.remove();
            else if (old === null) arts.append(art(now.compare, true));
            else old.replaceWith(art(now.compare, true));
        }
    }
    const level = cellLevel(now);
    cell.classList.toggle("level-high", level === "high");
    cell.classList.toggle("level-over", level === "over");
    cell.classList.toggle("failed", now.main?.error != null);
}

function marks(cell: HTMLElement, now: Shown, picked: boolean | null): void {
    const pick = cell.querySelector<HTMLInputElement>(":scope > .pick");
    if (pick !== null) {
        pick.hidden = picked === null;
        pick.checked = picked === true;
    }
    cell.classList.toggle("picked", picked === true);
    cell.classList.toggle("stale", now.stale);
    cell.classList.toggle("compare-stale", now.compareStale);
    cell.classList.toggle("focused", now.focused);
}

function band(root: HTMLElement, id: string): HTMLElement {
    let el = root.querySelector<HTMLElement>(`:scope > .band.${id}`);
    if (el === null) {
        const spec = BANDS.find((b) => b.id === id);
        el = document.createElement("div");
        el.className = `band ${id}`;
        if (spec !== undefined) {
            el.style.background = spec.bg;
            el.style.color = spec.ink;
        }
        root.append(el);
    }
    return el;
}

/**
 * Shows `icons` in the bands `theme` asks for. A cell whose drawing is older than its channel's latest job is
 * dimmed (still drawing); an error shows its message; a drawing near or over a budget marks the cell.
 */
export function renderGrid(
    root: HTMLElement,
    icons: IconRef[],
    drawings: Map<string, Drawn>,
    theme: Theme,
    extra: GridExtra = {},
): void {
    const latest = extra.latest ?? 0;
    const compare = extra.compare ?? null;
    const compareLatest = extra.compareLatest ?? 0;
    for (const b of BANDS) {
        const el = band(root, b.id);
        el.hidden = theme !== "both" && theme !== b.id;
        if (el.hidden) continue;
        el.classList.toggle("comparing", compare !== null);
        const old = new Map<string, HTMLElement>();
        for (const c of el.querySelectorAll<HTMLElement>(":scope > .cell"))
            if (c.dataset.key !== undefined) old.set(c.dataset.key, c);
        const cells: HTMLElement[] = [];
        for (const icon of icons) {
            const key = `${icon.pack}/${icon.name}`;
            let cell = old.get(key);
            old.delete(key);
            if (cell === undefined) {
                cell = document.createElement("div");
                cell.className = "cell";
                cell.dataset.key = key;
                cell.title = key;
                cell.tabIndex = 0;
            }
            const main = drawings.get(key);
            const other = compare === null ? null : compare.get(key);
            const now: Shown = {
                main,
                compare: other,
                stale: main === undefined || main.id < latest,
                compareStale: other !== null && (other === undefined || other.id < compareLatest),
                focused: key === extra.focus,
            };
            const before = shown.get(cell);
            if (before === undefined || before.main !== now.main || before.compare !== now.compare)
                fillCell(cell, icon, before, now);
            marks(cell, now, extra.picked?.(icon) ?? null);
            shown.set(cell, now);
            cells.push(cell);
        }
        // in order; replaceChildren keeps the reused cells' contents. Unchanged, nothing moves: moving a cell would take
        // keyboard focus off it (or its checkbox) while drawings come in
        const same =
            el.children.length === cells.length && cells.every((c, i) => el.children[i] === c);
        if (!same) el.replaceChildren(...cells);
    }
}
