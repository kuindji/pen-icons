// `pen-icons preview`: draw the configured icons onto the preview sheet and write it (Node).

import { mkdir, open, rename, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { loadConfig } from "../config/load.js";
import type { ResolvedConfig } from "../config/schema.js";
import { openConfiguredPacks } from "../generate/run.js";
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
 * One item per configured icon, in pack order, drawn as it is yielded; a pack that cannot be opened or listed is one
 * item with an empty name and its error.
 */
export async function* previewItemsOf(
    config: ResolvedConfig,
    baseDir: string,
): AsyncGenerator<PreviewItem> {
    const { packs, wanted, failures } = await openConfiguredPacks(config, baseDir);
    for (const id of PACK_IDS) {
        for (const f of failures)
            if (f.kind === "pack" && f.pack === id) yield failedPreviewItem(id, "", f.message);
        const pack = packs.get(id);
        if (pack === undefined) continue;
        for (const w of wanted) {
            if (w.pack !== id) continue;
            let svg: string;
            try {
                svg = await pack.read(w.name);
            } catch (e) {
                yield failedPreviewItem(id, w.name, describe(e));
                continue;
            }
            yield previewItem(drawRequestFor(config, id, w.name, svg));
        }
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
 * be), to a temporary file renamed into place. A config that cannot be loaded throws its ConfigError.
 */
export async function preview(opts: PreviewOptions): Promise<PreviewReport> {
    const loaded = await loadConfig(opts.cwd, opts.configPath);
    const path =
        opts.outPath === undefined
            ? resolve(loaded.baseDir, PREVIEW_FILE)
            : resolve(opts.cwd, opts.outPath);
    const report: PreviewReport = { path, drawn: 0, failures: [] };
    await mkdir(dirname(path), { recursive: true });
    const temp = join(dirname(path), `.${basename(path)}.${process.pid}.tmp`);
    const file = await open(temp, "w");
    try {
        await file.write(
            previewHead({
                title: `Pen Icons preview: ${basename(loaded.path)}`,
                indices: opts.indices,
                sized: loaded.config.sizes !== undefined,
            }),
        );
        let row = 0;
        for await (const item of previewItemsOf(loaded.config, loaded.baseDir)) {
            await file.write(previewRow(row++, item, opts.indices));
            if (item.error === null) report.drawn++;
            else report.failures.push({ pack: item.pack, name: item.name, error: item.error });
        }
        await file.write(PREVIEW_TAIL);
        await file.close();
        await rename(temp, path);
    } catch (e) {
        await file.close().catch(() => undefined);
        await rm(temp, { force: true });
        throw e;
    }
    return report;
}
