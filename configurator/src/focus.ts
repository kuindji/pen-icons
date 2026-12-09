// The focused icon, enlarged: at 192 px (its largest drawing) and each sized drawing scaled up, main and compare
// side by side, with each drawing's markup and work against the budgets.

import { type Drawing, type DrawnIcon, MARKUP_BUDGET, WORK_BUDGET } from "../../src/index.js";
import type { Drawn } from "./draw-job.js";
import { BANDS, drawingSvg } from "./grid.js";
import { budgetLevel } from "./stats.js";

const BIG = 192;
/** Each sized drawing is shown at least this large (larger sizes at their own size). */
const SCALED = 72;

/** The drawing made for the largest size (the only one when unsized). */
function largest(icon: DrawnIcon): Drawing | null {
    let best: Drawing | null = null;
    for (const d of icon.drawings) if (best === null || (d.size ?? 0) > (best.size ?? 0)) best = d;
    return best;
}

const make = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props: Partial<HTMLElementTagNameMap[K]> = {},
): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), props);

const number = (n: number): string => n.toLocaleString("en-US");

function swatch(band: (typeof BANDS)[number], child: Element): HTMLElement {
    const box = make("div", { className: "swatch" });
    box.style.background = band.bg;
    box.style.color = band.ink;
    box.append(child);
    return box;
}

function figures(value: number | undefined, budget: number, what: string): HTMLElement {
    const span = make("span", { className: "figure" });
    if (value === undefined) {
        span.textContent = `${what} —`;
        return span;
    }
    span.classList.add(`level-${budgetLevel(value, budget)}`);
    span.textContent = `${what} ${number(value)} / ${number(budget)}`;
    return span;
}

/** One column: the title, the drawings (or the error) and their numbers. */
/** Saves one drawing as its SVG file. */
export type SaveSvg = (icon: DrawnIcon, size: number | undefined) => void;

function column(
    title: string,
    reply: Drawn | undefined,
    stale: boolean,
    saveSvg: SaveSvg | null,
): HTMLElement {
    const col = make("section", { className: stale ? "focus-col stale" : "focus-col" });
    col.append(make("h3", { textContent: title }));
    if (reply === undefined) {
        col.append(make("p", { className: "muted", textContent: "drawing…" }));
        return col;
    }
    const icon = reply.icon;
    if (icon !== null) {
        const [light] = BANDS;
        col.append(swatch(light, drawingSvg(largest(icon), BIG)));
    } else col.append(make("p", { className: "error", textContent: reply.error ?? "" }));
    // one row per drawing (or per size the work was counted for when drawing failed)
    const count = Math.max(icon?.drawings.length ?? 0, reply.work.length);
    const table = make("div", { className: "drawings" });
    for (let i = 0; i < count; i++) {
        const d = icon?.drawings[i];
        const row = make("div", { className: "drawing" });
        if (d !== undefined)
            for (const band of BANDS)
                row.append(swatch(band, drawingSvg(d, Math.max(SCALED, d.size ?? 0))));
        const facts = make("div", { className: "facts" });
        facts.append(
            make("strong", {
                textContent:
                    d === undefined
                        ? `drawing ${i + 1}`
                        : d.size === undefined
                          ? "unsized"
                          : `drawn for ${d.size} px`,
            }),
            figures(reply.markup[i], MARKUP_BUDGET, "markup"),
            figures(reply.work[i], WORK_BUDGET, "work"),
        );
        if (d !== undefined && icon !== null && saveSvg !== null) {
            const button = make("button", {
                type: "button",
                textContent: "SVG",
                className: "save-svg",
            });
            button.title = "Download this drawing as the SVG file generate writes";
            button.addEventListener("click", () => saveSvg(icon, d.size));
            facts.append(button);
        }
        row.append(facts);
        table.append(row);
    }
    col.append(table);
    return col;
}

export interface FocusView {
    key: string;
    main: Drawn | undefined;
    mainStale: boolean;
    /** Null when compare is off. */
    compare: { label: string; reply: Drawn | undefined; stale: boolean } | null;
}

/** A column as built: what it shows, so an unchanged column is kept (only its dimming follows). */
interface Built {
    title: string;
    reply: Drawn | undefined;
    el: HTMLElement;
}

interface Shown {
    key: string;
    head: HTMLElement;
    cols: HTMLElement;
    main: Built;
    compare: Built | null;
}

const shown = new WeakMap<HTMLElement, Shown>();

/** The column for `title` and `reply`: `old` when it shows exactly that, else a new one. */
function columnFor(
    old: Built | null | undefined,
    title: string,
    reply: Drawn | undefined,
    stale: boolean,
    saveSvg: SaveSvg | null = null,
): Built {
    const built =
        old != null && old.title === title && old.reply === reply
            ? old
            : { title, reply, el: column(title, reply, stale, saveSvg) };
    built.el.classList.toggle("stale", stale);
    return built;
}

/**
 * Shows `view` in `root` (hidden when null); `close` is called by the close button. A column whose drawing did
 * not change is kept, so a new main drawing does not rebuild the compare column's SVGs.
 */
export function renderFocus(
    root: HTMLElement,
    view: FocusView | null,
    close: () => void,
    saveSvg: SaveSvg | null = null,
): void {
    root.hidden = view === null;
    if (view === null) {
        if (shown.has(root)) root.replaceChildren();
        shown.delete(root);
        return;
    }
    let now = shown.get(root);
    if (now === undefined || now.key !== view.key) {
        const head = make("header");
        const button = make("button", { type: "button", textContent: "close", className: "close" });
        button.addEventListener("click", close);
        head.append(make("h2", { textContent: view.key }), button);
        now = {
            key: view.key,
            head,
            cols: make("div", { className: "focus-cols" }),
            main: columnFor(null, "This style", view.main, view.mainStale, saveSvg),
            compare: null,
        };
        root.replaceChildren(now.head, now.cols);
    }
    now.main = columnFor(now.main, "This style", view.main, view.mainStale, saveSvg);
    now.compare =
        view.compare === null
            ? null
            : columnFor(now.compare, view.compare.label, view.compare.reply, view.compare.stale);
    const els = now.compare === null ? [now.main.el] : [now.main.el, now.compare.el];
    if (els.some((el, i) => now.cols.children[i] !== el) || now.cols.children.length !== els.length)
        now.cols.replaceChildren(...els);
    shown.set(root, now);
}
