import { describe, expect, test } from "bun:test";
import { base64ToUtf8, utf8ToBase64 } from "../src/base64.js";
import { ConfigError } from "../src/config/errors.js";
import { resolveConfig } from "../src/config/schema.js";
import {
    decodeTuneFragment,
    encodeTuneUrl,
    TUNE_URL,
    type TunePayload,
    tunePayload,
    validateTunePayload,
} from "../src/config/url.js";
import { PEN_DEFAULTS } from "../src/styles/pen/style.js";

const payload: TunePayload = {
    style: "pen",
    settings: { ...PEN_DEFAULTS, wobble: 0.3 },
    seed: "my-app",
    sizes: [16, 24],
    icons: { lucide: ["calendar", "settings"], "tabler-filled": "*" },
};

function configError(f: () => unknown): ConfigError {
    try {
        f();
    } catch (e) {
        if (e instanceof ConfigError) return e;
        throw e;
    }
    throw new Error("expected a ConfigError");
}

const fragmentOf = (json: string): string =>
    `#v=1&c=${utf8ToBase64(json).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;

describe("base64", () => {
    test("round-trips UTF-8 with the standard alphabet and padding", () => {
        expect(utf8ToBase64("hi")).toBe("aGk=");
        for (const s of ["", "a", "сид", "🖊️ pen", "x".repeat(70000)])
            expect(base64ToUtf8(utf8ToBase64(s))).toBe(s);
    });
});

describe("tune URL", () => {
    test("round trip, with and without sizes", () => {
        const url = encodeTuneUrl(payload);
        expect(url.startsWith(`${TUNE_URL}#v=1&c=`)).toBe(true);
        expect(url.slice(url.indexOf("&c=") + 3)).toMatch(/^[A-Za-z0-9_-]+$/);
        expect(decodeTuneFragment(new URL(url).hash)).toEqual(payload);
        const { sizes: _, ...unsized } = payload;
        const decoded = decodeTuneFragment(new URL(encodeTuneUrl(unsized)).hash);
        expect(decoded).toEqual(unsized);
        expect("sizes" in decoded).toBe(false);
        // the fragment also decodes without its #
        expect(decodeTuneFragment(new URL(url).hash.slice(1))).toEqual(payload);
    });

    test("key order does not change the encoding", () => {
        const reordered: TunePayload = {
            icons: { "tabler-filled": "*", lucide: ["calendar", "settings"] },
            sizes: [16, 24],
            seed: "my-app",
            settings: Object.fromEntries(
                Object.entries({ ...PEN_DEFAULTS, wobble: 0.3 }).reverse(),
            ),
            style: "pen",
        };
        expect(encodeTuneUrl(reordered)).toBe(encodeTuneUrl(payload));
    });

    test("tunePayload drops custom icons and unset sizes", () => {
        const c = resolveConfig({
            seed: "s",
            icons: { lucide: ["calendar"], custom: ["logo"] },
            custom: { dir: "icons" },
            out: { dir: "x", targets: ["svg"] },
        });
        const p = tunePayload(c);
        expect(p).toEqual({
            style: "pen",
            settings: PEN_DEFAULTS,
            seed: "s",
            icons: { lucide: ["calendar"] },
        });
        expect("custom" in p.icons).toBe(false);
        expect("sizes" in p).toBe(false);
        const sized = resolveConfig({
            sizes: [24],
            icons: {},
            out: { dir: "x", targets: ["svg"] },
        });
        expect(tunePayload(sized).sizes).toEqual([24]);
    });

    test("tunePayload of a config without icons has none, and survives the URL", () => {
        const p = tunePayload(resolveConfig({ seed: "s" }));
        expect(p.icons).toEqual({});
        expect(decodeTuneFragment(new URL(encodeTuneUrl(p)).hash)).toEqual(p);
    });

    test("decoding refuses custom icons, other versions and bad settings", () => {
        const custom = JSON.stringify({ ...payload, icons: { custom: ["logo"] } });
        expect(configError(() => decodeTuneFragment(fragmentOf(custom))).path).toBe("icons.custom");
        const v2 = fragmentOf(JSON.stringify(payload)).replace("v=1", "v=2");
        expect(() => decodeTuneFragment(v2)).toThrow(ConfigError);
        const wobble = JSON.stringify({ ...payload, settings: { wobble: 9 } });
        expect(configError(() => decodeTuneFragment(fragmentOf(wobble))).path).toBe(
            "settings.wobble",
        );
        const extra = JSON.stringify({ ...payload, out: { dir: "x" } });
        expect(configError(() => decodeTuneFragment(fragmentOf(extra))).path).toBe("out");
        for (const bad of [
            "",
            "#c=abc",
            "#v=1",
            "#v=1&c=!!",
            "#v=1&c=e30&c=e30",
            fragmentOf("{nope"),
        ])
            expect(() => decodeTuneFragment(bad)).toThrow(ConfigError);
        // invalid UTF-8 (a lone continuation byte)
        expect(() => decodeTuneFragment("#v=1&c=gA")).toThrow(ConfigError);
    });

    test("a non-ASCII seed round-trips", () => {
        const p = { ...payload, seed: "сид" };
        expect(decodeTuneFragment(new URL(encodeTuneUrl(p)).hash)).toEqual(p);
    });

    test("only http and https bases; a query is kept and a fragment replaced", () => {
        expect(configError(() => encodeTuneUrl(payload, "javascript:alert(1)")).path).toBe("url");
        expect(configError(() => encodeTuneUrl(payload, "not a url")).path).toBe("url");
        const url = new URL(encodeTuneUrl(payload, "https://x/?a=1#old"));
        expect(url.search).toBe("?a=1");
        expect(url.hash.startsWith("#v=1&c=")).toBe(true);
        expect(decodeTuneFragment(url.hash)).toEqual(payload);
        expect(
            encodeTuneUrl(payload, "http://localhost:3000/tune").startsWith(
                "http://localhost:3000/tune#v=1&c=",
            ),
        ).toBe(true);
    });

    test("validateTunePayload returns the canonical shape", () => {
        const p = validateTunePayload({
            style: "pen",
            settings: {},
            seed: "pen-icons",
            icons: { lucide: ["b", "a", "a"] },
        });
        expect(p).toEqual({
            style: "pen",
            settings: PEN_DEFAULTS,
            seed: "pen-icons",
            icons: { lucide: ["a", "b"] },
        });
    });
});

describe("review repros", () => {
    test("a payload must carry style, settings, seed and icons", () => {
        expect(configError(() => decodeTuneFragment("#v=1&c=e30")).path).toBe("style");
        for (const key of ["style", "settings", "seed", "icons"]) {
            const { [key as keyof TunePayload]: _, ...rest } = payload;
            expect(configError(() => validateTunePayload(rest)).path).toBe(key);
        }
    });

    test("a leading BOM survives base64", () => {
        expect(base64ToUtf8(utf8ToBase64("﻿hi"))).toBe("﻿hi");
    });
});
