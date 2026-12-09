// The icon area: a light and a dark band (the sheets' colours), each icon at 16, 24 and 48 px. Cells are kept by
// key and redrawn only when their drawing changed, so a reply costs one cell, not the grid.

import { pickDrawing, reprefixIds } from "../../src/index.js";
import type { DrawReply } from "./draw-job.js";
import type { IconRef } from "./sets.js";
import type { Theme } from "./state.js";

/** A drawing reply (not `done`). */
export type Drawn = Exclude<DrawReply, { done: true }>;

export const SHOWN_SIZES = [16, 24, 48];

export const BANDS = [
    { id: "light", bg: "#ffffff", ink: "#1c1c1c" },
    { id: "dark", bg: "#17181b", ink: "#ececec" },
] as const;

const SVG_NS = "http://www.w3.org/2000/svg";

/** Every copy of a drawing on the page gets its own id prefix from here. */
let serial = 0;

/** What a cell shows now, so an unchanged cell is left alone. */
interface Shown {
    reply: Drawn | undefined;
    stale: boolean;
    focused: boolean;
}

const shown = new WeakMap<HTMLElement, Shown>();

function art(reply: Drawn | undefined): HTMLElement {
    const box = document.createElement("div");
    box.className = "art";
    for (const size of SHOWN_SIZES) {
        const svg = document.createElementNS(SVG_NS, "svg");
        svg.setAttribute("width", String(size));
        svg.setAttribute("height", String(size));
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("aria-hidden", "true");
        if (reply?.icon != null) {
            const d = pickDrawing(reply.icon, size);
            serial += 1;
            // the core's own markup; each copy its own ids, so no two on the page repeat
            svg.innerHTML = reprefixIds(d.body, d.idPrefix, `g${serial}`);
        }
        box.append(svg);
    }
    return box;
}

function fillCell(cell: HTMLElement, icon: IconRef, now: Shown): void {
    cell.replaceChildren();
    cell.classList.toggle("stale", now.stale);
    cell.classList.toggle("focused", now.focused);
    const error = now.reply?.error ?? null;
    cell.classList.toggle("failed", error !== null);
    if (error !== null) {
        const p = document.createElement("p");
        p.className = "error";
        p.textContent = error;
        cell.append(p);
    } else cell.append(art(now.reply));
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = icon.pack === "custom" ? `custom/${icon.name}` : icon.name;
    cell.append(name);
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
 * Shows `icons` in the bands `theme` asks for. A cell whose drawing is older than job `latest` is dimmed (still
 * drawing); an error shows its message; `focus` marks a cell.
 */
export function renderGrid(
    root: HTMLElement,
    icons: IconRef[],
    drawings: Map<string, Drawn>,
    theme: Theme,
    latest = 0,
    focus: string | null = null,
): void {
    for (const b of BANDS) {
        const el = band(root, b.id);
        el.hidden = theme !== "both" && theme !== b.id;
        if (el.hidden) continue;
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
            }
            const reply = drawings.get(key);
            const now: Shown = {
                reply,
                stale: reply === undefined || reply.id < latest,
                focused: key === focus,
            };
            const before = shown.get(cell);
            if (
                before === undefined ||
                before.reply !== now.reply ||
                before.stale !== now.stale ||
                before.focused !== now.focused
            ) {
                if (before?.reply !== now.reply || before === undefined) fillCell(cell, icon, now);
                else {
                    cell.classList.toggle("stale", now.stale);
                    cell.classList.toggle("focused", now.focused);
                }
                shown.set(cell, now);
            }
            cells.push(cell);
        }
        // in order; replaceChildren keeps the reused cells' contents
        el.replaceChildren(...cells);
    }
}
