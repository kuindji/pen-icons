// Under bun test: the listed cases render, and their results go to bun-test-results.json for the harness.
import { writeFileSync } from "node:fs";
import { expect, test } from "bun:test";
import { results } from "./cases-listed.mjs";

test("the listed icons render", () => {
    const r = results();
    expect(r.sameModule).toBe(true);
    expect(r.calendar).not.toBe(r.heart);
    writeFileSync("bun-test-results.json", JSON.stringify(r));
});
