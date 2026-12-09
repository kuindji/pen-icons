import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { devContext } from "../../configurator/dev-context.js";
import {
    addAll,
    isSelected,
    removeAll,
    type Selection,
    selectedIcons,
    setWholePack,
    strayOverrides,
    toggle,
} from "../../configurator/src/selection.js";
import {
    configSource,
    type PackInfo,
    resolveConfig,
    tunePayload,
    withTuned,
} from "../../src/index.js";
import { checkConfiguredIcons, openConfiguredPacks } from "../../src/node.js";

const repo = resolve(import.meta.dir, "../..");
const packs = await devContext(repo).packs();
const names = (id: string): string[] => packs.find((p) => p.id === id)?.names ?? [];

const sel = (icons: Selection["icons"], custom: Selection["custom"] = []): Selection => ({
    icons,
    custom,
});

describe("isSelected / toggle", () => {
    test("adding keeps lists sorted and unique; removing the last name removes the pack", () => {
        let s = sel({});
        s = toggle(s, "lucide", "calendar", names("lucide"));
        s = toggle(s, "lucide", "bell", names("lucide"));
        expect(s.icons).toEqual({ lucide: ["bell", "calendar"] });
        expect(isSelected(s, "lucide", "bell")).toBe(true);
        expect(isSelected(s, "lucide", "zoom-in")).toBe(false);
        s = toggle(s, "lucide", "bell", names("lucide"));
        s = toggle(s, "lucide", "calendar", names("lucide"));
        expect(s.icons).toEqual({});
    });

    test('removing one name from a "*" pack expands it; adding it back does not make "*" again', () => {
        const all = names("tabler");
        let s = sel({ tabler: "*" });
        expect(isSelected(s, "tabler", "calendar")).toBe(true);
        s = toggle(s, "tabler", "calendar", all);
        expect(s.icons.tabler).toEqual(all.filter((n) => n !== "calendar"));
        expect(isSelected(s, "tabler", "calendar")).toBe(false);
        s = toggle(s, "tabler", "calendar", all);
        expect(s.icons.tabler).toEqual([...all].sort());
        expect(s.icons.tabler).not.toBe("*");
    });

    test("the input is never changed", () => {
        const s = sel({ lucide: ["bell"] }, ["ring"]);
        const copy = JSON.parse(JSON.stringify(s));
        toggle(s, "lucide", "calendar", names("lucide"));
        toggle(s, "custom", "ring", names("custom"));
        setWholePack(s, "lucide", true);
        expect(s).toEqual(copy);
    });

    test('custom names toggle only custom; a custom "*" expands like a pack', () => {
        let s = sel({ lucide: ["bell"] });
        s = toggle(s, "custom", "ring", names("custom"));
        expect(s).toEqual(sel({ lucide: ["bell"] }, ["ring"]));
        expect(isSelected(s, "custom", "ring")).toBe(true);
        s = toggle(s, "custom", "ring", names("custom"));
        expect(s.custom).toEqual([]);
        let star = sel({}, "*");
        expect(isSelected(star, "custom", "crossing")).toBe(true);
        star = toggle(star, "custom", "crossing", names("custom"));
        expect(star.custom).toEqual(names("custom").filter((n) => n !== "crossing"));
    });

    test('setWholePack writes "*" and its undo removes the pack', () => {
        let s = sel({ lucide: ["bell"], tabler: ["calendar"] });
        s = setWholePack(s, "lucide", true);
        expect(s.icons).toEqual({ lucide: "*", tabler: ["calendar"] });
        s = setWholePack(s, "lucide", false);
        expect(s.icons).toEqual({ tabler: ["calendar"] });
    });
});

describe("addAll / removeAll", () => {
    test("add every icon of a view at once; remove them again", () => {
        const view = [
            { pack: "lucide" as const, name: "zoom-in" },
            { pack: "tabler" as const, name: "calendar" },
            { pack: "custom" as const, name: "ring" },
            { pack: "lucide" as const, name: "bell" },
        ];
        const s = addAll(sel({ lucide: ["bell"] }), view);
        expect(s).toEqual(sel({ lucide: ["bell", "zoom-in"], tabler: ["calendar"] }, ["ring"]));
        expect(removeAll(s, view, packs)).toEqual(sel({}, []));
        // "*" packs stay "*" when adding, and expand when removing
        const star = addAll(sel({ tabler: "*" }, "*"), view);
        expect(star.icons.tabler).toBe("*");
        expect(star.custom).toBe("*");
        const less = removeAll(star, view.slice(1, 3), packs);
        expect(less.icons.tabler).toEqual(names("tabler").filter((n) => n !== "calendar"));
        expect(less.custom).toEqual(names("custom").filter((n) => n !== "ring"));
    });
});

describe("selectedIcons", () => {
    test('PACK_IDS order, "*" expanded, custom last', () => {
        const got = selectedIcons(
            sel({ "tabler-filled": ["star"], tabler: "*", lucide: ["bell"] }, ["ring"]),
            packs,
        );
        expect(got.unavailable).toEqual([]);
        expect(got.icons[0]).toEqual({ pack: "lucide", name: "bell" });
        expect(got.icons.slice(1, -2)).toEqual(
            names("tabler").map((name) => ({ pack: "tabler", name })),
        );
        expect(got.icons.slice(-2)).toEqual([
            { pack: "tabler-filled", name: "star" },
            { pack: "custom", name: "ring" },
        ]);
    });

    test('a "*" pack listed with an error, or absent, is unavailable', () => {
        const broken: PackInfo[] = packs.map((p) =>
            p.id === "tabler" ? { ...p, names: [], error: "cannot list" } : p,
        );
        const without = packs.filter((p) => p.id !== "custom");
        const a = selectedIcons(sel({ tabler: "*", lucide: ["bell"] }), broken);
        expect(a.icons).toEqual([{ pack: "lucide", name: "bell" }]);
        expect(a.unavailable).toEqual([{ pack: "tabler", error: "cannot list" }]);
        const b = selectedIcons(sel({}, "*"), without);
        expect(b.icons).toEqual([]);
        expect(b.unavailable.map((u) => u.pack)).toEqual(["custom"]);
        expect(b.unavailable[0]?.error ?? "").not.toBe("");
    });
});

describe("strayOverrides", () => {
    const overrides = { "lucide/bell": { hatch: "none" as const } };

    test("an override of a deselected icon is stray; selected again, it is not", () => {
        let s = sel({ lucide: ["bell", "calendar"] });
        expect(strayOverrides(s, overrides, packs)).toEqual([]);
        s = toggle(s, "lucide", "bell", names("lucide"));
        expect(strayOverrides(s, overrides, packs)).toEqual(["lucide/bell"]);
        s = toggle(s, "lucide", "bell", names("lucide"));
        expect(strayOverrides(s, overrides, packs)).toEqual([]);
    });

    test('under a "*" pack only listed names are covered; custom "*" too', () => {
        const o = {
            "custom/ring": { hatch: "all" as const },
            "custom/nope": { hatch: "all" as const },
            "tabler/calendar": { hatch: "none" as const },
            "tabler/not-a-tabler-icon": { hatch: "none" as const },
        };
        expect(strayOverrides(sel({ tabler: "*" }, "*"), o, packs)).toEqual([
            "custom/nope",
            "tabler/not-a-tabler-icon",
        ]);
    });

    test('a "*" pack that failed to list, or whose package is missing, reports none', () => {
        const o = {
            "tabler/whatever": { hatch: "none" as const },
            "custom/x": { hatch: "all" as const },
        };
        const broken: PackInfo[] = packs
            .filter((p) => p.id !== "custom")
            .map((p) => (p.id === "tabler" ? { ...p, names: [], error: "cannot list" } : p));
        expect(strayOverrides(sel({ tabler: "*" }, "*"), o, broken)).toEqual([]);
    });

    test("agrees with generate's own check on a saved config", async () => {
        const base = resolveConfig({
            seed: "s",
            icons: { lucide: ["bell", "calendar"] },
            custom: { dir: "tests/fixtures/custom" },
            overrides: { "lucide/bell": { hatch: "none" }, "custom/ring": { hatch: "all" } },
            out: { dir: "out", targets: ["svg"] },
        });
        const payload = tunePayload(base);
        const strays = async (s: Selection): Promise<string[]> => {
            // what a save writes, read back as generate reads it
            const text = configSource(
                withTuned(base, { ...payload, icons: s.icons }, s.custom),
                "json",
            );
            const config = resolveConfig(JSON.parse(text));
            const opened = await openConfiguredPacks(config, config.icons ?? {}, repo);
            const checks = checkConfiguredIcons(config, opened, {
                targets: config.out.targets,
                components: false,
                strayOverrides: true,
            });
            return checks.stray
                .map((f) => (f.kind === "icon" ? `${f.pack}/${f.name}` : "?"))
                .sort();
        };
        for (const s of [
            sel({ lucide: ["bell", "calendar"] }, ["ring"]),
            sel({ lucide: ["calendar"] }, ["ring"]),
            sel({ lucide: "*" }, "*"),
            sel({ tabler: ["calendar"] }, []),
        ])
            expect(await strays(s)).toEqual(strayOverrides(s, base.overrides, packs));
        expect(
            strayOverrides(sel({ lucide: ["calendar"] }, ["ring"]), base.overrides, packs),
        ).toEqual(["lucide/bell"]);
    });
});
