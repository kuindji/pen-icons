// Writes tests/fixtures/parity/expected.json from BearingKind's renderer. Run by hand, never in tests or CI:
//   bun scripts/parity-fixtures.ts --render <absolute path to BearingKind render.ts> --commit <sha>
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import type { Art } from "../src/geom/types.js";
import { caseKey, PARITY_CASES, type ParityPen } from "../tests/fixtures/parity/cases.js";

const { values } = parseArgs({
    options: { render: { type: "string" }, commit: { type: "string" } },
});
if (values.render === undefined || values.commit === undefined) {
    console.error(
        "usage: bun scripts/parity-fixtures.ts --render <path to render.ts> --commit <sha>",
    );
    process.exit(2);
}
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
writeFileSync(out, JSON.stringify({ renderCommit: values.commit, cases }, null, 4) + "\n");
console.log(`${Object.keys(cases).length} cases written`);
