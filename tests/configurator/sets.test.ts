import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { devContext } from "../../configurator/dev-context.js";
import { PAGE_SIZE, pageOf, viewIcons } from "../../configurator/src/sets.js";
import { defaultView, type View } from "../../configurator/src/state.js";

const ctx = devContext(resolve(import.meta.dir, "../.."));
const packs = await ctx.packs();
const sets = await ctx.sets();
const names = (id: string): string[] => packs.find((p) => p.id === id)?.names ?? [];

const view = (over: Partial<View>): View => ({ ...defaultView(["svg"]), ...over });

describe("viewIcons", () => {
    test('the selection: each pack in order, "*" expanded to the pack\'s names, then custom names', () => {
        const icons = viewIcons(
            view({}),
            { lucide: ["bell", "calendar"], tabler: "*" },
            ["ring"],
            sets,
            packs,
        );
        expect(icons.slice(0, 2)).toEqual([
            { pack: "lucide", name: "bell" },
            { pack: "lucide", name: "calendar" },
        ]);
        expect(icons.slice(2, -1)).toEqual(
            names("tabler").map((name) => ({ pack: "tabler", name })),
        );
        expect(icons.at(-1)).toEqual({ pack: "custom", name: "ring" });
        expect(names("tabler").length).toBeGreaterThan(1000);
    });

    test('custom "*" expands from the custom pack', () => {
        const icons = viewIcons(view({}), {}, "*", sets, packs);
        expect(icons).toEqual(names("custom").map((name) => ({ pack: "custom", name })));
        expect(icons.length).toBeGreaterThan(0);
    });

    test("a set id returns that set's icons", () => {
        const sample = sets.find((s) => s.id === "sample-lucide");
        expect(sample?.icons.length).toBeGreaterThan(0);
        expect(viewIcons(view({ set: "sample-lucide" }), {}, [], sets, packs)).toEqual(
            sample?.icons ?? [],
        );
    });

    test("pack:<id> returns all the pack's names", () => {
        const icons = viewIcons(view({ set: "pack:lucide" }), {}, [], sets, packs);
        expect(icons).toEqual(names("lucide").map((name) => ({ pack: "lucide", name })));
    });

    test("the filter (any case) finds names past the first page, and page 0 shows them", () => {
        const all = names("lucide");
        const firstZoom = all.findIndex((n) => n.includes("zoom"));
        expect(firstZoom).toBeGreaterThan(PAGE_SIZE);
        const icons = viewIcons(view({ set: "pack:lucide", filter: "ZoOm" }), {}, [], sets, packs);
        expect(icons.length).toBeGreaterThan(0);
        expect(icons.every((i) => i.name.includes("zoom"))).toBe(true);
        const page = pageOf(icons, 0);
        expect(page.icons).toEqual(icons.slice(0, PAGE_SIZE));
        expect(page.icons.some((i) => i.name === all[firstZoom])).toBe(true);
    });

    test("unknown ids give nothing", () => {
        for (const set of ["nope", "pack:nope", "pack:"])
            expect(viewIcons(view({ set }), { lucide: ["bell"] }, [], sets, packs)).toEqual([]);
    });
});

describe("pageOf", () => {
    const icons = (n: number) =>
        Array.from({ length: n }, (_, i) => ({ pack: "lucide" as const, name: `i${i}` }));

    test("pages of PAGE_SIZE, with more while there is a next page", () => {
        expect(PAGE_SIZE).toBe(120);
        const all = icons(250);
        expect(pageOf(all, 0)).toEqual({ icons: all.slice(0, 120), more: true, page: 0 });
        expect(pageOf(all, 1)).toEqual({ icons: all.slice(120, 240), more: true, page: 1 });
        expect(pageOf(all, 2)).toEqual({ icons: all.slice(240), more: false, page: 2 });
    });

    test("a page past the end clamps to the last page; empty is page 0", () => {
        expect(pageOf(icons(10), 3)).toEqual({ icons: icons(10), more: false, page: 0 });
        expect(pageOf(icons(250), 9).page).toBe(2);
        expect(pageOf([], 4)).toEqual({ icons: [], more: false, page: 0 });
        expect(pageOf(icons(10), -2).page).toBe(0);
    });
});
