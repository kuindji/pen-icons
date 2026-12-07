// The test projects (PROJECTS=1, optionally PROJECT=<name>), one at a time: each is prepared outside the repository,
// built, its output checked, its results compared with the icon server's, and its own checks run.

import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expectedResults, normalizeIds, type Results } from "./projects/expected.js";
import {
    checkOutput,
    checkWarmCache,
    prepare,
    projectNames,
    projectSpec,
    run,
} from "./projects/harness.js";

const enabled = process.env.PROJECTS === "1";
const only = process.env.PROJECT;
const names = enabled ? projectNames().filter((n) => only === undefined || n === only) : [];

const prepared: string[] = [];
afterAll(() => {
    if (process.env.KEEP_PROJECTS === "1") return;
    for (const dir of prepared) rmSync(dir, { recursive: true, force: true });
});

const normalized = (r: Results): Results =>
    Object.fromEntries(
        Object.entries(r)
            .filter(([k]) => k !== "url")
            .map(([k, v]) => [k, typeof v === "string" ? normalizeIds(v) : v]),
    );

describe.skipIf(!enabled)("test projects", () => {
    if (enabled && only !== undefined && names.length === 0)
        test(`project ${only}`, () => {
            throw new Error(`no project named ${only}`);
        });
    for (const name of names)
        test(
            name,
            async () => {
                const spec = projectSpec(name);
                const dir = await prepare(name);
                prepared.push(dir);
                console.log(`${name}: ${dir}`);
                run(dir, ["bun", "run", "build"]);
                await checkOutput(dir, spec);
                const sources =
                    spec.results === undefined
                        ? [{ source: "render", cases: "full" as const }]
                        : (spec.results ?? []);
                for (const s of sources) {
                    if (s.run !== undefined) run(dir, ["sh", "-c", s.run]);
                    const text =
                        s.source === "render"
                            ? (run(dir, ["bun", "run", "render"]).trim().split("\n").at(-1) ?? "")
                            : readFileSync(join(dir, s.source), "utf8");
                    const got = JSON.parse(text) as Results;
                    expect({ source: s.source, results: normalized(got) }).toEqual({
                        source: s.source,
                        results: normalized(await expectedResults(undefined, s.cases)),
                    });
                }
                await checkWarmCache(dir, spec);
                for (const check of spec.checks ?? []) {
                    const out = run(dir, ["node", check]).trim();
                    if (out !== "") console.log(out);
                }
            },
            1_800_000,
        );
});
