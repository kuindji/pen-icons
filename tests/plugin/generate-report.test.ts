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

describe("generateOutcome errors", () => {
    const w =
        "lucide/bell at 24 px: animation dropped (300000 characters, over the budget of 262144)";
    test("warnings follow a failure and a stale check too", () => {
        const failed = generateOutcome(
            { ...report([w]), failures: [{ kind: "pack", pack: "lucide", message: "gone" }] },
            "/app",
            false,
        );
        expect("error" in failed && failed.error.endsWith(`\nPen Icons: warning: ${w}`)).toBe(true);
        const stale = generateOutcome(report([w]), "/app", true);
        expect("error" in stale && stale.error.endsWith(`\nPen Icons: warning: ${w}`)).toBe(true);
    });
});

describe("generateOutcome errors", () => {
    const w =
        "lucide/bell at 24 px: animation dropped (300000 characters, over the budget of 262144)";
    test("warnings follow a failure and a stale check too", () => {
        const failed = generateOutcome(
            { ...report([w]), failures: [{ kind: "pack", pack: "lucide", message: "gone" }] },
            "/app",
            false,
        );
        expect("error" in failed && failed.error.endsWith(`\nPen Icons: warning: ${w}`)).toBe(true);
        const stale = generateOutcome(report([w]), "/app", true);
        expect("error" in stale && stale.error.endsWith(`\nPen Icons: warning: ${w}`)).toBe(true);
    });
});
