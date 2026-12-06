// `pen-icons preview`: draw the configured icons onto the preview sheet and write it (Node).

import { mkdir, open } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { inConfigFile, loadConfig } from "../config/load.js";
import { type ResolvedConfig, requireIcons } from "../config/schema.js";
import { checkConfiguredIcons, inSource, openConfiguredPacks } from "../generate/run.js";
import { drawRequestFor } from "../generate/request.js";
import { PACK_IDS } from "../packs/ids.js";
import {
    failedPreviewItem,
    PREVIEW_TAIL,
    type PreviewItem,
    previewHead,
    previewItem,
    previewRow,
} from "./sheet.js";

export const PREVIEW_FILE = "pen-icons-preview.html";

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * One item per configured icon, in pack order, drawn as it is yielded, with every failure `generate` would report: a
 * pack that cannot be opened or listed is one item with an empty name; an icon whose outputs clash keeps its drawings
 * beside the error; an override of an icon that is not generated is a row of its own.
 */
export async function* previewItemsOf(
    config: ResolvedConfig,
    baseDir: string,
): AsyncGenerator<PreviewItem> {
    const configured = await openConfiguredPacks(config, requireIcons(config, "preview"), baseDir);
    const { packs, wanted, failures } = configured;
    // what generate would report: with out.targets, their file and component names
    const checked = checkConfiguredIcons(config, configured, {
        targets: config.out.targets,
        components: false,
        strayOverrides: true,
    });
    for (const id of PACK_IDS) {
        for (const f of failures)
            if (f.kind === "pack" && f.pack === id) yield failedPreviewItem(id, "", f.message);
        const pack = packs.get(id);
        if (pack !== undefined)
            for (const w of wanted) {
                if (w.pack !== id) continue;
                // generate stops at this problem before reading: it is the row's error, whatever reading finds
                const problem = checked.byIcon.get(`${id}/${w.name}`);
                let svg: string;
                try {
                    svg = await pack.read(w.name);
                } catch (e) {
                    yield failedPreviewItem(id, w.name, problem ?? describe(e));
                    continue;
                }
                const item = previewItem(drawRequestFor(config, id, w.name, svg));
                if (problem !== undefined) {
                    item.error = problem;
                    item.baseError = null;
                } else {
                    // as generate reports them: with the source file
                    if (item.error !== null)
                        item.error = inSource(pack, w.name, baseDir, item.error);
                    if (item.baseError !== null && item.baseError !== undefined)
                        item.baseError = inSource(pack, w.name, baseDir, item.baseError);
                }
                yield item;
            }
        for (const f of checked.stray)
            if (f.kind === "icon" && f.pack === id) yield failedPreviewItem(id, f.name, f.message);
    }
}

/** Every item of previewItemsOf, collected. */
export async function previewItems(
    config: ResolvedConfig,
    baseDir: string,
): Promise<PreviewItem[]> {
    const items: PreviewItem[] = [];
    for await (const item of previewItemsOf(config, baseDir)) items.push(item);
    return items;
}

export interface PreviewOptions {
    cwd: string;
    /** A config file, relative to `cwd`; default: the first of CONFIG_FILES in `cwd`. */
    configPath?: string;
    /** The sheet's path, relative to `cwd`; default PREVIEW_FILE beside the config. */
    outPath?: string;
    indices: boolean;
}

export interface PreviewReport {
    /** The sheet written, absolute. */
    path: string;
    /** Rows with drawings and no error. */
    drawn: number;
    /** Each failed icon or pack (`name` empty) with its error. */
    failures: { pack: string; name: string; error: string }[];
}

/**
 * Writes the full sheet, failed icons and packs included, row by row (a whole pack's sheet is longer than a string may
 * be). A config that cannot be loaded throws its ConfigError.
 */
export async function preview(opts: PreviewOptions): Promise<PreviewReport> {
    const loaded = await loadConfig(opts.cwd, opts.configPath);
    inConfigFile(loaded.path, () => requireIcons(loaded.config, "preview"));
    const path =
        opts.outPath === undefined
            ? resolve(loaded.baseDir, PREVIEW_FILE)
            : resolve(opts.cwd, opts.outPath);
    const report: PreviewReport = { path, drawn: 0, failures: [] };
    await mkdir(dirname(path), { recursive: true });
    const file = await open(path, "w");
    try {
        // writeFile, unlike write, writes every byte
        await file.writeFile(
            previewHead({
                title: `Pen Icons preview: ${basename(loaded.path)}`,
                indices: opts.indices,
                sized: loaded.config.sizes !== undefined,
            }),
        );
        let row = 0;
        for await (const item of previewItemsOf(loaded.config, loaded.baseDir)) {
            await file.writeFile(previewRow(row++, item, opts.indices));
            if (item.error === null) report.drawn++;
            else report.failures.push({ pack: item.pack, name: item.name, error: item.error });
        }
        await file.writeFile(PREVIEW_TAIL);
    } finally {
        await file.close();
    }
    return report;
}
