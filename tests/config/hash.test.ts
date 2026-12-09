import { describe, expect, test } from "bun:test";
import { configHash } from "../../src/config/load.js";
import { configHashInput, resolveConfig, sha256Hex } from "../../src/index.js";

describe("configHashInput", () => {
    const configs = {
        defaults: resolveConfig({}),
        stamp: resolveConfig({
            style: "stamp",
            sizes: [24, 16],
            icons: { lucide: ["calendar", "bell"], tabler: "*" },
        }),
        overrides: resolveConfig({
            icons: { custom: ["logo"] },
            custom: { dir: "./svg" },
            overrides: { "lucide/bell": { hatch: "none" } },
            out: { dir: "x", targets: ["svg"], idPrefix: "app" },
        }),
    };
    for (const [name, c] of Object.entries(configs))
        test(`its SHA-256 is configHash (${name})`, async () => {
            expect(await sha256Hex(configHashInput(c))).toBe(configHash(c));
        });

    test("sha256Hex hashes UTF-8 and prints lowercase hex", async () => {
        expect(await sha256Hex("")).toBe(
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
        );
        expect(await sha256Hex("ü")).toBe(
            "607474ca475a9724d7360aba71a56d5df77e61350e3f724cfa1f46e857e2d85f",
        );
    });
});
