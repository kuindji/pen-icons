// The focused icon, enlarged: at 192 px (its largest drawing) and each sized drawing scaled up, main and compare
// side by side, with each drawing's markup and work against the budgets.

import { MARKUP_BUDGET, pickDrawing, WORK_BUDGET } from "../../src/index.js";
import type { Drawn } from "./draw-job.js";
import { BANDS, drawingSvg } from "./grid.js";
import { budgetLevel } from "./stats.js";

const BIG = 192;
const SCALED = 72;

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
function column(title: string, reply: Drawn | undefined, stale: boolean): HTMLElement {
    const col = make("section", { className: stale ? "focus-col stale" : "focus-col" });
    col.append(make("h3", { textContent: title }));
    if (reply === undefined) {
        col.append(make("p", { className: "muted", textContent: "drawing…" }));
        return col;
    }
    const icon = reply.icon;
    if (icon !== null) {
        const [light] = BANDS;
        col.append(swatch(light, drawingSvg(pickDrawing(icon, BIG), BIG)));
    } else col.append(make("p", { className: "error", textContent: reply.error ?? "" }));
    // one row per drawing (or per size the work was counted for when drawing failed)
    const count = Math.max(icon?.drawings.length ?? 0, reply.work.length);
    const table = make("div", { className: "drawings" });
    for (let i = 0; i < count; i++) {
        const d = icon?.drawings[i];
        const row = make("div", { className: "drawing" });
        if (d !== undefined)
            for (const band of BANDS) row.append(swatch(band, drawingSvg(d, SCALED)));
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

const last = new WeakMap<HTMLElement, FocusView | null>();

const same = (a: FocusView | null | undefined, b: FocusView | null): boolean =>
    a === b ||
    (a != null &&
        b !== null &&
        a.key === b.key &&
        a.main === b.main &&
        a.mainStale === b.mainStale &&
        (a.compare === b.compare ||
            (a.compare !== null &&
                b.compare !== null &&
                a.compare.label === b.compare.label &&
                a.compare.reply === b.compare.reply &&
                a.compare.stale === b.compare.stale)));

/** Shows `view` in `root` (hidden when null); `close` is called by the close button. Unchanged views are left alone. */
export function renderFocus(root: HTMLElement, view: FocusView | null, close: () => void): void {
    if (same(last.get(root), view)) return;
    last.set(root, view);
    root.hidden = view === null;
    if (view === null) {
        root.replaceChildren();
        return;
    }
    const head = make("header");
    const button = make("button", { type: "button", textContent: "close", className: "close" });
    button.addEventListener("click", close);
    head.append(make("h2", { textContent: view.key }), button);
    const cols = make("div", { className: "focus-cols" });
    cols.append(column("This style", view.main, view.mainStale));
    if (view.compare !== null)
        cols.append(column(view.compare.label, view.compare.reply, view.compare.stale));
    root.replaceChildren(head, cols);
}
