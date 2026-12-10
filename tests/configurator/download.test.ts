import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { devContext } from "../../configurator/dev-context.js";
import {
    type BundleReply,
    type BundleRequest,
    type PackMeta,
    runBundle,
} from "../../configurator/src/bundle.js";
import { type DownloadDeps, downloadAll } from "../../configurator/src/download.js";
import { fixtureSvg } from "../../scripts/fixture.js";
import { type PackId, resolveConfig } from "../../src/index.js";
import { readZip } from "./read-zip.js";

const repo = resolve(import.meta.dir, "../..");
const packInfo = await devContext(repo).packs();
const packs: PackMeta[] = packInfo.map(({ id, version, license }) => ({ id, version, license }));

const config = resolveConfig({
    seed: "fixture",
    sizes: [16, 24],
    icons: { lucide: ["bell", "calendar"], custom: ["ring"] },
    custom: { dir: "tests/fixtures/custom" },
    out: { targets: ["svg"] },
});

type Sel = {
    icons: { pack: PackId; name: string }[];
    unavailable: { pack: PackId; error: string }[];
};
const SEL: Sel = {
    icons: [
        { pack: "lucide", name: "bell" },
        { pack: "lucide", name: "calendar" },
        { pack: "custom", name: "ring" },
    ],
    unavailable: [],
};

/** A promise and the function that resolves it. */
function gate() {
    let open!: () => void;
    const opened = new Promise<void>((done) => {
        open = done;
    });
    return { opened, open };
}

interface Harness {
    deps: DownloadDeps;
    saved: { name: string; bytes: Uint8Array }[];
    fetched: string[];
    terminated: number;
    posted: BundleRequest[];
}

/**
 * Fakes: fetches read the fixtures (`fail` keys reject; `hold` makes every fetch wait for it), the worker runs
 * runBundle in-process (`workerHold` delays its reply; `workerError` fails it at start).
 */
function harness(
    o: {
        fail?: string[];
        /** Keys whose fetch answers 409: the project's view moved on. */
        stale?: string[];
        hold?: Promise<void>;
        workerHold?: Promise<void>;
        workerError?: string;
    } = {},
): Harness {
    const h: Harness = {
        deps: undefined as unknown as DownloadDeps,
        saved: [],
        fetched: [],
        terminated: 0,
        posted: [],
    };
    h.deps = {
        async fetchSvg(pack, name, signal) {
            h.fetched.push(`${pack}/${name}`);
            if (o.hold !== undefined) await o.hold;
            if (signal.aborted) throw new Error("aborted");
            if (o.fail?.includes(`${pack}/${name}`)) throw new Error("404 no such icon");
            if (o.stale?.includes(`${pack}/${name}`))
                throw Object.assign(new Error("loaded again: reload this page"), { status: 409 });
            return fixtureSvg(pack, name);
        },
        startWorker() {
            let reply: (r: BundleReply) => void = () => {};
            let error: (m: string) => void = () => {};
            let dead = false;
            return {
                post(r) {
                    h.posted.push(r);
                    if (o.workerError !== undefined) {
                        const m = o.workerError;
                        queueMicrotask(() => error(m));
                        return;
                    }
                    void (async () => {
                        if (o.workerHold !== undefined) await o.workerHold;
                        if (dead) return;
                        const result = await runBundle(r, (done, total) => {
                            if (!dead) reply({ id: r.id, progress: done, total });
                        });
                        if (!dead) reply(result);
                    })();
                },
                onReply(f) {
                    reply = f;
                },
                onError(f) {
                    error = f;
                },
                terminate() {
                    dead = true;
                    h.terminated++;
                },
            };
        },
        save(name, bytes) {
            h.saved.push({ name, bytes });
        },
    };
    return h;
}

describe("downloadAll", () => {
    test("an icon that cannot be fetched is left out and reported; the rest are zipped and saved", async () => {
        const h = harness({ fail: ["lucide/calendar"] });
        const progress: string[] = [];
        const run = downloadAll(SEL, config, packs, "pen-icons@9.9.9", h.deps, (t) =>
            progress.push(t),
        );
        const result = await run.done;
        expect(result.saved).toBe(true);
        expect(result.error).toBeNull();
        expect(result.failed).toEqual([{ key: "lucide/calendar", error: "404 no such icon" }]);
        expect(h.saved.map((s) => s.name)).toEqual(["pen-icons.zip"]);
        const files = [...readZip(h.saved[0]?.bytes ?? new Uint8Array()).keys()].sort();
        expect(files).toEqual([
            "NOTICE.md",
            "pen-icons.manifest.json",
            "svg/custom/ring.16.svg",
            "svg/custom/ring.svg",
            "svg/lucide/bell.16.svg",
            "svg/lucide/bell.svg",
        ]);
        expect(h.posted[0]?.icons.map((i) => `${i.pack}/${i.name}`)).toEqual([
            "lucide/bell",
            "custom/ring",
        ]);
        expect(progress.length).toBeGreaterThan(0);
        expect(h.terminated).toBe(1);
    });

    test("a fetch the server refuses as stale (409) ends the download: no worker, nothing saved", async () => {
        const h = harness({ stale: ["lucide/calendar"] });
        const result = await downloadAll(SEL, config, packs, "g", h.deps, () => {}).done;
        expect(result).toEqual({
            saved: false,
            failed: [],
            warnings: [],
            error: "loaded again: reload this page",
        });
        expect(h.posted).toEqual([]);
        expect(h.saved).toEqual([]);
    });

    test("cancel during the fetches: nothing posted, nothing saved", async () => {
        const g = gate();
        const h = harness({ hold: g.opened });
        const run = downloadAll(SEL, config, packs, "x", h.deps, () => {});
        await Promise.resolve();
        run.cancel();
        g.open();
        const result = await run.done;
        expect(result.saved).toBe(false);
        await new Promise((r) => setTimeout(r, 10));
        expect(h.posted).toEqual([]);
        expect(h.saved).toEqual([]);
    });

    test("cancel while the worker draws: the worker is terminated, nothing saved", async () => {
        const g = gate();
        const h = harness({ workerHold: g.opened });
        const run = downloadAll(SEL, config, packs, "x", h.deps, () => {});
        while (h.posted.length === 0) await new Promise((r) => setTimeout(r, 1));
        run.cancel();
        g.open();
        const result = await run.done;
        expect(result.saved).toBe(false);
        expect(h.terminated).toBe(1);
        await new Promise((r) => setTimeout(r, 50));
        expect(h.saved).toEqual([]);
    });

    test("over the zip's entry limit: the error before any fetch", async () => {
        const many: Sel = {
            icons: Array.from({ length: 33_000 }, (_, i) => ({
                pack: "lucide" as const,
                name: `i-${i}`,
            })),
            unavailable: [],
        };
        const h = harness();
        const result = await downloadAll(many, config, packs, "x", h.deps, () => {}).done;
        expect(result.saved).toBe(false);
        expect(result.error).toContain("65535");
        expect(h.fetched).toEqual([]);
    });

    test("names that clash: the error before any fetch", async () => {
        const c = resolveConfig({ out: { targets: ["react"] }, custom: { dir: "x" } });
        const clash: Sel = {
            icons: [
                { pack: "custom", name: "foo-bar" },
                { pack: "custom", name: "foo_bar" },
            ],
            unavailable: [],
        };
        const h = harness();
        const result = await downloadAll(clash, c, packs, "x", h.deps, () => {}).done;
        expect(result.saved).toBe(false);
        expect(result.error).toContain(
            "custom/foo-bar: its component name collides with custom/foo_bar",
        );
        expect(h.fetched).toEqual([]);
    });

    test("an unavailable custom folder or pack is reported as a failure", async () => {
        const h = harness();
        const sel: Sel = {
            icons: [{ pack: "lucide", name: "bell" }],
            unavailable: [
                { pack: "tabler", error: "the pack is not installed" },
                { pack: "custom", error: "no custom icons folder" },
            ],
        };
        const result = await downloadAll(sel, config, packs, "x", h.deps, () => {}).done;
        expect(result.saved).toBe(true);
        expect(result.failed).toEqual([
            { key: "tabler/*", error: "the pack is not installed" },
            { key: "custom/*", error: "no custom icons folder" },
        ]);
    });

    test("a worker that fails to start settles with its error and saves nothing", async () => {
        const h = harness({ workerError: "worker.js could not be loaded" });
        const progress: string[] = [];
        const result = await downloadAll(SEL, config, packs, "x", h.deps, (t) => progress.push(t))
            .done;
        expect(result).toEqual({
            saved: false,
            failed: [],
            warnings: [],
            error: "worker.js could not be loaded",
        });
        expect(h.saved).toEqual([]);
        expect(h.terminated).toBe(1);
        expect(progress.at(-1)).toBe("");
    });
});
