import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigError } from "../../src/config/errors.js";
import { configHash, loadConfig } from "../../src/config/load.js";
import {
    ANIMATE_DEFAULTS,
    configSource,
    decodeTuneFragment,
    encodeTuneUrl,
    normalizeAnimate,
    resolveConfig,
    tunePayload,
    validateAnimate,
    validateTunePayload,
    withTuned,
} from "../../src/index.js";
import { stubPenIcons } from "../stub-package.js";

const pathOf = (f: () => unknown): string => {
    try {
        f();
    } catch (e) {
        if (e instanceof ConfigError) return e.path;
        throw e;
    }
    throw new Error("did not throw");
};

describe("validateAnimate", () => {
    test("defaults, partial settings, normalized values", () => {
        expect(validateAnimate({}, "animate")).toEqual(ANIMATE_DEFAULTS);
        expect(validateAnimate({ strength: 0.6 }, "animate")).toEqual({ strength: 0.6, speed: 1 });
        expect(validateAnimate({ strength: 0.2504 }, "animate").strength).toBe(0.25);
        expect(normalizeAnimate({ strength: 0.0004, speed: 1.0006 })).toEqual({
            strength: 0,
            speed: 1.001,
        });
    });

    test("errors name the key path", () => {
        expect(pathOf(() => validateAnimate({ strength: 2 }, "animate"))).toBe("animate.strength");
        expect(pathOf(() => validateAnimate({ speed: 0.1 }, "animate"))).toBe("animate.speed");
        expect(pathOf(() => validateAnimate({ speed: Number.NaN }, "animate"))).toBe(
            "animate.speed",
        );
        expect(pathOf(() => validateAnimate({ strength: 1.0004 }, "animate"))).toBe(
            "animate.strength",
        );
        expect(pathOf(() => validateAnimate({ speed: 0.2496 }, "animate"))).toBe("animate.speed");
        expect(pathOf(() => validateAnimate({ wobble: 1 }, "animate"))).toBe("animate.wobble");
        expect(pathOf(() => validateAnimate("yes", "animate"))).toBe("animate");
    });
});

describe("the animate config key", () => {
    test("absent stays absent; {} is the defaults", () => {
        expect(resolveConfig({}).animate).toBeUndefined();
        expect(resolveConfig({ animate: {} }).animate).toEqual(ANIMATE_DEFAULTS);
        expect(pathOf(() => resolveConfig({ animate: { strength: -1 } }))).toBe("animate.strength");
    });

    test("it changes the hash only when present", () => {
        const none = configHash(resolveConfig({}));
        const on = configHash(resolveConfig({ animate: {} }));
        const strong = configHash(resolveConfig({ animate: { strength: 0.9 } }));
        expect(on).not.toBe(none);
        expect(strong).not.toBe(on);
    });
});

// Encoded before plan 5 (no `animate` in the payload): old links must decode and re-encode unchanged.
const OLD_LINK =
    "https://pen-icons.bearingkind.com/#v=1&c=eyJpY29ucyI6eyJsdWNpZGUiOlsiYmVsbCIsImNhbGVuZGFyIl0sInRhYmxlciI6IioifSwic2VlZCI6Im9sZC1saW5rIiwic2V0dGluZ3MiOnsicGF0Y2giOjAuMzUsInNwZWNrIjowLjQsInNwZWNrbGVzIjoxNDAsIndlYXIiOjAuMywid2lkdGgiOjIuNH0sInNpemVzIjpbMTYsMjRdLCJzdHlsZSI6InN0YW1wIn0";

describe("the tune URL", () => {
    test("an old link decodes without animate and re-encodes to the same string", () => {
        const p = decodeTuneFragment(new URL(OLD_LINK).hash);
        expect(p.animate).toBeUndefined();
        expect(encodeTuneUrl(p)).toBe(OLD_LINK);
    });

    test("animate survives a round trip and is checked", () => {
        const p = tunePayload(resolveConfig({ animate: { strength: 0.4 } }));
        expect(p.animate).toEqual({ strength: 0.4, speed: 1 });
        expect(decodeTuneFragment(new URL(encodeTuneUrl(p)).hash).animate).toEqual(p.animate);
        expect(tunePayload(resolveConfig({})).animate).toBeUndefined();
        expect(
            pathOf(() => validateTunePayload({ ...p, animate: { strength: 9, speed: 1 } })),
        ).toBe("animate.strength");
    });
});

const temps: string[] = [];
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

describe("the config writer", () => {
    const base = resolveConfig({
        style: "pen",
        seed: "app",
        sizes: [24],
        icons: { lucide: ["bell"] },
    });

    test("writes animate after sizes and loads back to it", async () => {
        const p = { ...tunePayload(base), animate: { strength: 0.4, speed: 2 } };
        const text = configSource(withTuned(base, p, []), "ts");
        expect(text.indexOf("animate: {")).toBeGreaterThan(text.indexOf("sizes:"));
        expect(text.indexOf("animate: {")).toBeLessThan(text.indexOf("icons:"));
        const dir = mkdtempSync(join(tmpdir(), "pen-icons-animate-"));
        temps.push(dir);
        stubPenIcons(dir);
        writeFileSync(join(dir, "pen-icons.config.ts"), text);
        const loaded = await loadConfig(dir);
        expect(loaded.config.animate).toEqual({ strength: 0.4, speed: 2 });
    });

    test("a payload without animate drops it", () => {
        const on = resolveConfig({ ...{ seed: "app" }, animate: {} });
        const tuned = withTuned(on, tunePayload(base), []);
        expect(tuned.animate).toBeUndefined();
        expect(configSource(tuned, "json")).not.toContain("animate");
    });
});
