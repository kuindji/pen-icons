import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { ConfigError } from "../src/config/errors.js";
import { CONFIG_FILES, loadConfig } from "../src/config/load.js";
import { defineConfig, resolveConfig } from "../src/config/schema.js";
import { PEN_DEFAULTS } from "../src/styles/pen/style.js";

const repo = resolve(import.meta.dir, "..");
const temps: string[] = [];
const temp = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-config-"));
    temps.push(dir);
    return dir;
};
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

const minimal = { icons: { lucide: ["calendar"] }, out: { dir: "x", targets: ["svg"] } };
// SHA-256 of {"customDir":null,"icons":{"lucide":["calendar"]},"idPrefix":"pi",…} (computed outside this package)
const PINNED_HASH = "de775426f539c627657f26b9f2294af4cea830dad31d469e883a367832ff0e24";

function configError(f: () => unknown): ConfigError {
    try {
        f();
    } catch (e) {
        if (e instanceof ConfigError) return e;
        throw e;
    }
    throw new Error("expected a ConfigError");
}

async function configErrorAsync(p: Promise<unknown>): Promise<ConfigError> {
    try {
        await p;
    } catch (e) {
        if (e instanceof ConfigError) return e;
        throw e;
    }
    throw new Error("expected a ConfigError");
}

const pathOf = (raw: unknown): string => configError(() => resolveConfig(raw)).path;

describe("resolveConfig", () => {
    test("a minimal config takes the defaults", () => {
        const c = resolveConfig(minimal);
        expect(c.schema).toBe(1);
        expect(c.style.name).toBe("pen");
        expect(c.style.settings).toEqual(PEN_DEFAULTS);
        expect(c.seed).toBe("pen-icons");
        expect(c.sizes).toBeUndefined();
        expect(c.icons).toEqual({ lucide: ["calendar"] });
        expect(c.customDir).toBeUndefined();
        expect(c.overrides).toEqual({});
        expect(c.out).toEqual({ dir: "x", targets: ["svg"], idPrefix: "pi" });
    });

    test("defineConfig is the identity", () => {
        const c = defineConfig({ icons: {}, out: { dir: "x", targets: ["react"] } });
        expect(defineConfig(c)).toBe(c);
    });

    test("a full config", () => {
        const c = resolveConfig({
            schema: 1,
            style: "pen",
            settings: { wobble: 0.25, hatch: { angle: 45 } },
            seed: "my-app",
            sizes: [24, 16, 24],
            icons: {
                lucide: ["settings", "calendar", "calendar"],
                "tabler-filled": "*",
                custom: ["logo"],
            },
            custom: { dir: "./icons-src" },
            overrides: {
                "lucide/calendar": { hatch: [3, 1, 3] },
                "tabler-filled/heart": { hatch: "none" },
            },
            out: {
                dir: "./src/icons",
                targets: ["svg", "react", "react-native"],
                idPrefix: "app-1",
            },
        });
        expect(c.style.settings).toEqual({
            ...PEN_DEFAULTS,
            wobble: 0.25,
            hatch: { ...PEN_DEFAULTS.hatch, angle: 45 },
        });
        expect(c.sizes).toEqual([16, 24]);
        expect(c.icons).toEqual({
            lucide: ["calendar", "settings"],
            "tabler-filled": "*",
            custom: ["logo"],
        });
        expect(c.customDir).toBe("./icons-src");
        expect(c.overrides).toEqual({
            "lucide/calendar": { hatch: [1, 3] },
            "tabler-filled/heart": { hatch: "none" },
        });
        expect(c.out.idPrefix).toBe("app-1");
    });

    test("typos and bad values name their key path", () => {
        expect(pathOf({ ...minimal, settings: { wobbel: 1 } })).toBe("settings.wobbel");
        expect(pathOf({ ...minimal, out: { dir: "x", target: ["svg"] } })).toBe("out.target");
        expect(pathOf({ ...minimal, icons: { feather: [] } })).toBe("icons.feather");
        expect(pathOf({ ...minimal, icons: { lucide: ["../x"] } })).toBe("icons.lucide.0");
        expect(pathOf({ ...minimal, sizes: [4] })).toBe("sizes.0");
        expect(pathOf({ ...minimal, sizes: [] })).toBe("sizes");
        expect(pathOf({ ...minimal, icons: { custom: ["a"] } })).toBe("custom.dir");
        expect(pathOf({ ...minimal, overrides: { lucide: {} } })).toBe("overrides.lucide");
        expect(pathOf({ ...minimal, overrides: { "feather/clock": {} } })).toBe(
            "overrides.feather/clock",
        );
        expect(pathOf({ ...minimal, overrides: { "lucide/calendar": { hatc: "none" } } })).toBe(
            "overrides.lucide/calendar.hatc",
        );
        expect(pathOf({ ...minimal, overrides: { "lucide/calendar": { hatch: [-1] } } })).toBe(
            "overrides.lucide/calendar.hatch.0",
        );
        expect(pathOf({ ...minimal, colour: "red" })).toBe("colour");
        expect(pathOf({ ...minimal, schema: 2 })).toBe("schema");
        expect(pathOf({ ...minimal, style: "pencil" })).toBe("style");
        expect(pathOf({ ...minimal, seed: 3 })).toBe("seed");
        expect(pathOf({ ...minimal, custom: { dir: "a", extra: 1 } })).toBe("custom.extra");
        expect(pathOf({ ...minimal, out: { dir: "x", targets: [] } })).toBe("out.targets");
        expect(pathOf({ ...minimal, out: { dir: "x", targets: ["svg", "vue"] } })).toBe(
            "out.targets.1",
        );
        expect(pathOf({ ...minimal, out: { dir: "x", targets: ["svg", "svg"] } })).toBe(
            "out.targets.1",
        );
        expect(pathOf({ ...minimal, out: { dir: "x", targets: ["svg"], idPrefix: "Pi" } })).toBe(
            "out.idPrefix",
        );
        expect(pathOf({ ...minimal, out: { dir: "", targets: ["svg"] } })).toBe("out.dir");
        expect(pathOf({ out: minimal.out })).toBe("icons");
        expect(pathOf({ icons: minimal.icons })).toBe("out");
        expect(pathOf({ ...minimal, seed: undefined })).toBe("seed");
        expect(pathOf([])).toBe("");
    });
});

describe("loadConfig", () => {
    const tsConfig = (dir: string, extra = ""): string => {
        const index = relative(dir, join(repo, "src/index.ts"));
        return [
            `import { defineConfig } from "./${index}";`,
            `export default defineConfig({`,
            `    seed: "ts-seed",${extra}`,
            `    icons: { lucide: ["calendar"] },`,
            `    out: { dir: "x", targets: ["svg"] },`,
            `});`,
        ].join("\n");
    };

    test("a .ts config by file: baseDir, hash, and no files left behind", async () => {
        const root = temp();
        const sub = join(root, "sub");
        mkdirSync(sub);
        writeFileSync(join(sub, "pen-icons.config.ts"), tsConfig(sub));
        const cache = join(repo, "node_modules/.cache");
        const cacheBefore = existsSync(cache) ? readdirSync(cache, { recursive: true }) : [];
        const loaded = await loadConfig(root, "sub/pen-icons.config.ts");
        expect(loaded.path).toBe(join(sub, "pen-icons.config.ts"));
        expect(loaded.baseDir).toBe(sub);
        expect(loaded.config.seed).toBe("ts-seed");
        expect(loaded.hash).toMatch(/^[0-9a-f]{64}$/);
        expect(readdirSync(root, { recursive: true }).sort()).toEqual([
            "sub",
            join("sub", "pen-icons.config.ts"),
        ]);
        const cacheAfter = existsSync(cache) ? readdirSync(cache, { recursive: true }) : [];
        expect(cacheAfter).toEqual(cacheBefore);
    });

    test("the hash ignores key order and follows targets", async () => {
        const a = temp();
        const b = temp();
        const c = temp();
        const write = (dir: string, v: unknown): void =>
            writeFileSync(join(dir, "pen-icons.config.json"), JSON.stringify(v));
        write(a, { seed: "s", settings: { hatch: { angle: 10, spacing: 2 } }, ...minimal });
        write(b, { ...minimal, settings: { hatch: { spacing: 2, angle: 10 } }, seed: "s" });
        write(c, {
            seed: "s",
            settings: { hatch: { angle: 10, spacing: 2 } },
            ...minimal,
            out: { ...minimal.out, targets: ["react"] },
        });
        const [ha, hb, hc] = await Promise.all(
            [a, b, c].map(async (d) => (await loadConfig(d)).hash),
        );
        expect(ha).toBe(hb!);
        expect(hc).not.toBe(ha!);
    });

    test("no config file names the four file names", async () => {
        const e = await configErrorAsync(loadConfig(temp()));
        expect(e.path).toBe("");
        for (const name of [
            "pen-icons.config.ts",
            "pen-icons.config.mjs",
            "pen-icons.config.js",
            "pen-icons.config.json",
        ])
            expect(e.message).toContain(name);
        expect(CONFIG_FILES).toHaveLength(4);
    });

    test("malformed JSON names the file", async () => {
        const dir = temp();
        writeFileSync(join(dir, "pen-icons.config.json"), "{ nope");
        const e = await configErrorAsync(loadConfig(dir));
        expect(e.path).toBe("");
        expect(e.message).toContain(join(dir, "pen-icons.config.json"));
    });

    test("a .ts config that throws names the file and the error", async () => {
        const dir = temp();
        writeFileSync(
            join(dir, "pen-icons.config.ts"),
            'throw new Error("boom");\nexport default {};',
        );
        const e = await configErrorAsync(loadConfig(dir));
        expect(e.path).toBe("");
        expect(e.message).toContain(join(dir, "pen-icons.config.ts"));
        expect(e.message).toContain("boom");
    });

    test("a default export that is not plain data, or none, is a ConfigError", async () => {
        const fn = temp();
        writeFileSync(
            join(fn, "pen-icons.config.mjs"),
            "export default { icons: {}, out: () => 1 };",
        );
        const notPlain = await configErrorAsync(loadConfig(fn));
        expect(notPlain.path).toBe("out");
        expect(notPlain.message).toContain(join(fn, "pen-icons.config.mjs"));
        const none = temp();
        writeFileSync(join(none, "pen-icons.config.mjs"), "export const x = 1;");
        expect((await configErrorAsync(loadConfig(none))).message).toContain("default export");
    });

    test("a resolution error keeps its path and names the file", async () => {
        const dir = temp();
        writeFileSync(
            join(dir, "pen-icons.config.json"),
            JSON.stringify({ ...minimal, seeed: "x" }),
        );
        const e = await configErrorAsync(loadConfig(dir));
        expect(e.path).toBe("seeed");
        expect(e.message).toContain(join(dir, "pen-icons.config.json"));
    });

    test("the first of the four names wins", async () => {
        const dir = temp();
        writeFileSync(
            join(dir, "pen-icons.config.json"),
            JSON.stringify({ ...minimal, seed: "json" }),
        );
        writeFileSync(
            join(dir, "pen-icons.config.mjs"),
            `export default ${JSON.stringify({ ...minimal, seed: "mjs" })};`,
        );
        expect((await loadConfig(dir)).config.seed).toBe("mjs");
    });

    for (const ext of ["mjs", "ts"]) {
        test(`an edited local import of a .${ext} config is not served stale`, async () => {
            const dir = temp();
            const seedFile = join(dir, `seed.${ext}`);
            writeFileSync(seedFile, 'export const seed = "one";');
            writeFileSync(
                join(dir, `pen-icons.config.${ext}`),
                `import { seed } from "./seed${ext === "ts" ? "" : ".mjs"}";\nexport default { seed, ...${JSON.stringify(minimal)} };`,
            );
            expect((await loadConfig(dir)).config.seed).toBe("one");
            writeFileSync(seedFile, 'export const seed = "two";');
            expect((await loadConfig(dir)).config.seed).toBe("two");
        });
    }
});

describe("review repros", () => {
    test("a config that never settles fails after the deadline", async () => {
        const dir = temp();
        writeFileSync(
            join(dir, "pen-icons.config.mjs"),
            "setInterval(() => {}, 1000);\nawait new Promise(() => {});\nexport default {};",
        );
        const e = await configErrorAsync(loadConfig(dir, undefined, { timeoutMs: 500 }));
        expect(e.path).toBe("");
        expect(e.message).toContain("pen-icons.config.mjs");
    });

    test("a Map in a config file is not plain data", async () => {
        const dir = temp();
        writeFileSync(
            join(dir, "pen-icons.config.mjs"),
            `export default { ...${JSON.stringify(minimal)}, settings: new Map([["wobbel", 1]]) };`,
        );
        const e = await configErrorAsync(loadConfig(dir));
        expect(e.path).toBe("settings");
    });

    test("a class instance or a list with stray keys in a config file is not plain data", async () => {
        const cls = temp();
        writeFileSync(
            join(cls, "pen-icons.config.mjs"),
            `class S { get wobble() { return 0.5; } }\nexport default { ...${JSON.stringify(minimal)}, settings: new S() };`,
        );
        expect((await configErrorAsync(loadConfig(cls))).path).toBe("settings");
        const stray = temp();
        writeFileSync(
            join(stray, "pen-icons.config.mjs"),
            `export default { ...${JSON.stringify(minimal)}, sizes: Object.assign([24], { smal: 16 }) };`,
        );
        expect((await configErrorAsync(loadConfig(stray))).path).toBe("sizes.smal");
    });

    test("an override for an icon not listed resolves (generate reports it)", () => {
        const c = resolveConfig({
            ...minimal,
            overrides: { "lucide/settings": { hatch: "none" } },
        });
        expect(c.overrides).toEqual({ "lucide/settings": { hatch: "none" } });
    });

    test("an empty seed is a seed", () => {
        expect(resolveConfig({ ...minimal, seed: "" }).seed).toBe("");
    });

    test("the hash of the minimal config is pinned", async () => {
        const dir = temp();
        writeFileSync(join(dir, "pen-icons.config.json"), JSON.stringify(minimal));
        expect((await loadConfig(dir)).hash).toBe(PINNED_HASH);
    });

    test("a Map passed to resolveConfig is not an object", () => {
        expect(pathOf({ ...minimal, icons: new Map([["lucide", ["calendar"]]]) })).toBe("icons");
    });
});
