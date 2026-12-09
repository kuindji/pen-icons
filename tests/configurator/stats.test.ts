import { describe, expect, test } from "bun:test";
import type { DrawJob } from "../../configurator/src/draw-job.js";
import { budgetLevel, compareJob, worstLevel } from "../../configurator/src/stats.js";
import { MARKUP_BUDGET, STYLE_SETTINGS, WORK_BUDGET } from "../../src/index.js";

describe("budgetLevel", () => {
    test("ok below 80 %, high from 80 % to the budget, over above it", () => {
        for (const budget of [MARKUP_BUDGET, WORK_BUDGET]) {
            expect(budgetLevel(0, budget)).toBe("ok");
            expect(budgetLevel(0.79 * budget, budget)).toBe("ok");
            expect(budgetLevel(0.8 * budget, budget)).toBe("high");
            expect(budgetLevel(budget, budget)).toBe("high");
            expect(budgetLevel(1.01 * budget, budget)).toBe("over");
        }
    });

    test("worstLevel: the worst of a drawing reply's markup and work", () => {
        expect(worstLevel({ markup: [10, 20], work: [5, 6] })).toBe("ok");
        expect(worstLevel({ markup: [10, 0.9 * MARKUP_BUDGET], work: [5] })).toBe("high");
        expect(worstLevel({ markup: [10], work: [5, WORK_BUDGET + 1] })).toBe("over");
        expect(worstLevel({ markup: [], work: [] })).toBe("ok");
    });
});

describe("compareJob", () => {
    const main: Omit<DrawJob, "id"> = {
        channel: "main",
        style: "stamp",
        settings: { ...(STYLE_SETTINGS.stamp.defaults as object), width: 3 },
        seed: "s",
        sizes: [16, 24],
        idPrefix: "app",
        overrides: { "lucide/bell": { hatch: "none" } },
        icons: [{ pack: "lucide", name: "bell", svg: "<svg/>" }],
    };
    const shared = (job: Omit<DrawJob, "id"> | null) => {
        expect(job).not.toBeNull();
        expect(job?.channel).toBe("compare");
        expect(job?.icons).toEqual(main.icons);
        expect(job?.overrides).toEqual(main.overrides);
        expect(job?.seed).toBe(main.seed);
        expect(job?.sizes).toEqual(main.sizes);
        expect(job?.idPrefix).toBe(main.idPrefix);
    };

    test("none is null", () => {
        expect(compareJob(main, { kind: "none" })).toBeNull();
    });

    test("defaults: the main style at its defaults", () => {
        const job = compareJob(main, { kind: "defaults" });
        shared(job);
        expect(job?.style).toBe("stamp");
        expect(job?.settings).toEqual(STYLE_SETTINGS.stamp.defaults);
    });

    test("style: that style at its defaults", () => {
        const job = compareJob(main, { kind: "style", style: "wind" });
        shared(job);
        expect(job?.style).toBe("wind");
        expect(job?.settings).toEqual(STYLE_SETTINGS.wind.defaults);
    });

    test("pinned: the main style with the pinned settings", () => {
        const pinned = { ...(STYLE_SETTINGS.stamp.defaults as object), wear: 0.9 };
        const job = compareJob(main, { kind: "pinned", settings: pinned });
        shared(job);
        expect(job?.style).toBe("stamp");
        expect(job?.settings).toEqual(pinned);
    });

    test("an unsized main job gives an unsized compare job", () => {
        const { sizes: _, ...unsized } = main;
        const job = compareJob(unsized, { kind: "defaults" });
        expect(job !== null && "sizes" in job).toBe(false);
    });
});
