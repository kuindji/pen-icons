import { describe, expect, test } from "bun:test";
import { buildWorkers } from "../../configurator/build-worker.js";
import {
    type DrawJob,
    drawOne,
    jobConfig,
    jobConfigInput,
} from "../../configurator/src/draw-job.js";
import { fixtureSvg } from "../../scripts/fixture.js";
import {
    drawIcon,
    drawRequestFor,
    MARKUP_BUDGET,
    resolveConfig,
    STAMP_DEFAULTS,
    WORK_BUDGET,
} from "../../src/index.js";

const calendar = fixtureSvg("lucide", "calendar");

const job = (over: Partial<DrawJob> = {}): DrawJob => ({
    id: 1,
    channel: "main",
    style: "stamp",
    settings: STAMP_DEFAULTS,
    seed: "fixture",
    sizes: [16, 24],
    idPrefix: "app",
    overrides: { "lucide/calendar": { hatch: "none" } },
    icons: [{ pack: "lucide", name: "calendar", svg: calendar }],
    ...over,
});

describe("drawOne", () => {
    test("draws what generate draws for the same config, ids included", () => {
        const sameConfig = {
            style: "stamp",
            settings: STAMP_DEFAULTS,
            seed: "fixture",
            sizes: [16, 24],
            overrides: { "lucide/calendar": { hatch: "none" } },
            out: { idPrefix: "app" },
        };
        const expected = drawIcon(
            drawRequestFor(resolveConfig(sameConfig), "lucide", "calendar", calendar),
        );
        const reply = drawOne(job(), 0);
        if ("done" in reply) throw new Error("not a drawing");
        expect(reply.error).toBeNull();
        expect(reply.icon).toEqual(expected);
        expect(reply.key).toBe("lucide/calendar");
        expect(reply.id).toBe(1);
        expect(reply.channel).toBe("main");
        expect(reply.icon?.drawings.map((d) => d.idPrefix)).toEqual([
            "app-lucide-calendar-16",
            "app-lucide-calendar-24",
        ]);
        expect(reply.markup).toEqual(expected.drawings.map((d) => d.body.length));
        expect(reply.work.length).toBe(2);
        for (const w of reply.work) expect(w).toBeGreaterThan(0);
        // the override matters: without it the drawing differs
        const plain = drawOne(job({ overrides: {} }), 0);
        if ("done" in plain) throw new Error("not a drawing");
        expect(plain.icon).not.toEqual(expected);
    });

    test("without sizes: one drawing, and no sizes key in the config input", () => {
        const { sizes: _, ...unsized } = job();
        expect("sizes" in jobConfigInput(unsized)).toBe(false);
        expect(jobConfig(unsized).sizes).toBeUndefined();
        const reply = drawOne(unsized, 0);
        if ("done" in reply) throw new Error("not a drawing");
        expect(reply.icon?.drawings.length).toBe(1);
        expect(reply.icon?.drawings[0]?.idPrefix).toBe("app-lucide-calendar");
        expect(reply.markup.length).toBe(1);
        expect(reply.work.length).toBe(1);
    });

    test("an icon over the budget gives no icon and the budget message", () => {
        const lines: string[] = [];
        for (let l = 0; l < 20; l++) {
            const pts: string[] = [];
            for (let i = 0; i < 900; i++) pts.push(`${-48 + (i % 120)} ${i % 2 ? 72 : -48}`);
            lines.push(`<polyline points="${pts.join(" ")}" fill="none" stroke="#000"/>`);
        }
        const svg = `<svg viewBox="0 0 24 24">${lines.join("")}</svg>`;
        const reply = drawOne(
            job({ style: "pen", settings: {}, icons: [{ pack: "custom", name: "zigzag", svg }] }),
            0,
        );
        if ("done" in reply) throw new Error("not a drawing");
        expect(reply.icon).toBeNull();
        expect(reply.error).toContain(`over the budget of ${WORK_BUDGET}`);
        expect(reply.key).toBe("custom/zigzag");
        expect(MARKUP_BUDGET).toBeGreaterThan(0);
    });

    test("a broken SVG gives its message, not an exception", () => {
        const reply = drawOne(job({ icons: [{ pack: "lucide", name: "x", svg: "<nope" }] }), 0);
        if ("done" in reply) throw new Error("not a drawing");
        expect(reply.icon).toBeNull();
        expect(reply.error ?? "").not.toBe("");
    });
});

describe("the built drawing worker", () => {
    test("its inputs include the core's draw.ts", async () => {
        const { inputs } = await buildWorkers({ minify: false });
        expect(inputs.some((p) => p.endsWith("src/draw.ts"))).toBe(true);
    });
});
