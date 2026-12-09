import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { devContext } from "../../configurator/dev-context.js";
import {
    type BundleRequest,
    bundleCheck,
    bundleFileCount,
    bundleFiles,
    configDownload,
    iconFile,
    type PackMeta,
    pageConfig,
    pageConfigInput,
    rawConfig,
    runBundle,
} from "../../configurator/src/bundle.js";
import { type DrawJob, drawOne } from "../../configurator/src/draw-job.js";
import { defaultView, type PageState } from "../../configurator/src/state.js";
import { fixtureSvg } from "../../scripts/fixture.js";
import {
    buildOutputs,
    configHashInput,
    type DrawnIcon,
    drawIcon,
    drawRequestFor,
    type ResolvedConfig,
    resolveConfig,
    STAMP_DEFAULTS,
    svgFiles,
    type TuneInitial,
} from "../../src/index.js";
import { configHash, loadConfig } from "../../src/config/load.js";
import { openConfiguredPacks } from "../../src/node.js";
import { stubPenIcons } from "../stub-package.js";
import { readZip } from "./read-zip.js";

const repo = resolve(import.meta.dir, "../..");
const packInfo = await devContext(repo).packs();
const packs: PackMeta[] = packInfo.map(({ id, version, license }) => ({ id, version, license }));
const temps: string[] = [];
afterAll(() => {
    for (const d of temps) rmSync(d, { recursive: true, force: true });
});

const ICONS = [
    { pack: "lucide" as const, name: "calendar" },
    { pack: "tabler-filled" as const, name: "heart" },
    { pack: "custom" as const, name: "ring" },
];
const withSvg = ICONS.map((i) => ({ ...i, svg: fixtureSvg(i.pack, i.name) }));

const config = resolveConfig({
    style: "stamp",
    settings: STAMP_DEFAULTS,
    seed: "fixture",
    sizes: [16, 24],
    icons: { lucide: ["calendar"], "tabler-filled": ["heart"], custom: ["ring"] },
    custom: { dir: "tests/fixtures/custom" },
    overrides: { "lucide/calendar": { hatch: "none" } },
    out: { idPrefix: "app", targets: ["svg", "react", "react-native"] },
});

const drawn = (c: ResolvedConfig = config): DrawnIcon[] =>
    withSvg.map((i) => drawIcon(drawRequestFor(c, i.pack, i.name, i.svg)));

/** What generate writes for these icons: buildOutputs with the CLI's config hash and the used packs. */
function expected(icons: DrawnIcon[], c: ResolvedConfig = config): Map<string, string> {
    const used = new Set(icons.map((i) => i.pack));
    return buildOutputs(icons, {
        targets: c.out.targets ?? [],
        packs: Object.fromEntries(
            packs
                .filter((p) => used.has(p.id))
                .map((p) => [p.id, { version: p.version, license: p.license }]),
        ),
        configHash: configHash(c),
        generator: "pen-icons@9.9.9",
    });
}

describe("bundleFiles", () => {
    test("equals generate's files path by path and content by content (manifest hash included)", async () => {
        const icons = drawn();
        const files = await bundleFiles(icons, config, packs, "pen-icons@9.9.9");
        const want = expected(icons);
        expect([...files.keys()]).toEqual([...want.keys()]);
        for (const [path, content] of want) expect(files.get(path)).toBe(content);
        expect(files.get("pen-icons.manifest.json")).toContain(configHash(config));
    });
});

describe("bundleFiles: the packs NOTICE.md and the manifest name", () => {
    test("every configured pack that opened, as generate names them, even one with no icon drawn", async () => {
        const c = resolveConfig({
            seed: "fixture",
            icons: { lucide: ["calendar"], tabler: [] },
            out: { dir: "out", targets: ["svg"] },
        });
        const icons = [
            drawIcon(drawRequestFor(c, "lucide", "calendar", fixtureSvg("lucide", "calendar"))),
        ];
        // what generate opens for this config
        const opened = await openConfiguredPacks(c, c.icons ?? {}, repo);
        const want = buildOutputs(icons, {
            targets: ["svg"],
            packs: Object.fromEntries(
                [...opened.packs].map(([id, p]) => [
                    id,
                    { version: p.version, license: p.license },
                ]),
            ),
            configHash: configHash(c),
            generator: "g",
        });
        const files = await bundleFiles(icons, c, packs, "g");
        expect(files.get("NOTICE.md")).toBe(want.get("NOTICE.md"));
        expect(files.get("pen-icons.manifest.json")).toBe(want.get("pen-icons.manifest.json"));
        expect(want.get("NOTICE.md")).toContain("## tabler");
    });
});

describe("runBundle", () => {
    const request = (over: Partial<BundleRequest> = {}): BundleRequest => ({
        id: 7,
        config: rawConfig(config),
        packs,
        generator: "pen-icons@9.9.9",
        icons: withSvg,
        ...over,
    });

    test("the zip holds exactly those files; progress counts every icon", async () => {
        const progress: number[] = [];
        const reply = await runBundle(request(), (done, total) => {
            expect(total).toBe(3);
            progress.push(done);
        });
        if (!("zip" in reply)) throw new Error(JSON.stringify(reply));
        expect(reply.id).toBe(7);
        expect(reply.failed).toEqual([]);
        expect(progress).toEqual([1, 2, 3]);
        const entries = readZip(reply.zip);
        const want = expected(drawn());
        expect([...entries.keys()]).toEqual([...want.keys()]);
        for (const [path, content] of want) expect(entries.get(path)).toBe(content);
    });

    test("an icon that cannot be drawn is left out and listed", async () => {
        const reply = await runBundle(
            request({ icons: [...withSvg, { pack: "lucide", name: "broken", svg: "<nope" }] }),
            () => {},
        );
        if (!("zip" in reply)) throw new Error(JSON.stringify(reply));
        expect(reply.failed.map((f) => f.key)).toEqual(["lucide/broken"]);
        expect(reply.failed[0]?.error ?? "").not.toBe("");
        expect([...readZip(reply.zip).keys()]).toEqual([...expected(drawn()).keys()]);
    });

    test("over the zip's entry limit: the error, and nothing drawn", async () => {
        const many = Array.from({ length: 33_000 }, (_, i) => ({
            pack: "lucide" as const,
            name: `icon-${i}`,
            svg: "<svg/>",
        }));
        const c = resolveConfig({ sizes: [16, 24], out: { targets: ["svg"] } });
        let draws = 0;
        const spy = (job: DrawJob, index: number) => {
            draws++;
            return drawOne(job, index);
        };
        const reply = await runBundle(
            request({ config: rawConfig(c), icons: many }),
            () => {},
            spy,
        );
        expect(draws).toBe(0);
        if (!("error" in reply)) throw new Error("expected an error");
        expect(reply.error).toContain("65535");
    });

    test("clashing names: the clash error, and nothing drawn", async () => {
        const c = resolveConfig({ out: { targets: ["react"] }, custom: { dir: "x" } });
        let draws = 0;
        const reply = await runBundle(
            request({
                config: rawConfig(c),
                icons: [
                    { pack: "custom", name: "foo-bar", svg: "<svg/>" },
                    { pack: "custom", name: "foo_bar", svg: "<svg/>" },
                ],
            }),
            () => {},
            (job, i) => {
                draws++;
                return drawOne(job, i);
            },
        );
        expect(draws).toBe(0);
        expect("error" in reply && reply.error).toContain("custom/foo-bar:");
    });
});

describe("bundleCheck", () => {
    const check = (names: string[], targets: ("svg" | "react")[]) =>
        bundleCheck(
            names.map((name) => ({ pack: "custom", name })),
            resolveConfig({ out: { targets }, custom: { dir: "x" } }),
        );

    test("component names clash for react, not for svg; case-only file names clash for svg", () => {
        const react = check(["foo-bar", "foo_bar"], ["react"]);
        expect(react).toEqual([
            "custom/foo-bar: its component name collides with custom/foo_bar",
            "custom/foo_bar: its component name collides with custom/foo-bar",
        ]);
        expect(check(["foo-bar", "foo_bar"], ["svg"])).toEqual([]);
        expect(check(["fooBar", "foobar"], ["svg"])).toEqual([
            "custom/fooBar: its file names collide (differing only in case) with custom/foobar",
            "custom/foobar: its file names collide (differing only in case) with custom/fooBar",
        ]);
    });
});

describe("bundleFileCount", () => {
    test("equals the files buildOutputs writes, for 1, 2 and 5 icons", () => {
        const c = resolveConfig({
            sizes: [16, 24],
            out: { targets: ["svg", "react", "react-native"] },
        });
        const names = ["bell", "calendar", "bot", "settings", "shopping-cart"];
        for (const n of [1, 2, 5]) {
            const icons = names
                .slice(0, n)
                .map((name) =>
                    drawIcon(drawRequestFor(c, "lucide", name, fixtureSvg("lucide", name))),
                );
            const files = buildOutputs(icons, {
                targets: c.out.targets ?? [],
                packs: {},
                configHash: "",
                generator: "",
            });
            expect(bundleFileCount(n, c)).toBe(files.size);
        }
    });
});

describe("iconFile", () => {
    test("the svg file buildOutputs writes, with and without a size", () => {
        const [icon] = drawn();
        if (icon === undefined) throw new Error("no icon");
        const files = svgFiles(icon);
        expect(iconFile(icon, 16)).toEqual({
            name: "lucide-calendar.16.svg",
            text: files.find((f) => f.path === "svg/lucide/calendar.16.svg")?.content ?? "",
        });
        expect(iconFile(icon, 24)).toEqual({
            name: "lucide-calendar.svg",
            text: files.find((f) => f.path === "svg/lucide/calendar.svg")?.content ?? "",
        });
        const { sizes: _, ...unsizedRaw } = rawConfig(config);
        const unsizedConfig = resolveConfig(unsizedRaw);
        const [unsized] = drawn(unsizedConfig);
        if (unsized === undefined) throw new Error("no icon");
        expect(iconFile(unsized, undefined)).toEqual({
            name: "lucide-calendar.svg",
            text: svgFiles(unsized)[0]?.content ?? "",
        });
    });
});

describe("pageConfig / configDownload", () => {
    const initial: TuneInitial = {
        payload: {
            style: "pen",
            settings: {},
            seed: "s",
            icons: { lucide: ["bell"] },
        },
        custom: [],
        customDir: "tests/fixtures/custom",
        overrides: { "lucide/bell": { hatch: "none" } },
        idPrefix: "app",
        targets: ["svg"],
        file: null,
        canSave: false,
        generator: "pen-icons@9.9.9",
    };
    const state = (over: Partial<PageState> = {}): PageState => ({
        payload: resolveFirst(),
        custom: [],
        view: { ...defaultView(["svg", "react"]) },
        base: null,
        ...over,
    });
    function resolveFirst(): PageState["payload"] {
        return { ...initial.payload, settings: resolveConfig({}).style.settings };
    }

    test("only the defined fields: no sizes key unsized, the view's targets, custom.dir only with custom icons", () => {
        const raw = pageConfigInput(state(), initial);
        expect("sizes" in raw).toBe(false);
        expect("custom" in raw).toBe(false);
        expect(raw.out).toEqual({ idPrefix: "app", targets: ["svg", "react"] });
        const c = pageConfig(state(), initial);
        expect(c.out.targets).toEqual(["svg", "react"]);
        expect(c.overrides).toEqual(initial.overrides);
        const withCustom = pageConfig(
            state({ custom: ["ring"], payload: { ...resolveFirst(), sizes: [16] } }),
            initial,
        );
        expect(withCustom.customDir).toBe("tests/fixtures/custom");
        expect(withCustom.icons?.custom).toEqual(["ring"]);
        expect(withCustom.sizes).toEqual([16]);
    });

    test("the config download loads back to the same resolved fields", async () => {
        const c = pageConfig(
            state({ custom: "*", payload: { ...resolveFirst(), sizes: [16, 24] } }),
            initial,
        );
        const file = configDownload(c);
        expect(file.name).toBe("pen-icons.config.ts");
        const dir = mkdtempSync(join(tmpdir(), "pen-icons-download-"));
        temps.push(dir);
        stubPenIcons(dir);
        writeFileSync(join(dir, file.name), file.text);
        const loaded = await loadConfig(dir);
        // every field: what the hash covers, and the rest (functions inside the bound style aside)
        expect(configHashInput(loaded.config)).toBe(configHashInput(c));
        const { style: _a, ...rest } = loaded.config;
        const { style: _b, ...want } = c;
        expect(rest).toEqual(want);
    });
});
