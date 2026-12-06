// `pen-icons preview`: draw the configured icons onto the preview sheet and write it (Node).

import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { loadConfig } from "../config/load.js";
import type { ResolvedConfig } from "../config/schema.js";
import { openConfiguredPacks } from "../generate/run.js";
import { drawRequestFor } from "../generate/request.js";
import { PACK_IDS } from "../packs/ids.js";
import { type PreviewItem, previewHtml, previewItem } from "./sheet.js";

export const PREVIEW_FILE = "pen-icons-preview.html";

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * One item per configured icon, in pack order; a pack that cannot be opened or listed is one item with an empty
 * name and its error.
 */
export async function previewItems(
    config: ResolvedConfig,
    baseDir: string,
): Promise<PreviewItem[]> {
    const { packs, wanted, failures } = await openConfiguredPacks(config, baseDir);
    const items: PreviewItem[] = [];
    for (const id of PACK_IDS) {
        for (const f of failures)
            if (f.kind === "pack" && f.pack === id)
                items.push({
                    pack: id,
                    name: "",
                    source: null,
                    base: null,
                    sized: null,
                    subpaths: [],
                    error: f.message,
                });
        const pack = packs.get(id);
        if (pack === undefined) continue;
        for (const w of wanted) {
            if (w.pack !== id) continue;
            let svg: string;
            try {
                svg = await pack.read(w.name);
            } catch (e) {
                items.push({
                    pack: id,
                    name: w.name,
                    source: null,
                    base: null,
                    sized: null,
                    subpaths: [],
                    error: describe(e),
                });
                continue;
            }
            items.push(previewItem(drawRequestFor(config, id, w.name, svg)));
        }
    }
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
    items: PreviewItem[];
}

/** Writes the full sheet, failed icons and packs included. A config that cannot be loaded throws its ConfigError. */
export async function preview(opts: PreviewOptions): Promise<PreviewReport> {
    const loaded = await loadConfig(opts.cwd, opts.configPath);
    const items = await previewItems(loaded.config, loaded.baseDir);
    const path =
        opts.outPath === undefined
            ? resolve(loaded.baseDir, PREVIEW_FILE)
            : resolve(opts.cwd, opts.outPath);
    const html = previewHtml(items, {
        title: `Pen Icons preview: ${basename(loaded.path)}`,
        indices: opts.indices,
    });
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, html);
    return { path, items };
}
