import { describe, expect, test } from "bun:test";
import type { GenerateReport } from "../../src/generate/run.js";
import { generateOutcome } from "../../src/plugin/generate-report.js";

const report = (warnings: string[]): GenerateReport => ({
    changed: ["svg/lucide/bell.svg"],
    removed: [],
    skipped: [],
    failures: [],
    total: 3,
    outDir: "/app/icons",
    configPath: "/app/pen-icons.config.ts",
    notes: [],
    warnings,
    declaration: undefined,
    inputs: { files: [], dirs: [], missing: [] },
});

describe("generateOutcome", () => {
    test("dropped animations are listed under the success line", () => {
        const w =
            "lucide/bell at 24 px: animation dropped (300000 characters, over the budget of 262144)";
        expect(generateOutcome(report([w]), "/app", false)).toEqual({
            line: `Pen Icons: generated 1 of 3 files in icons\nPen Icons: warning: ${w}`,
        });
        expect(generateOutcome({ ...report([w]), changed: [] }, "/app", true)).toEqual({
            line: `Pen Icons: checked 3 files in icons\nPen Icons: warning: ${w}`,
        });
    });

    test("no warnings, no extra lines", () => {
        expect(generateOutcome(report([]), "/app", false)).toEqual({
            line: "Pen Icons: generated 1 of 3 files in icons",
        });
    });
});
