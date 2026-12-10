// The numbers beside a drawing (markup and work against the budgets) and the compare column's job.

import {
    canonicalJson,
    MARKUP_BUDGET,
    STYLE_SETTINGS,
    type TunePayload,
    WORK_BUDGET,
} from "../../src/index.js";
import type { DrawJob } from "./draw-job.js";
import type { Compare } from "./state.js";

export type BudgetLevel = "ok" | "high" | "over";

const LEVELS: readonly BudgetLevel[] = ["ok", "high", "over"];

/** "high" from 80 % of the budget, "over" above it. */
export function budgetLevel(value: number, budget: number): BudgetLevel {
    if (value > budget) return "over";
    return value >= 0.8 * budget ? "high" : "ok";
}

/** The worst level among a reply's drawings, markup and work; a drawing whose animation was dropped is at least "high". */
export function worstLevel(r: {
    markup: number[];
    work: number[];
    icon?: { drawings: readonly { animationDropped?: string }[] } | null;
}): BudgetLevel {
    let worst = r.icon?.drawings.some((d) => d.animationDropped !== undefined) === true ? 1 : 0;
    for (const m of r.markup)
        worst = Math.max(worst, LEVELS.indexOf(budgetLevel(m, MARKUP_BUDGET)));
    for (const w of r.work) worst = Math.max(worst, LEVELS.indexOf(budgetLevel(w, WORK_BUDGET)));
    return LEVELS[worst] ?? "ok";
}

/**
 * The compare column's job: the main job (icons, SVGs, seed, sizes, overrides, prefix) on the compare channel with
 * the compare's style and settings; null for none.
 */
export function compareJob(
    main: Omit<DrawJob, "id">,
    compare: Compare,
): Omit<DrawJob, "id"> | null {
    switch (compare.kind) {
        case "none":
            return null;
        case "defaults":
            return { ...main, channel: "compare", settings: STYLE_SETTINGS[main.style].defaults };
        case "style":
            return {
                ...main,
                channel: "compare",
                style: compare.style,
                settings: STYLE_SETTINGS[compare.style].defaults,
            };
        case "pinned":
            return { ...main, channel: "compare", settings: compare.settings };
    }
}

/**
 * What the compare column's drawings depend on besides its own choice: style, seed, sizes, animation and the icons.
 * A change to any redraws the column.
 */
export function compareSignature(
    payload: TunePayload,
    compare: Compare,
    keys: Iterable<string>,
): string {
    return canonicalJson({
        compare,
        style: payload.style,
        seed: payload.seed,
        sizes: payload.sizes ?? null,
        animate: payload.animate ?? null,
        keys: [...keys],
    });
}
