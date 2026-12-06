// Writes tests/fixtures/parity/expected.json from BearingKind's renderer. Run by hand, never in tests or CI:
//   bun scripts/parity-fixtures.ts --render <absolute path to BearingKind render.ts>
// The commit recorded is the last one that touched render.ts; the file must have no uncommitted changes.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { parseArgs } from "node:util";
import type { Art } from "../src/geom/types.js";
import { caseKey, PARITY_CASES, type ParityPen } from "../tests/fixtures/parity/cases.js";

const { values } = parseArgs({ options: { render: { type: "string" } } });
if (values.render === undefined) {
    console.error("usage: bun scripts/parity-fixtures.ts --render <path to render.ts>");
    process.exit(2);
}
const git = (...args: string[]): string =>
    execFileSync("git", ["-C", dirname(values.render!), ...args], { encoding: "utf8" }).trim();
const file = basename(values.render);
if (git("status", "--porcelain", "--", file) !== "") {
    console.error(`${values.render} has uncommitted changes`);
    process.exit(1);
}
const commit = git("log", "-1", "--format=%h", "--abbrev=9", "--", file);

const mod: unknown = await import(values.render);
if (
    typeof mod !== "object" ||
    mod === null ||
    !("iconBody" in mod) ||
    typeof mod.iconBody !== "function"
)
    throw new Error(`${values.render} exports no iconBody`);
const iconBody = mod.iconBody as (art: Art, id: string, pen: ParityPen) => string;

const cases: Record<string, string> = {};
for (const c of PARITY_CASES) cases[caseKey(c)] = iconBody(c.art, c.id, c.pen);
const out = new URL("../tests/fixtures/parity/expected.json", import.meta.url);
writeFileSync(out, JSON.stringify({ renderCommit: commit, cases }, null, 4) + "\n");
console.log(`${Object.keys(cases).length} cases written from ${commit}`);
