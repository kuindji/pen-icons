import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigError } from "../../src/config/errors.js";
import { loadConfig } from "../../src/config/load.js";
import {
    type ConfigFormat,
    configFormatOf,
    configSource,
    resolveConfig,
    validateTunePayload,
    withTuned,
} from "../../src/index.js";
import { stubPenIcons } from "../stub-package.js";

const temps: string[] = [];
const temp = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-source-"));
    temps.push(dir);
    return dir;
};
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

const stamp = resolveConfig({ style: "stamp", seed: "app", icons: { lucide: ["bell"] } });

describe("configSource", () => {
    test("a .ts file: defineConfig, every setting, only the keys that are set", () => {
        expect(configSource(stamp, "ts")).toBe(
            `import { defineConfig } from "pen-icons";

export default defineConfig({
    style: "stamp",
    settings: {
        width: 2.4,
        wear: 0.22,
        speckles: 140,
        speck: 0.4,
        patch: 0.35,
    },
    seed: "app",
    icons: {
        lucide: ["bell"],
    },
});
`,
        );
    });

    test("a .json file is the same object as indented JSON", () => {
        expect(configSource(stamp, "json")).toBe(
            `{
    "style": "stamp",
    "settings": {
        "width": 2.4,
        "wear": 0.22,
        "speckles": 140,
        "speck": 0.4,
        "patch": 0.35
    },
    "seed": "app",
    "icons": {
        "lucide": [
            "bell"
        ]
    }
}
`,
        );
    });

    test("quoted keys, a long list on many lines, out with idPrefix, types false", () => {
        const many = Array.from({ length: 20 }, (_, i) => `icon-${i}`);
        const c = resolveConfig({
            icons: { "tabler-filled": many, custom: "*" },
            custom: { dir: "svg" },
            overrides: { "lucide/bell": { hatch: [2, 0] } },
            out: { idPrefix: "app" },
            types: false,
        });
        const text = configSource(c, "mjs");
        expect(text).toContain(`    icons: {\n        "tabler-filled": [\n            "icon-0",\n`);
        expect(text).toContain(`        custom: "*",\n`);
        expect(text).toContain(`    custom: {\n        dir: "svg",\n    },\n`);
        expect(text).toContain(
            `    overrides: {\n        "lucide/bell": {\n            hatch: [0, 2],\n`,
        );
        expect(text).toContain(`    out: {\n        idPrefix: "app",\n    },\n`);
        expect(text).toContain(`    types: false,\n});\n`);
    });
});

describe("withTuned", () => {
    const base = resolveConfig({
        style: "stamp",
        seed: "old",
        icons: { lucide: ["x"] },
        custom: { dir: "./svg-src" },
        overrides: { "lucide/bell": { hatch: "none" } },
        out: { dir: "icons", targets: ["svg", "react"], idPrefix: "app" },
        types: false,
    });
    const many = Array.from({ length: 20 }, (_, i) => `icon-${i}`);
    const payload = validateTunePayload({
        style: "pen",
        settings: { wobble: 0.4, hatch: { angle: 30 } },
        seed: "tuned",
        sizes: [24, 16],
        icons: { lucide: ["calendar", "bell", ...many], tabler: "*" },
    });

    const FORMATS: ConfigFormat[] = ["ts", "mjs", "js", "json"];
    for (const format of FORMATS)
        for (const types of [false, "types/icons.d.ts"] as const)
            test(`the written .${format} file loads back to the tuned config (types ${types})`, async () => {
                const dir = temp();
                stubPenIcons(dir);
                const c = { ...base, types: types === false ? null : types };
                const file = join(dir, `pen-icons.config.${format}`);
                writeFileSync(file, configSource(withTuned(c, payload, ["logo"]), format));
                const { config } = await loadConfig(dir);
                expect(config.style.name).toBe("pen");
                expect(config.style.settings).toEqual(payload.settings);
                expect(config.seed).toBe("tuned");
                expect(config.sizes).toEqual([16, 24]);
                expect(config.icons).toEqual({
                    lucide: ["bell", "calendar", ...many].sort(),
                    tabler: "*",
                    custom: ["logo"],
                });
                expect(config.customDir).toBe("./svg-src");
                expect(config.overrides).toEqual({ "lucide/bell": { hatch: "none" } });
                expect(config.out).toEqual({
                    dir: "icons",
                    targets: ["svg", "react"],
                    idPrefix: "app",
                });
                expect(config.types).toBe(types === false ? null : types);
            });

    test("custom icons: sorted, or the whole folder", () => {
        expect(withTuned(base, payload, ["b", "a", "b"]).icons?.custom).toEqual(["a", "b"]);
        expect(withTuned(base, payload, "*").icons?.custom).toBe("*");
        expect(configSource(withTuned(base, payload, "*"), "ts")).toContain(
            `        custom: "*",\n`,
        );
        expect(withTuned(base, payload, []).icons?.custom).toBeUndefined();
    });

    test("an empty selection: no icons when the config had none, an empty list when it had some", () => {
        const empty = { ...payload, icons: {} };
        const without = resolveConfig({});
        expect(withTuned(without, empty, []).icons).toBeUndefined();
        expect(withTuned(base, empty, []).icons).toEqual({});
        expect(configSource(withTuned(base, empty, []), "ts")).toContain(`    icons: {},\n`);
    });

    test("sizes left unset by the payload are unset", () => {
        const { sizes: _, ...noSizes } = payload;
        const c = withTuned({ ...base, sizes: [32] }, noSizes, []);
        expect(c.sizes).toBeUndefined();
        expect(configSource(c, "ts")).not.toContain("sizes");
    });

    test("an empty pack list stays when the selection is not empty", () => {
        const c = resolveConfig({ icons: { lucide: [], tabler: ["bell"] } });
        const tuned = withTuned(c, { ...payload, icons: { lucide: [], tabler: ["bell"] } }, []);
        expect(tuned.icons).toEqual({ lucide: [], tabler: ["bell"] });
        expect(withTuned(c, { ...payload, icons: { lucide: [] } }, []).icons).toEqual({});
    });

    test("a payload made by hand is resolved: sizes sorted, bad values refused", () => {
        const raw = { ...payload, sizes: [24, 16, 24] };
        expect(withTuned(base, raw, []).sizes).toEqual([16, 24]);
        expect(() => withTuned(base, { ...payload, sizes: [] }, [])).toThrow(ConfigError);
        expect(() => withTuned(base, { ...payload, seed: 1 as unknown as string }, [])).toThrow(
            ConfigError,
        );
    });

    test("custom icons need custom.dir", () => {
        expect(() => withTuned(resolveConfig({}), payload, ["logo"])).toThrow(ConfigError);
    });
});

describe("configFormatOf", () => {
    test("by the extension alone", () => {
        expect(configFormatOf("x/pen-icons.config.mjs")).toBe("mjs");
        expect(configFormatOf("pen-icons.config.ts")).toBe("ts");
        expect(configFormatOf("a.js")).toBe("js");
        expect(configFormatOf("/p/a.json")).toBe("json");
        expect(() => configFormatOf("a.yaml")).toThrow(ConfigError);
        expect(() => configFormatOf("ts")).toThrow(ConfigError);
    });
});
