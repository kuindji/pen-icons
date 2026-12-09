// What the page is working on: the tune payload (the config-like part), the custom names, the view, the draft's base.

import type { StyleName, Target, TuneInitial, TunePayload } from "../../src/index.js";

/** What the compare column shows. Pinned settings are complete (resolved) settings of the payload's style. */
export type Compare =
    | { kind: "none" }
    | { kind: "defaults" }
    | { kind: "style"; style: StyleName }
    | { kind: "pinned"; settings: unknown };

export type Theme = "both" | "light" | "dark";

export const THEMES: readonly Theme[] = ["both", "light", "dark"];

/** Page-only state. `filter` and `page` never enter the fragment. */
export interface View {
    /** "selection", a set id from `sets()`, or `pack:<id>`. */
    set: string;
    filter: string;
    page: number;
    compare: Compare;
    /** The enlarged icon, `<pack>/<name>`. */
    focus: string | null;
    /** The download targets. */
    targets: Target[];
    theme: Theme;
}

export interface PageState {
    payload: TunePayload;
    /** Under `tune`: the custom icons in the selection; never in the fragment. */
    custom: string[] | "*";
    view: View;
    /**
     * The revision this draft started from ("" when there was no config file); null when unbound (a link without
     * `r`, or hosted). Every `config-text` and `save` sends it.
     */
    base: string | null;
}

export function defaultView(targets: Target[]): View {
    return {
        set: "selection",
        filter: "",
        page: 0,
        compare: { kind: "none" },
        focus: null,
        targets: [...targets],
        theme: "both",
    };
}

export function stateFromInitial(i: TuneInitial): PageState {
    return {
        payload: i.payload,
        custom: i.custom,
        view: defaultView(i.targets),
        base: i.file?.revision ?? "",
    };
}

/** `s` with `payload`; another style resets the compare column (a pin or defaults belong to the old style). */
export function withPayload(s: PageState, payload: TunePayload): PageState {
    const view: View =
        payload.style === s.payload.style ? s.view : { ...s.view, compare: { kind: "none" } };
    return { ...s, payload, view };
}
