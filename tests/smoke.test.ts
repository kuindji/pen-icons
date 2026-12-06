import { expect, test } from "bun:test";

test("the core entry resolves", async () => {
    expect(await import("../src/index.js")).toBeDefined();
});

test("the node entry resolves", async () => {
    expect(await import("../src/node.js")).toBeDefined();
});
