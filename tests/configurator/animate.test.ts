// The configurator with `animate` (plan 5, Task 8): drawing, downloads, the fragment, the compare column.
import { describe, expect, test } from "bun:test";
import { devContext } from "../../configurator/dev-context.js";
import {
    type BundleRequest,
    configDownload,
    pageConfigInput,
    rawConfig,
    runBundle,
} from "../../configurator/src/bundle.js";
import { type DrawJob, drawOne } from "../../configurator/src/draw-job.js";
import { decodeFragment, encodeFragment } from "../../configurator/src/fragment.js";
import { withAnimate } from "../../configurator/src/panel.js";
import { defaultView, type PageState } from "../../configurator/src/state.js";
import { compareSignature } from "../../configurator/src/stats.js";
import { fixtureSvg } from "../../scripts/fixture.js";
import { configHash } from "../../src/config/load.js";
import {
    ANIMATE_DEFAULTS,
    buildOutputs,
    decodeTuneFragment,
    drawIcon,
    drawRequestFor,
    encodeTuneUrl,
    resolveConfig,
    type TuneInitial,
    tunePayload,
} from "../../src/index.js";
import { readZip } from "./read-zip.js";

const repo = new URL("../..", import.meta.url).pathname;
const calendar = fixtureSvg("lucide", "calendar");

const job = (over: Partial<DrawJob> = {}): DrawJob => ({
    id: 1,
    channel: "main",
    style: "pen",
    settings: resolveConfig({}).style.settings,
    seed: "fixture",
    sizes: [16, 24],
    idPrefix: "app",
    overrides: {},
    icons: [{ pack: "lucide", name: "calendar", svg: calendar }],
    ...over,
});

describe("drawing", () => {
    test("a job with animate draws animated bodies; its markup figure is theirs", () => {
        const on = drawOne(job({ animate: ANIMATE_DEFAULTS }), 0);
        const off = drawOne(job(), 0);
        expect(on.icon?.animation?.kind).toBe("boil");
        expect(on.markup).toEqual(on.icon?.drawings.map((d) => d.animated?.length ?? -1) ?? []);
        expect(off.icon?.drawings.every((d) => d.animated === undefined)).toBe(true);
        expect(off.markup).toEqual(off.icon?.drawings.map((d) => d.body.length) ?? []);
    });
});

const initial: TuneInitial = {
    payload: tunePayload(resolveConfig({ seed: "s", icons: { lucide: ["calendar"] } })),
    custom: [],
    customDir: null,
    overrides: {},
    idPrefix: "app",
    targets: ["svg"],
    file: null,
    canSave: false,
    generator: "pen-icons@9.9.9",
};
const state = (animate: boolean): PageState => ({
    payload: { ...initial.payload, ...(animate ? { animate: { strength: 0.4, speed: 2 } } : {}) },
    custom: [],
    view: { ...defaultView(["svg", "react"]) },
    base: null,
});

describe("downloads", () => {
    test("the page's config, the download worker's and the config file keep animate (only when on)", () => {
        expect(pageConfigInput(state(true), initial).animate).toEqual({ strength: 0.4, speed: 2 });
        expect("animate" in pageConfigInput(state(false), initial)).toBe(false);
        const c = resolveConfig(pageConfigInput(state(true), initial));
        expect(rawConfig(c).animate).toEqual({ strength: 0.4, speed: 2 });
        expect("animate" in rawConfig(resolveConfig({}))).toBe(false);
        expect(configDownload(c).text).toContain("animate: {");
        expect(
            configDownload(resolveConfig(pageConfigInput(state(false), initial))).text,
        ).not.toContain("animate");
    });

    test("the zip equals generate's files for the same animated config, manifest hash included", async () => {
        const packInfo = await devContext(repo).packs();
        const packs = packInfo.map(({ id, version, license }) => ({ id, version, license }));
        const config = resolveConfig({
            ...pageConfigInput(state(true), initial),
            sizes: [16, 24],
            out: { idPrefix: "app", targets: ["svg", "react"] },
        });
        const request: BundleRequest = {
            id: 3,
            config: rawConfig(config),
            packs,
            generator: "pen-icons@9.9.9",
            icons: [{ pack: "lucide", name: "calendar", svg: calendar }],
        };
        const reply = await runBundle(request, () => {});
        if (!("zip" in reply)) throw new Error(JSON.stringify(reply));
        expect(reply.warnings).toEqual([]);
        const icon = drawIcon(drawRequestFor(config, "lucide", "calendar", calendar));
        const want = buildOutputs([icon], {
            targets: ["svg", "react"],
            packs: Object.fromEntries(
                packs
                    .filter((p) => p.id === "lucide")
                    .map((p) => [p.id, { version: p.version, license: p.license }]),
            ),
            configHash: configHash(config),
            generator: "pen-icons@9.9.9",
        });
        const got = readZip(reply.zip);
        expect([...got.keys()]).toEqual([...want.keys()]);
        for (const [path, content] of want) expect(got.get(path)).toBe(content);
        expect(got.get("svg/lucide/calendar.svg")).toContain('data-pi-a="boil-400-2000"');
    });
});

describe("the fragment and the compare column", () => {
    test("the page's fragment keeps animate; one without it opens with animation off", () => {
        const on = decodeFragment(encodeFragment(state(true)), state(false));
        expect(on.error).toBeNull();
        expect(on.state.payload.animate).toEqual({ strength: 0.4, speed: 2 });
        const off = decodeFragment(encodeFragment(state(false)), state(true));
        expect(off.state.payload.animate).toBeUndefined();
        // a link from before animation existed (core URL encoding unchanged for it)
        const old = encodeTuneUrl(state(false).payload);
        expect(decodeTuneFragment(new URL(old).hash).animate).toBeUndefined();
    });

    test("turning animation on, moving a slider or turning it off redraws the compare column", () => {
        const compare = { kind: "defaults" } as const;
        const keys = ["lucide/calendar"];
        const off = compareSignature(state(false).payload, compare, keys);
        const on = compareSignature(state(true).payload, compare, keys);
        const moved = compareSignature(
            { ...state(true).payload, animate: { strength: 0.7, speed: 2 } },
            compare,
            keys,
        );
        expect(new Set([off, on, moved]).size).toBe(3);
    });
});

describe("the panel's toggle", () => {
    test("on sets animate; off removes the key", () => {
        const p = state(false).payload;
        const on = withAnimate(p, ANIMATE_DEFAULTS);
        expect(on.animate).toEqual(ANIMATE_DEFAULTS);
        const off = withAnimate(on, undefined);
        expect(Object.hasOwn(off, "animate")).toBe(false);
        expect(off).toEqual(p);
    });
});
