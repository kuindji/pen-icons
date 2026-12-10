// The specimen sheets: light and dark proof boards (the sheets' fixed colours), each icon at 16, 24 and 48 px,
// with the compare drawing beside it when compare is on. Cells are kept by key and redrawn only when their
// drawings changed, so a reply costs one cell, not the grid.

import { type Drawing, type DrawnIcon, pickDrawing, reprefixIds } from "../../src/index.js";
import type { Drawn } from "./draw-job.js";
import type { IconRef } from "./sets.js";
import type { Theme } from "./state.js";
import { type BudgetLevel, worstLevel } from "./stats.js";

export const SHOWN_SIZES = [16, 24, 48];

export const BANDS = [
    { id: "light", label: "Light", bg: "#ffffff", ink: "#1c1c1c" },
    { id: "dark", label: "Dark", bg: "#17181b", ink: "#ececec" },
] as const;

const SVG_NS = "http://www.w3.org/2000/svg";

/** "Play all": every animated drawing plays; new ones start playing. */
let playingAll = false;
/** Where hovering (or keyboard focus) plays the animations inside: grid cells and the focus drawer's columns. */
const PLAY_HOSTS = ".cell, .focus-col";
const pointed = new Set<Element>();
const focused = new Set<Element>();

function playHost(host: Element): void {
    const on = playingAll || pointed.has(host) || focused.has(host);
    for (const svg of host.querySelectorAll("svg[data-pi-a]"))
        svg.toggleAttribute("data-pi-animate", on);
}

/** Turns "play all" on or off for every animated drawing on the page. */
export function setPlayAll(on: boolean): void {
    playingAll = on;
    for (const svg of document.querySelectorAll("svg[data-pi-a]")) {
        const host = svg.closest(PLAY_HOSTS);
        svg.toggleAttribute(
            "data-pi-animate",
            on || (host !== null && (pointed.has(host) || focused.has(host))),
        );
    }
}

/** Plays a cell's (or a drawer column's) animations while the pointer is over it or it has keyboard focus. */
export function wirePlayback(doc: Document): void {
    const hostOf = (t: EventTarget | null): Element | null =>
        t instanceof Element ? t.closest(PLAY_HOSTS) : null;
    const track = (set: Set<Element>, enter: string, leave: string): void => {
        doc.addEventListener(enter, (e) => {
            const host = hostOf(e.target);
            if (host === null || set.has(host)) return;
            set.add(host);
            playHost(host);
        });
        doc.addEventListener(leave, (e) => {
            const host = hostOf(e.target);
            const to = hostOf((e as PointerEvent | FocusEvent).relatedTarget);
            if (host === null || host === to) return;
            set.delete(host);
            playHost(host);
        });
    };
    track(pointed, "pointerover", "pointerout");
    track(focused, "focusin", "focusout");
}

/** Every copy of a drawing on the page gets its own id prefix from here. */
let serial = 0;

/**
 * `d` as an SVG element `px` wide, with ids no other copy on the page has. With the icon's `animation` and an
 * animated body, the element carries the animation's key and CSS, and plays while it has `data-pi-animate`.
 */
export function drawingSvg(
    d: Drawing | null,
    px: number,
    animation?: DrawnIcon["animation"],
): SVGSVGElement {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("width", String(px));
    svg.setAttribute("height", String(px));
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    if (d !== null) {
        serial += 1;
        // the core's own markup (numbers and validated ids), each copy re-prefixed
        const animated = animation !== undefined && d.animated !== undefined;
        const body = reprefixIds(animated ? (d.animated ?? "") : d.body, d.idPrefix, `g${serial}`);
        if (animated) {
            svg.setAttribute("data-pi-a", animation.key);
            if (playingAll) svg.setAttribute("data-pi-animate", "");
            svg.innerHTML = `<style>${animation.css}</style>${body}`;
        } else svg.innerHTML = body;
    }
    return svg;
}

export interface GridEmpty {
    title: string;
    detail?: string;
    actionLabel?: string;
    onAction?: () => void;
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
    /** Shown when `icons` is empty. */
    empty?: GridEmpty | null;
}

/** What a cell shows now, so an unchanged cell is left alone. */
interface Shown {
    main: Drawn | undefined;
    compare: Drawn | undefined | null;
    stale: boolean;
    compareStale: boolean;
    focused: boolean;
    packNote: string | null;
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
        box.append(
            drawingSvg(icon === null ? null : pickDrawing(icon, size), size, icon?.animation),
        );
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
        const meta = document.createElement("div");
        meta.className = "cell-meta";
        const name = document.createElement("span");
        name.className = "name";
        name.textContent = icon.name;
        meta.append(name);
        if (now.packNote !== null) {
            const pack = document.createElement("span");
            pack.className = "pack-tag";
            pack.textContent = now.packNote;
            meta.append(pack);
        }
        const pick = document.createElement("input");
        pick.type = "checkbox";
        pick.className = "pick";
        pick.setAttribute("aria-label", `Select ${icon.pack}/${icon.name}`);
        cell.append(pick, arts, meta);
    } else {
        if (before.main !== now.main)
            arts.querySelector(":scope > .art:not(.compare)")?.replaceWith(art(now.main, false));
        if (before.compare !== now.compare) {
            const old = arts.querySelector(":scope > .art.compare");
            if (now.compare === null) old?.remove();
            else if (old === null) arts.append(art(now.compare, true));
            else old.replaceWith(art(now.compare, true));
        }
        if (before.packNote !== now.packNote) {
            const meta = cell.querySelector<HTMLElement>(":scope > .cell-meta");
            if (meta !== null) {
                const oldTag = meta.querySelector(":scope > .pack-tag");
                if (now.packNote === null) oldTag?.remove();
                else if (oldTag !== null) oldTag.textContent = now.packNote;
                else {
                    const pack = document.createElement("span");
                    pack.className = "pack-tag";
                    pack.textContent = now.packNote;
                    meta.append(pack);
                }
            }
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

function sheetOf(root: HTMLElement, id: string): { sheet: HTMLElement; band: HTMLElement } {
    let sheet = root.querySelector<HTMLElement>(`:scope > .sheet.${id}`);
    if (sheet === null) {
        const spec = BANDS.find((b) => b.id === id);
        sheet = document.createElement("section");
        sheet.className = `sheet ${id}`;
        if (spec !== undefined) {
            sheet.style.background = spec.bg;
            sheet.style.color = spec.ink;
        }
        const head = document.createElement("div");
        head.className = "sheet-head";
        const title = document.createElement("span");
        title.className = "sheet-title";
        title.textContent = spec?.label ?? id;
        const sizes = document.createElement("span");
        sizes.className = "sheet-sizes";
        sizes.textContent = `${SHOWN_SIZES.join(", ")} px`;
        head.append(title, sizes);

        const bandEl = document.createElement("div");
        bandEl.className = `band ${id}`;
        sheet.append(head, bandEl);
        root.append(sheet);
    }
    const bandEl = sheet.querySelector<HTMLElement>(`:scope > .band.${id}`)!;
    return { sheet, band: bandEl };
}

function renderEmpty(root: HTMLElement, empty: GridEmpty | null): void {
    let box = root.querySelector<HTMLElement>(":scope > .empty-state");
    if (empty === null) {
        box?.remove();
        return;
    }
    if (box === null) {
        box = document.createElement("div");
        box.className = "empty-state";
        root.append(box);
    }
    const sig = `${empty.title}\0${empty.detail ?? ""}\0${empty.actionLabel ?? ""}`;
    if (box.dataset.sig === sig) return;
    box.dataset.sig = sig;
    box.replaceChildren();
    const h = document.createElement("p");
    h.className = "empty-title";
    h.textContent = empty.title;
    box.append(h);
    if (empty.detail) {
        const p = document.createElement("p");
        p.className = "empty-detail";
        p.textContent = empty.detail;
        box.append(p);
    }
    if (empty.actionLabel && empty.onAction) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "primary small-btn";
        btn.textContent = empty.actionLabel;
        btn.addEventListener("click", empty.onAction);
        box.append(btn);
    }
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
    if (icons.length === 0) {
        for (const b of BANDS) {
            const s = root.querySelector<HTMLElement>(`:scope > .sheet.${b.id}`);
            if (s !== null) s.hidden = true;
        }
        renderEmpty(root, extra.empty ?? { title: "No icons to show" });
        return;
    }
    renderEmpty(root, null);

    // show a quiet pack tag when a name repeats across packs or belongs to custom
    const nameCounts = new Map<string, number>();
    for (const icon of icons) nameCounts.set(icon.name, (nameCounts.get(icon.name) ?? 0) + 1);

    const latest = extra.latest ?? 0;
    const compare = extra.compare ?? null;
    const compareLatest = extra.compareLatest ?? 0;
    for (const b of BANDS) {
        const { sheet, band: el } = sheetOf(root, b.id);
        sheet.hidden = theme !== "both" && theme !== b.id;
        if (sheet.hidden) continue;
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
            const packNote =
                icon.pack === "custom" || (nameCounts.get(icon.name) ?? 0) > 1 ? icon.pack : null;
            const now: Shown = {
                main,
                compare: other,
                stale: main === undefined || main.id < latest,
                compareStale: other !== null && (other === undefined || other.id < compareLatest),
                focused: key === extra.focus,
                packNote,
            };
            const before = shown.get(cell);
            if (
                before === undefined ||
                before.main !== now.main ||
                before.compare !== now.compare ||
                before.packNote !== now.packNote
            )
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
