// What a mode B run of `generate` reports, as the plugins print it (Node): its failures, or the paths that differ
// in check mode, or one success line.

import { join, relative } from "node:path";
import { failureLine, type GenerateReport } from "../generate/run.js";

/** The run's failure message (failures, or with `checkOnly` any path that differs), else its success line. */
export function generateOutcome(
    report: GenerateReport,
    root: string,
    checkOnly: boolean,
): { error: string } | { line: string } {
    const outDir = relative(root, report.outDir) || ".";
    const warnings = report.warnings.map((w) => `\nPen Icons: warning: ${w}`).join("");
    if (report.failures.length > 0)
        return {
            error: `Pen Icons: generate failed; nothing was written.\n${report.failures.map(failureLine).join("\n")}${warnings}`,
        };
    if (checkOnly) {
        const differ = [
            ...report.changed.map((p) => join(outDir, p)),
            ...report.removed.map((p) => join(outDir, p)),
            ...(report.declaration?.changed === true
                ? [relative(root, report.declaration.path)]
                : []),
        ];
        if (differ.length > 0)
            return {
                error: `Pen Icons: generated files are out of date (run pen-icons generate):\n${differ.map((p) => `  differs: ${p}`).join("\n")}${warnings}`,
            };
        return { line: `Pen Icons: checked ${report.total} files in ${outDir}${warnings}` };
    }
    return {
        line: `Pen Icons: generated ${report.changed.length} of ${report.total} files in ${outDir}${warnings}`,
    };
}
