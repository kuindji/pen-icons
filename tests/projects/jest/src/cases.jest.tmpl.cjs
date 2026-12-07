// The shared cases through the Jest resolver; their results go to jest-results.json for the harness. EXPECTED_URL
// names the expected `?url` asset (default expected-url.svg).
const { existsSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { results } = require("./cases.cjs");

test("Pen Icons imports render through the resolver", () => {
    const r = results();
    writeFileSync(join(__dirname, "..", "jest-results.json"), JSON.stringify(r));
    expect(typeof r.url).toBe("string");
    expect(existsSync(r.url)).toBe(true);
    expect(readFileSync(r.url, "utf8")).toBe(
        readFileSync(join(__dirname, "..", process.env.EXPECTED_URL ?? "expected-url.svg"), "utf8"),
    );
});
