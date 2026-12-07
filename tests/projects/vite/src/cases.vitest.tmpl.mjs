// Materialized as src/cases.test.mjs: Vitest runs the cases through pen-icons/vite and writes the results.
import { writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import { results } from "./cases.mjs";

test("the shared cases render", () => {
    const r = results();
    expect(r.sameModule).toBe(true);
    writeFileSync("vitest-results.json", JSON.stringify(r));
});
