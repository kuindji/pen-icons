// What every registered style meets, run for each id in STYLE_NAMES: a style is covered by registering it.

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { ConfigError } from "../../src/config/errors.js";
import { canonicalJson, resolveConfig } from "../../src/config/schema.js";
import { decodeTuneFragment, encodeTuneUrl, tunePayload } from "../../src/config/url.js";
import type { Art } from "../../src/geom/types.js";
import { bindStyle, STYLE_NAMES, STYLE_SETTINGS, type StyleName } from "../../src/styles/index.js";
import { importSvg } from "../../src/svg/import.js";
import { GOLDEN_CASES, LAYERED_ART, TABLER_FILLED_HEART } from "./cases.js";
import { type ExtremeResult, leaves, settingsOf } from "./extremes.js";
import { bodyProblems, casePrefix, drawCase, numberCount, readCase } from "./helpers.js";

/** Styles whose seed changes nothing (Pixelate adds itself). */
const SEEDLESS = new Set<StyleName>([]);
/** Styles whose filled bodies look the same as stroked ones (cut paper is solid either way). */
const SAME_WHEN_FILLED = new Set<StyleName>(["pen", "cut-paper"]);
/** The work estimate may undercount the numbers written by at most this factor (Pen passes it). */
const WORK_FACTOR = 4;

const repo = resolve(import.meta.dir, "../..");

function configError(f: () => unknown): ConfigError {
    try {
        f();
    } catch (e) {
        if (e instanceof ConfigError) return e;
        throw e;
    }
    throw new Error("expected a ConfigError");
}

/** Every drawing of the golden cases and of LAYERED_ART, at no size and at 16 px. */
function drawings(
    id: StyleName,
    seed = "golden",
): { what: string; body: string; idPrefix: string; work: number }[] {
    const style = bindStyle(id, {});
    const out: { what: string; body: string; idPrefix: string; work: number }[] = [];
    for (const c of GOLDEN_CASES) {
        const art = importSvg(readCase(c), { lineWidth: style.lineWidth }).art;
        for (const size of [undefined, 16]) {
            const d = drawCase(id, c, { seed, ...(size === undefined ? {} : { size }) })
                .drawings[0]!;
            out.push({
                what: `${c.pack}/${c.name}@${size}`,
                body: d.body,
                idPrefix: d.idPrefix,
                work: style.work(art, size),
            });
        }
    }
    for (const size of [undefined, 16]) {
        const idPrefix = "pi-layered";
        out.push({
            what: `layered@${size}`,
            body: style.draw(LAYERED_ART, { seed, size, idPrefix }),
            idPrefix,
            work: style.work(LAYERED_ART, size),
        });
    }
    return out;
}

const drawLayered = (id: StyleName, art: Art): string =>
    bindStyle(id, {}).draw(art, { seed: "golden", size: undefined, idPrefix: "pi-layered" });

for (const id of STYLE_NAMES)
    describe(`style ${id}`, () => {
        test("draws the same from the same inputs", () => {
            expect(drawings(id).map((d) => d.body)).toEqual(drawings(id).map((d) => d.body));
        });

        test(SEEDLESS.has(id) ? "the seed changes nothing" : "the seed changes the drawing", () => {
            const a = drawings(id).map((d) => d.body),
                b = drawings(id, "other").map((d) => d.body);
            if (SEEDLESS.has(id)) expect(b).toEqual(a);
            else expect(b.some((body, i) => body !== a[i])).toBe(true);
        });

        test("ids, references, elements, attributes and paint conform; both component targets convert", () => {
            for (const d of drawings(id))
                expect({ what: d.what, problems: bodyProblems(d.body, d.idPrefix) }).toEqual({
                    what: d.what,
                    problems: [],
                });
        });

        test(`the work estimate is not an underestimate (numbers / 2 ≤ ${WORK_FACTOR} × work + 64)`, () => {
            for (const d of drawings(id))
                expect({
                    what: d.what,
                    ok: numberCount(d.body) / 2 <= WORK_FACTOR * d.work + 64,
                }).toEqual({ what: d.what, ok: true });
        });

        test("settings at their extremes draw or fail on the budget, within 2 s each", () => {
            const r = spawnSync("bun", ["tests/styles/extremes.ts", id], {
                cwd: repo,
                encoding: "utf8",
                timeout: 60_000,
                maxBuffer: 64 * 1024 * 1024,
            });
            expect({ signal: r.signal, status: r.status, stderr: r.stderr }).toEqual({
                signal: null,
                status: 0,
                stderr: "",
            });
            const { results } = JSON.parse(r.stdout) as { results: ExtremeResult[] };
            expect(results.length).toBeGreaterThan(0);
            const bad = results.filter(
                (x) =>
                    (x.outcome !== "ok" && x.outcome !== "too-complex") ||
                    x.problems.length > 0 ||
                    x.ms > 2000,
            );
            expect(bad).toEqual([]);
        }, 120_000);

        test("a misspelt setting names its path; counts are rounded", () => {
            expect(configError(() => bindStyle(id, { nope: 1 })).path).toBe("settings.nope");
            const info = STYLE_SETTINGS[id];
            for (const path of info.integers) {
                const leaf = leaves(info.ranges).find((l) => l.path === path)!;
                const settings = bindStyle(id, settingsOf([[path, leaf.min + 0.4]])).settings;
                const value = path
                    .split(".")
                    .reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], settings);
                expect(value).toBe(leaf.min);
            }
        });

        test("the tune URL round-trips the style and its settings", () => {
            const first = leaves(STYLE_SETTINGS[id].ranges)[0]!;
            for (const settings of [undefined, settingsOf([[first.path, first.max]])]) {
                const payload = tunePayload(
                    resolveConfig({
                        style: id,
                        seed: "s",
                        icons: { lucide: ["calendar"] },
                        ...(settings === undefined ? {} : { settings }),
                    }),
                );
                expect(payload.style).toBe(id);
                const back = decodeTuneFragment(new URL(encodeTuneUrl(payload)).hash);
                expect(canonicalJson(back)).toBe(canonicalJson(payload));
            }
        });

        test.skipIf(SAME_WHEN_FILLED.has(id))("a filled body draws unlike a stroked one", () => {
            const style = bindStyle(id, {});
            const art = importSvg(readCase(TABLER_FILLED_HEART), {
                lineWidth: style.lineWidth,
            }).art;
            expect(art.filled).toEqual([0]);
            const { filled: _, ...stroked } = art;
            const ctx = {
                seed: "golden",
                size: undefined,
                idPrefix: casePrefix(TABLER_FILLED_HEART),
            };
            expect(style.draw(stroked, ctx)).not.toBe(style.draw(art, ctx));
        });

        test("clear and over change the drawing", () => {
            const { clear: _c, ...noClear } = LAYERED_ART;
            const { over: _o, ...noOver } = LAYERED_ART;
            const full = drawLayered(id, LAYERED_ART);
            expect(drawLayered(id, noClear)).not.toBe(full);
            expect(drawLayered(id, noOver)).not.toBe(full);
        });
    });
