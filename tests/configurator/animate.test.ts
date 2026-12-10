// The configurator with `animate` (plan 5, Task 8): drawing, downloads, the fragment, the compare column.
import { afterAll, describe, expect, test } from "bun:test";
import {
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
import { compareSignature, worstLevel } from "../../configurator/src/stats.js";
import { fixtureSvg } from "../../scripts/fixture.js";
import { generate } from "../../src/generate/run.js";
import {
    ANIMATE_DEFAULTS,
    decodeTuneFragment,
    encodeTuneUrl,
    resolveConfig,
    type TuneInitial,
    tunePayload,
} from "../../src/index.js";
import { readZip } from "./read-zip.js";

const repo = new URL("../..", import.meta.url).pathname;
const temps: string[] = [];
afterAll(() => {
    for (const d of temps) rmSync(d, { recursive: true, force: true });
});

/** Every file under `dir`: path relative to it → text. */
function files(dir: string, rel = ""): Map<string, string> {
    const out = new Map<string, string>();
    for (const name of readdirSync(join(dir, rel))) {
        const r = rel === "" ? name : `${rel}/${name}`;
        if (statSync(join(dir, r)).isDirectory()) for (const [k, v] of files(dir, r)) out.set(k, v);
        else out.set(r, readFileSync(join(dir, r), "utf8"));
    }
    return out;
}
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

    test("the zip equals the files `pen-icons generate` writes for the page's animated config", async () => {
        const packInfo = await devContext(repo).packs();
        const packs = packInfo.map(({ id, version, license }) => ({ id, version, license }));
        const config = resolveConfig({
            ...pageConfigInput(state(true), initial),
            sizes: [16, 24],
            out: { idPrefix: "app", targets: ["svg", "react"] },
        });
        // generate itself, in a project whose config is the page's (as raw JSON)
        const dir = mkdtempSync(join(tmpdir(), "pen-icons-anim-zip-"));
        temps.push(dir);
        writeFileSync(join(dir, "package.json"), '{ "name": "app", "private": true }\n');
        symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"));
        writeFileSync(
            join(dir, "pen-icons.config.json"),
            JSON.stringify({
                ...rawConfig(config),
                out: { ...(rawConfig(config).out as object), dir: "out" },
            }),
        );
        const report = await generate({ cwd: dir, check: false, declaration: "skip" });
        expect(report.failures).toEqual([]);
        expect(report.warnings).toEqual([]);
        const written = files(join(dir, "out"));
        const manifest = JSON.parse(written.get("pen-icons.manifest.json") ?? "{}") as {
            generator: string;
        };
        const reply = await runBundle(
            {
                id: 3,
                config: rawConfig(config),
                packs,
                generator: manifest.generator,
                icons: [{ pack: "lucide", name: "calendar", svg: calendar }],
            },
            () => {},
        );
        if (!("zip" in reply)) throw new Error(JSON.stringify(reply));
        expect(reply.warnings).toEqual([]);
        const got = readZip(reply.zip);
        expect([...got.keys()].sort()).toEqual([...written.keys()].sort());
        for (const [path, content] of written)
            expect({ path, content: got.get(path) }).toEqual({ path, content });
        expect(got.get("svg/lucide/calendar.svg")).toContain('data-pi-a="boil-400-2000"');
        expect(got.get("react/lucide/calendar.tsx")).toContain("data-pi-animate");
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

describe("a dropped animation in the preview", () => {
    test("raises the drawing to high even when its markup and work are ok", () => {
        const icon = {
            drawings: [
                {},
                {
                    animationDropped:
                        "animation dropped (300000 characters, over the budget of 262144)",
                },
            ],
        };
        expect(worstLevel({ markup: [10, 10], work: [1, 1], icon })).toBe("high");
        expect(worstLevel({ markup: [10, 10], work: [1, 1], icon: { drawings: [{}, {}] } })).toBe(
            "ok",
        );
        expect(worstLevel({ markup: [300_000], work: [1], icon })).toBe("over");
    });
});
