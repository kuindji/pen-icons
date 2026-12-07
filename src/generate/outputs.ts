// The complete set of generated files for a run: targets, NOTICE.md and the manifest (core).

import type { DrawnIcon } from "../draw.js";
import { PACK_IDS, type PackId } from "../packs/ids.js";
import type { Target } from "../config/schema.js";
import { HEADER_TEXT, reactFile, reactNativeFile, supportFiles, svgFiles } from "./targets.js";

/** A pack's licence as NOTICE.md needs it (the shape `Pack.license` has). */
export interface OutputLicense {
    spdx: string;
    text: string;
}

export interface OutputContext {
    targets: readonly Target[];
    /** Each pack used: its installed version and licence (null for `custom`). */
    packs: Partial<Record<PackId, { version: string | null; license: OutputLicense | null }>>;
    configHash: string;
    /** The generating package and version, e.g. `pen-icons@0.1.0`. */
    generator: string;
}

export const MANIFEST_FILE = "pen-icons.manifest.json";
export const NOTICE_FILE = "NOTICE.md";
/** The notice file the bundler plugins emit into a build, and `pen-icons notice` writes. */
export const NOTICE_ASSET = "pen-icons-NOTICE.md";
/** The first line of every notice Pen Icons writes, which marks it as Pen Icons' to replace or remove. */
export const NOTICE_HEADER = `<!-- ${HEADER_TEXT} -->`;
const WEBSITE = "https://pen-icons.bearingkind.com";

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** `text` in a fenced block whose fence is longer than any backtick run inside it. */
function fenced(text: string): string {
    const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((r) => r.length));
    const fence = "`".repeat(Math.max(3, longest + 1));
    return `${fence}text\n${text.endsWith("\n") ? text : `${text}\n`}${fence}`;
}

/** NOTICE.md's text: Pen Icons, then each given pack with its licence (`custom`: one line). */
export function noticeText(packs: OutputContext["packs"]): string {
    const parts = [
        NOTICE_HEADER,
        "# Notices",
        `These icons were drawn by [Pen Icons](${WEBSITE}) (MIT) from the icon packs below.`,
    ];
    for (const id of PACK_IDS) {
        const pack = packs[id];
        if (pack === undefined) continue;
        parts.push(`## ${id}`);
        if (id === "custom" || pack.license === null) {
            parts.push("Your own SVGs: your licence.");
            continue;
        }
        parts.push(`Version ${pack.version ?? "unknown"}, licence ${pack.license.spdx}.`);
        parts.push(fenced(pack.license.text));
    }
    return `${parts.join("\n\n")}\n`;
}

/** Relative POSIX path → content for every generated file, the manifest last. */
export function buildOutputs(icons: readonly DrawnIcon[], ctx: OutputContext): Map<string, string> {
    const files = new Map<string, string>();
    const add = (f: { path: string; content: string }): void => {
        if (files.has(f.path)) throw new Error(`two outputs at ${f.path}`);
        files.set(f.path, f.content);
    };
    for (const target of ctx.targets) {
        if (target === "svg") for (const icon of icons) svgFiles(icon).forEach(add);
        else {
            for (const icon of icons)
                add(target === "react" ? reactFile(icon) : reactNativeFile(icon));
            supportFiles(target, icons).forEach(add);
        }
    }
    add({ path: NOTICE_FILE, content: noticeText(ctx.packs) });
    const packs: Record<string, string | null> = {};
    for (const id of PACK_IDS) {
        const pack = ctx.packs[id];
        if (pack !== undefined) packs[id] = pack.version;
    }
    const manifest = {
        generatedBy: HEADER_TEXT,
        generator: ctx.generator,
        configHash: ctx.configHash,
        packs,
        files: [...files.keys()].sort(byCodeUnit),
    };
    add({ path: MANIFEST_FILE, content: `${JSON.stringify(manifest, null, 2)}\n` });
    return files;
}
