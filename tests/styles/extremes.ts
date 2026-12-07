// Every style's settings at their extremes: `bun tests/styles/extremes.ts <style>` draws Lucide calendar and Tabler
// filled heart (at 16 and at 24 px, each on its own) with each leaf setting at its minimum and its maximum, every ordered pair at
// opposite extremes, and all minimums and all maximums together, then prints one JSON line: each case's and size's
// outcome and time. The conformance suite runs it in a subprocess, so a hang is killed rather than stalling the suite.

import { SvgError } from "../../src/svg/errors.js";
import { STYLE_SETTINGS, type StyleName, STYLE_NAMES } from "../../src/styles/index.js";
import { LUCIDE_CALENDAR, TABLER_FILLED_HEART } from "./cases.js";
import { bodyProblems, drawCase } from "./helpers.js";

export interface Leaf {
    /** Dotted key path. */
    path: string;
    min: number;
    max: number;
}

/** Every leaf of a range tree. */
export function leaves(ranges: unknown, at = ""): Leaf[] {
    const out: Leaf[] = [];
    for (const [key, r] of Object.entries(ranges as Record<string, unknown>)) {
        const path = at === "" ? key : `${at}.${key}`;
        if (Array.isArray(r)) out.push({ path, min: r[0] as number, max: r[1] as number });
        else out.push(...leaves(r, path));
    }
    return out;
}

/** Nested settings with each dotted path set to its value. */
export function settingsOf(
    values: readonly (readonly [string, number])[],
): Record<string, unknown> {
    const root: Record<string, unknown> = {};
    for (const [path, v] of values) {
        const keys = path.split(".");
        let o = root;
        for (const k of keys.slice(0, -1)) o = (o[k] ??= {}) as Record<string, unknown>;
        o[keys[keys.length - 1]!] = v;
    }
    return root;
}

/** The settings each extreme case uses, labelled. */
export function extremeCases(
    style: StyleName,
): { label: string; settings: Record<string, unknown> }[] {
    const ls = leaves(STYLE_SETTINGS[style].ranges);
    const out: { label: string; settings: Record<string, unknown> }[] = [];
    for (const l of ls) {
        out.push({ label: `${l.path}=min`, settings: settingsOf([[l.path, l.min]]) });
        out.push({ label: `${l.path}=max`, settings: settingsOf([[l.path, l.max]]) });
    }
    for (const a of ls)
        for (const b of ls)
            if (a !== b)
                out.push({
                    label: `${a.path}=min,${b.path}=max`,
                    settings: settingsOf([
                        [a.path, a.min],
                        [b.path, b.max],
                    ]),
                });
    out.push({ label: "all=min", settings: settingsOf(ls.map((l) => [l.path, l.min])) });
    out.push({ label: "all=max", settings: settingsOf(ls.map((l) => [l.path, l.max])) });
    return out;
}

export interface ExtremeResult {
    label: string;
    icon: string;
    size: number;
    /** `ok`, `too-complex`, or the other error's message. */
    outcome: string;
    ms: number;
    /** What is wrong with the drawings (`bodyProblems`), when they were drawn. */
    problems: string[];
}

if (import.meta.main) {
    const style = process.argv[2];
    const id = STYLE_NAMES.find((n) => n === style);
    if (id === undefined) throw new Error(`unknown style ${style}`);
    const results: ExtremeResult[] = [];
    for (const { label, settings } of extremeCases(id))
        for (const c of [LUCIDE_CALENDAR, TABLER_FILLED_HEART])
            // each size on its own (a drawing depends only on its own size), so one size's failure cannot hide
            // another's broken drawing, and each is timed alone
            for (const size of [16, 24]) {
                const t0 = performance.now();
                let outcome = "ok";
                const problems: string[] = [];
                try {
                    const d = drawCase(id, c, { settings, sizes: [size] }).drawings[0]!;
                    problems.push(...bodyProblems(d.body, d.idPrefix));
                } catch (e) {
                    outcome =
                        e instanceof SvgError && e.code === "too-complex"
                            ? "too-complex"
                            : `${(e as Error).name}: ${(e as Error).message}`;
                }
                results.push({
                    label,
                    icon: `${c.pack}/${c.name}`,
                    size,
                    outcome,
                    ms: Math.round(performance.now() - t0),
                    problems,
                });
            }
    process.stdout.write(`${JSON.stringify({ style: id, results })}\n`);
}
