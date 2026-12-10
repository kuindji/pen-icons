// "Download all": the page's side. Checks names and the zip's size on the whole selection first, fetches every SVG
// (one AbortController), hands them to a fresh download worker, and saves its zip. Effects are injected, so bun test
// drives it with fakes; Cancel aborts the fetches and terminates the worker, so nothing is saved.

import type { PackId, ResolvedConfig } from "../../src/index.js";
import {
    type BundleReply,
    type BundleRequest,
    bundleCheck,
    bundleFileCount,
    MAX_ZIP_ENTRIES,
    type PackMeta,
    rawConfig,
} from "./bundle.js";
import type { selectedIcons } from "./selection.js";
import { message, statusOf } from "./errors.js";

export interface DownloadWorker {
    post(r: BundleRequest): void;
    onReply(f: (r: BundleReply) => void): void;
    /** It failed to load or threw at start. */
    onError(f: (message: string) => void): void;
    terminate(): void;
}

export interface DownloadDeps {
    fetchSvg(pack: PackId, name: string, signal: AbortSignal): Promise<string>;
    startWorker(): DownloadWorker;
    save(name: string, bytes: Uint8Array): void;
}

export interface DownloadResult {
    saved: boolean;
    /** Icons (or whole packs, `<pack>/*`) left out, each with why. */
    failed: { key: string; error: string }[];
    /** Drawings saved without their animation (over the markup budget). */
    warnings: string[];
    error: string | null;
}

/** At most this many SVG fetches at a time. */
const FETCHES = 8;

export function downloadAll(
    sel: ReturnType<typeof selectedIcons>,
    config: ResolvedConfig,
    packs: PackMeta[],
    generator: string,
    deps: DownloadDeps,
    onProgress: (text: string) => void,
): { done: Promise<DownloadResult>; cancel(): void } {
    const controller = new AbortController();
    let worker: DownloadWorker | null = null;
    let settled = false;
    let settle!: (r: DownloadResult) => void;
    const done = new Promise<DownloadResult>((resolve) => {
        settle = (r) => {
            if (settled) return;
            settled = true;
            worker?.terminate();
            worker = null;
            onProgress("");
            resolve(r);
        };
    });
    const fail = (error: string): void => settle({ saved: false, failed: [], warnings: [], error });

    const run = async (): Promise<void> => {
        const clashes = bundleCheck(sel.icons, config);
        if (clashes.length > 0) return fail(clashes.join("\n"));
        const count = bundleFileCount(sel.icons.length, config);
        if (count > MAX_ZIP_ENTRIES)
            return fail(`a zip holds at most ${MAX_ZIP_ENTRIES} files, not ${count}`);
        // every SVG, a few at a time
        const failed: DownloadResult["failed"] = [];
        const fetched: BundleRequest["icons"] = [];
        const svgs: (string | undefined)[] = new Array(sel.icons.length);
        let next = 0;
        let got = 0;
        const lane = async (): Promise<void> => {
            while (next < sel.icons.length && !settled) {
                const at = next++;
                const icon = sel.icons[at];
                if (icon === undefined) continue;
                try {
                    svgs[at] = await deps.fetchSvg(icon.pack, icon.name, controller.signal);
                } catch (e) {
                    // the project's packs were loaded again for another revision: no icon here can be trusted
                    if (statusOf(e) === 409) {
                        controller.abort();
                        return fail(message(e));
                    }
                    if (!settled)
                        failed.push({ key: `${icon.pack}/${icon.name}`, error: message(e) });
                }
                got++;
                if (!settled) onProgress(`fetching ${got} / ${sel.icons.length}`);
            }
        };
        await Promise.all(Array.from({ length: FETCHES }, lane));
        if (settled) return;
        sel.icons.forEach((icon, i) => {
            const svg = svgs[i];
            if (svg !== undefined) fetched.push({ ...icon, svg });
        });
        // the order generate reports in: icons by selection order, then whole packs
        const order = new Map(sel.icons.map((i, at) => [`${i.pack}/${i.name}`, at]));
        failed.sort((a, b) => (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0));
        const unavailable = sel.unavailable.map((u) => ({ key: `${u.pack}/*`, error: u.error }));
        const w = deps.startWorker();
        worker = w;
        w.onError((m) => fail(m));
        w.onReply((r) => {
            if ("progress" in r) onProgress(`drawing ${r.progress} / ${r.total}`);
            else if ("error" in r) fail(r.error);
            else {
                if (settled) return;
                deps.save("pen-icons.zip", r.zip);
                settle({
                    saved: true,
                    failed: [...failed, ...r.failed, ...unavailable],
                    warnings: r.warnings,
                    error: null,
                });
            }
        });
        w.post({ id: 1, config: rawConfig(config), packs, generator, icons: fetched });
    };
    run().catch((e: unknown) => fail(message(e)));
    return {
        done,
        cancel() {
            controller.abort();
            settle({ saved: false, failed: [], warnings: [], error: null });
        },
    };
}
