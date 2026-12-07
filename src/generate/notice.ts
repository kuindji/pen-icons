// `pen-icons notice`: the licence notice for every pack installed in the project, for builds that cannot emit one
// (Metro, Next on Turbopack) and for anyone who wants it in their repository (Node).

import { resolve } from "node:path";
import { loadPluginConfig } from "../config/load.js";
import { openPack } from "../packs/index.js";
import { PACK_IDS } from "../packs/ids.js";
import { NOTICE_ASSET, noticeText, type OutputContext } from "./outputs.js";
import { HEADER_TEXT } from "./targets.js";
import { applyOwnedFile } from "./write.js";

export interface NoticeOptions {
    cwd: string;
    /** A config file, relative to `cwd`; without one, the first of CONFIG_FILES in `cwd`, or none. */
    configPath?: string;
    /** Where to write, relative to `cwd` and inside it; default `pen-icons-NOTICE.md` beside the config. */
    out?: string;
}

/**
 * Writes the notice for each npm pack installed where the config's packs resolve, and `custom` when `custom.dir` is
 * set. An existing file is replaced only when Pen Icons wrote it (an OutputError otherwise).
 */
export async function writeNotice(
    opts: NoticeOptions,
): Promise<{ path: string; changed: boolean }> {
    const c = await loadPluginConfig(opts.cwd, opts.configPath);
    const packs: OutputContext["packs"] = {};
    for (const id of PACK_IDS) {
        if (id === "custom") {
            if (c.path !== undefined && c.config.customDir !== undefined)
                packs.custom = { version: null, license: null };
            continue;
        }
        try {
            const pack = await openPack(id, { baseDir: c.baseDir });
            packs[id] = { version: pack.version, license: pack.license };
        } catch {
            // not installed: not in the notice
        }
    }
    const root = opts.out === undefined ? c.baseDir : resolve(opts.cwd);
    const path = resolve(root, opts.out ?? NOTICE_ASSET);
    const changed = await applyOwnedFile(root, path, noticeText(packs), {
        check: false,
        header: `<!-- ${HEADER_TEXT} -->`,
    });
    return { path, changed };
}
