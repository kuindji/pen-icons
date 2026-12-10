// The icon inspector drawer: 192 px specimen on light or dark paper, per-size light/dark swatches, visual markup
// and work budget bars, one-click SVG copy and download, selection toggle, and optional compare column.

import { type Drawing, type DrawnIcon, MARKUP_BUDGET, WORK_BUDGET } from "../../src/index.js";
import type { Drawn } from "./draw-job.js";
import { BANDS, drawingSvg } from "./grid.js";
import { budgetLevel } from "./stats.js";
import { make } from "./dom.js";
import { glyph } from "./icons.js";

const BIG = 192;
/** Each sized drawing is shown at least this large (larger sizes at their own size). */
const SCALED = 64;

export type BandId = (typeof BANDS)[number]["id"];

/** The drawing made for the largest size (the only one when unsized). */
function largest(icon: DrawnIcon): Drawing | null {
    let best: Drawing | null = null;
    for (const d of icon.drawings) if (best === null || (d.size ?? 0) > (best.size ?? 0)) best = d;
    return best;
}

const number = (n: number): string => n.toLocaleString("en-US");

function swatch(band: (typeof BANDS)[number], child: Element, extraClass = ""): HTMLElement {
    const box = make("div", { className: extraClass ? `swatch ${extraClass}` : "swatch" });
    box.style.background = band.bg;
    box.style.color = band.ink;
    box.append(child);
    return box;
}

function meter(value: number | undefined, budget: number, what: string): HTMLElement {
    const wrap = make("div", { className: "meter" });
    const row = make("div", { className: "meter-row" });
    const label = make("span", { className: "meter-label", textContent: what });
    const fig = make("span", { className: "figure" });
    if (value === undefined) {
        fig.textContent = "-";
        row.append(label, fig);
        wrap.append(row);
        return wrap;
    }
    const level = budgetLevel(value, budget);
    fig.classList.add(`level-${level}`);
    fig.textContent = `${number(value)} / ${number(budget)}`;
    row.append(label, fig);
    const track = make("div", { className: "meter-track" });
    const fill = make("div", { className: `meter-fill level-${level}` });
    const pct = Math.min(100, Math.max(2, (value / budget) * 100));
    fill.style.width = `${pct}%`;
    track.append(fill);
    wrap.append(row, track);
    return wrap;
}

/** Saves one drawing as its SVG file. */
export type SaveSvg = (icon: DrawnIcon, size: number | undefined) => void;
/** Copies one drawing's SVG markup to the clipboard; returns whether it succeeded. */
export type CopySvg = (icon: DrawnIcon, size: number | undefined) => Promise<boolean>;

function flashCopied(btn: HTMLButtonElement, idleLabel: string): void {
    const prev = btn.dataset.timer;
    if (prev !== undefined) clearTimeout(Number(prev));
    btn.classList.add("copied");
    btn.replaceChildren(glyph("check", 13), document.createTextNode("Copied"));
    const timer = setTimeout(() => {
        btn.classList.remove("copied");
        btn.replaceChildren(glyph("copy", 13), document.createTextNode(idleLabel));
        delete btn.dataset.timer;
    }, 1500);
    btn.dataset.timer = String(timer);
}

function column(
    title: string,
    reply: Drawn | undefined,
    stale: boolean,
    stageBand: BandId,
    saveSvg: SaveSvg | null,
    copySvg: CopySvg | null,
): HTMLElement {
    const col = make("section", { className: stale ? "focus-col stale" : "focus-col" });
    if (title !== "") col.append(make("h3", { className: "focus-col-title", textContent: title }));
    if (reply === undefined) {
        col.append(make("p", { className: "muted", textContent: "Drawing..." }));
        return col;
    }
    const icon = reply.icon;
    const band = BANDS.find((b) => b.id === stageBand) ?? BANDS[0];
    if (icon !== null) {
        const big = largest(icon);
        const stage = swatch(band, drawingSvg(big, BIG, icon.animation), `stage-swatch ${band.id}`);
        col.append(stage);
        if (big !== null) {
            const bar = make("div", { className: "stage-actions" });
            if (copySvg !== null) {
                const copyBtn = make("button", {
                    type: "button",
                    className: "small-btn",
                });
                copyBtn.append(glyph("copy", 13), document.createTextNode("Copy SVG"));
                copyBtn.addEventListener("click", () => {
                    void copySvg(icon, big.size).then((ok) => {
                        if (ok) flashCopied(copyBtn, "Copy SVG");
                    });
                });
                bar.append(copyBtn);
            }
            if (saveSvg !== null) {
                const dlBtn = make("button", {
                    type: "button",
                    className: "small-btn ghost-btn",
                });
                dlBtn.append(glyph("download", 13), document.createTextNode("Download SVG"));
                dlBtn.addEventListener("click", () => saveSvg(icon, big.size));
                bar.append(dlBtn);
            }
            if (bar.childElementCount === 0)
                bar.append(
                    make("span", { className: "muted stage-note", textContent: "Reference" }),
                );
            col.append(bar);
        }
    } else col.append(make("p", { className: "error", textContent: reply.error ?? "" }));

    // one row per drawing (or per size the work was counted for when drawing failed)
    const count = Math.max(icon?.drawings.length ?? 0, reply.work.length);
    const table = make("div", { className: "drawings" });
    for (let i = 0; i < count; i++) {
        const d = icon?.drawings[i];
        const row = make("div", { className: "drawing" });
        if (d !== undefined) {
            const pair = make("div", { className: "swatch-pair" });
            for (const b of BANDS)
                pair.append(
                    swatch(
                        b,
                        drawingSvg(d, Math.max(SCALED, d.size ?? 0), icon?.animation),
                        `mini-swatch ${b.id}`,
                    ),
                );
            row.append(pair);
        }
        const facts = make("div", { className: "facts" });
        const headRow = make("div", { className: "facts-head" });
        headRow.append(
            make("strong", {
                textContent:
                    d === undefined
                        ? `Drawing ${i + 1}`
                        : d.size === undefined
                          ? "Unsized"
                          : `${d.size} px`,
            }),
        );
        if (d !== undefined && icon !== null && (saveSvg !== null || copySvg !== null)) {
            const acts = make("div", { className: "facts-actions" });
            if (copySvg !== null) {
                const cbtn = make("button", { type: "button", className: "tiny-btn" });
                cbtn.append(glyph("copy", 12), document.createTextNode("Copy"));
                cbtn.title = "Copy this drawing's SVG";
                cbtn.addEventListener("click", () => {
                    void copySvg(icon, d.size).then((ok) => {
                        if (ok) flashCopied(cbtn, "Copy");
                    });
                });
                acts.append(cbtn);
            }
            if (saveSvg !== null) {
                const button = make("button", { type: "button", className: "tiny-btn save-svg" });
                button.append(glyph("download", 12), document.createTextNode("SVG"));
                button.title = "Download this drawing's SVG";
                button.addEventListener("click", () => saveSvg(icon, d.size));
                acts.append(button);
            }
            headRow.append(acts);
        }
        facts.append(
            headRow,
            meter(reply.markup[i], MARKUP_BUDGET, "Markup"),
            meter(reply.work[i], WORK_BUDGET, "Work"),
        );
        if (d?.animationDropped !== undefined)
            facts.append(
                make("p", {
                    className: "drawing-note",
                    textContent: `Still: ${d.animationDropped}.`,
                }),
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
    /** Selection state of the focused icon; null if non-selectable. */
    picked?: boolean | null;
    /** Initial background for the 192px stage when opening this icon. */
    stageBand?: BandId;
}

export interface FocusActions {
    close(): void;
    saveSvg?: SaveSvg;
    copySvg?: CopySvg;
    togglePick?: () => void;
    stageBandChange?: (band: BandId) => void;
}

/** A column as built: what it shows, so an unchanged column is kept (only its dimming follows). */
interface Built {
    title: string;
    reply: Drawn | undefined;
    stageBand: BandId;
    el: HTMLElement;
}

interface Shown {
    key: string;
    head: HTMLElement;
    pickBtn: HTMLButtonElement;
    bandButtons: Map<BandId, HTMLButtonElement>;
    cols: HTMLElement;
    main: Built;
    compare: Built | null;
}

const shown = new WeakMap<HTMLElement, Shown>();
const closeTimers = new WeakMap<HTMLElement, number>();
const reducedMotion = (): boolean =>
    typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The column for `title`, `reply` and `stageBand`: `old` when it shows exactly that, else a new one. */
function columnFor(
    old: Built | null | undefined,
    title: string,
    reply: Drawn | undefined,
    stale: boolean,
    stageBand: BandId,
    saveSvg: SaveSvg | null = null,
    copySvg: CopySvg | null = null,
): Built {
    const built =
        old != null && old.title === title && old.reply === reply && old.stageBand === stageBand
            ? old
            : {
                  title,
                  reply,
                  stageBand,
                  el: column(title, reply, stale, stageBand, saveSvg, copySvg),
              };
    built.el.classList.toggle("stale", stale);
    return built;
}

function splitKey(key: string): { pack: string; name: string } {
    const at = key.indexOf("/");
    return at < 0 ? { pack: "", name: key } : { pack: key.slice(0, at), name: key.slice(at + 1) };
}

/**
 * Shows `view` in `root` (hidden when null). Unchanged columns are kept, so a new main drawing does not rebuild
 * the compare column's SVGs.
 */
export function renderFocus(
    root: HTMLElement,
    view: FocusView | null,
    actions: FocusActions,
): void {
    const pendingClose = closeTimers.get(root);
    if (pendingClose !== undefined && view !== null) {
        clearTimeout(pendingClose);
        closeTimers.delete(root);
        root.classList.remove("closing");
    }
    if (view === null) {
        if (!shown.has(root)) {
            root.hidden = true;
            return;
        }
        shown.delete(root);
        if (root.hidden || reducedMotion()) {
            root.classList.remove("closing");
            root.hidden = true;
            root.replaceChildren();
            return;
        }
        if (closeTimers.has(root)) return;
        root.classList.add("closing");
        const finish = (): void => {
            closeTimers.delete(root);
            root.classList.remove("closing");
            root.hidden = true;
            root.replaceChildren();
        };
        const timer = window.setTimeout(finish, 180);
        closeTimers.set(root, timer);
        root.addEventListener(
            "animationend",
            (e) => {
                if (e.target !== root || !root.classList.contains("closing")) return;
                clearTimeout(timer);
                finish();
            },
            { once: true },
        );
        return;
    }
    const wasHidden = root.hidden;
    root.hidden = false;
    const stageBand: BandId = view.stageBand ?? "light";
    let now = shown.get(root);
    if (now === undefined || now.key !== view.key) {
        const { pack, name } = splitKey(view.key);
        const head = make("header", { className: "focus-head" });
        const titleWrap = make("div", { className: "focus-title" });
        if (pack !== "")
            titleWrap.append(make("span", { className: "focus-pack", textContent: pack }));
        titleWrap.append(make("h2", { textContent: name }));

        const headControls = make("div", { className: "focus-head-actions" });
        const pickBtn = make("button", { type: "button", className: "small-btn pick-toggle" });
        pickBtn.addEventListener("click", () => actions.togglePick?.());

        const bandSwitch = make("div", { className: "segmented compact" });
        bandSwitch.setAttribute("role", "group");
        bandSwitch.setAttribute("aria-label", "Preview surface");
        const bandButtons = new Map<BandId, HTMLButtonElement>();
        for (const b of BANDS) {
            const btn = make("button", { type: "button", textContent: b.label });
            btn.addEventListener("click", () => actions.stageBandChange?.(b.id));
            bandButtons.set(b.id, btn);
            bandSwitch.append(btn);
        }

        const closeBtn = make("button", { type: "button", className: "icon-btn close" });
        closeBtn.append(glyph("close", 15));
        closeBtn.setAttribute("aria-label", "Close inspector");
        closeBtn.addEventListener("click", actions.close);

        headControls.append(pickBtn, bandSwitch, closeBtn);
        head.append(titleWrap, headControls);

        const cols = make("div", { className: wasHidden ? "focus-cols" : "focus-cols swapping" });
        now = {
            key: view.key,
            head,
            pickBtn,
            bandButtons,
            cols,
            main: columnFor(
                null,
                view.compare === null ? "" : "Current",
                view.main,
                view.mainStale,
                stageBand,
                actions.saveSvg ?? null,
                actions.copySvg ?? null,
            ),
            compare: null,
        };
        root.replaceChildren(now.head, now.cols);
    }

    // update selection toggle + stage surface pills
    const picked = view.picked ?? null;
    now.pickBtn.hidden = picked === null;
    if (picked !== null) {
        now.pickBtn.classList.toggle("active", picked);
        now.pickBtn.setAttribute("aria-pressed", String(picked));
        now.pickBtn.replaceChildren(
            ...(picked
                ? [glyph("check", 13), document.createTextNode("Selected")]
                : [document.createTextNode("Select")]),
        );
    }
    for (const [id, btn] of now.bandButtons) {
        const active = id === stageBand;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-pressed", String(active));
    }

    const mainTitle = view.compare === null ? "" : "Current";
    now.main = columnFor(
        now.main,
        mainTitle,
        view.main,
        view.mainStale,
        stageBand,
        actions.saveSvg ?? null,
        actions.copySvg ?? null,
    );
    now.compare =
        view.compare === null
            ? null
            : columnFor(
                  now.compare,
                  view.compare.label,
                  view.compare.reply,
                  view.compare.stale,
                  stageBand,
              );
    now.cols.classList.toggle("two-col", now.compare !== null);
    const els = now.compare === null ? [now.main.el] : [now.main.el, now.compare.el];
    if (els.some((el, i) => now.cols.children[i] !== el) || now.cols.children.length !== els.length)
        now.cols.replaceChildren(...els);
    shown.set(root, now);
}
