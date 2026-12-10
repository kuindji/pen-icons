// What a download holds, made as `generate` makes it: the page's config, the name checks, the files (buildOutputs
// with the CLI's config hash), one icon's SVG file, the config file, and the download worker's whole job.

import {
    animationWarnings,
    buildOutputs,
    configHashInput,
    configSource,
    type DrawnIcon,
    type PackId,
    type PackInfo,
    type ResolvedConfig,
    resolveConfig,
    sha256Hex,
    svgFiles,
    type TuneInitial,
    ZipLimitError,
    zipFiles,
    outputClashes,
} from "../../src/index.js";
import { type DrawJob, drawOne } from "./draw-job.js";
import type { PageState } from "./state.js";
import { message } from "./errors.js";

export type PackMeta = Pick<PackInfo, "id" | "version" | "license">;

/** The most entries a zip holds (no ZIP64). */
export const MAX_ZIP_ENTRIES = 0xffff;

const wantsCustom = (custom: string[] | "*"): boolean => custom === "*" || custom.length > 0;

/**
 * The raw config the page stands for: only the defined fields. Custom icons (and `custom.dir`) only when selected
 * and the context has a custom folder; `out.targets` only when the view picks at least one.
 */
export function pageConfigInput(s: PageState, i: TuneInitial): Record<string, unknown> {
    const icons: Record<string, unknown> = { ...s.payload.icons };
    const custom = i.customDir !== null && wantsCustom(s.custom);
    if (custom) icons.custom = s.custom;
    const out: Record<string, unknown> = { idPrefix: i.idPrefix };
    if (s.view.targets.length > 0) out.targets = s.view.targets;
    const raw: Record<string, unknown> = {
        style: s.payload.style,
        settings: s.payload.settings,
        seed: s.payload.seed,
        icons,
        overrides: i.overrides,
        out,
    };
    if (s.payload.sizes !== undefined) raw.sizes = s.payload.sizes;
    if (s.payload.animate !== undefined) raw.animate = s.payload.animate;
    if (custom) raw.custom = { dir: i.customDir };
    return raw;
}

export function pageConfig(s: PageState, i: TuneInitial): ResolvedConfig {
    return resolveConfig(pageConfigInput(s, i));
}

/** A resolved config as raw input again (what the download worker resolves): only the set fields. */
export function rawConfig(c: ResolvedConfig): Record<string, unknown> {
    const out: Record<string, unknown> = { idPrefix: c.out.idPrefix };
    if (c.out.targets !== undefined) out.targets = c.out.targets;
    if (c.out.dir !== undefined) out.dir = c.out.dir;
    const raw: Record<string, unknown> = {
        style: c.style.name,
        settings: c.style.settings,
        seed: c.seed,
        overrides: c.overrides,
        out,
    };
    if (c.sizes !== undefined) raw.sizes = c.sizes;
    if (c.animate !== undefined) raw.animate = c.animate;
    if (c.icons !== undefined) raw.icons = c.icons;
    if (c.customDir !== undefined) raw.custom = { dir: c.customDir };
    return raw;
}

/** Why some icons' outputs cannot be written side by side, one `<pack>/<name>: <message>` each, as generate says. */
export function bundleCheck(
    icons: { pack: string; name: string }[],
    config: ResolvedConfig,
): string[] {
    const clashes = outputClashes(icons, {
        targets: config.out.targets,
        sizes: config.sizes,
        components: false,
    });
    return [...clashes].map(([key, message]) => `${key}: ${message}`);
}

/** A drawn icon with one empty drawing per size, for counting files. */
const stub = (name: string, c: ResolvedConfig): DrawnIcon => ({
    pack: "lucide",
    name,
    drawings: (c.sizes ?? [undefined]).map((size) => ({ size, idPrefix: "x", body: "" })),
});

/** How many files buildOutputs writes for `icons` icons: the support files plus the same count per icon. */
export function bundleFileCount(icons: number, config: ResolvedConfig): number {
    const count = (n: number): number =>
        buildOutputs(
            Array.from({ length: n }, (_, i) => stub(`stub-${i}`, config)),
            { targets: config.out.targets ?? [], packs: {}, configHash: "", generator: "" },
        ).size;
    const one = count(1);
    const per = count(2) - one;
    return one - per + per * icons;
}

/**
 * generate's files for `icons`: configHash of the config, the generator, and the version and licence of each pack the
 * config lists that opened (`packs` holds those), as generate names them, drawn icons or not.
 */
export async function bundleFiles(
    icons: DrawnIcon[],
    config: ResolvedConfig,
    packs: PackMeta[],
    generator: string,
): Promise<Map<string, string>> {
    const meta: Partial<Record<PackId, { version: string | null; license: PackMeta["license"] }>> =
        {};
    for (const p of packs)
        if (config.icons?.[p.id] !== undefined)
            meta[p.id] = { version: p.version, license: p.license };
    return buildOutputs(icons, {
        targets: config.out.targets ?? [],
        packs: meta,
        configHash: await sha256Hex(configHashInput(config)),
        generator,
    });
}

export function configDownload(config: ResolvedConfig): {
    name: "pen-icons.config.ts";
    text: string;
} {
    return { name: "pen-icons.config.ts", text: configSource(config, "ts") };
}

/** The `svg/<pack>/<name>[.<size>].svg` file buildOutputs writes for the drawing at `size`, named flat. */
export function iconFile(
    icon: DrawnIcon,
    size: number | undefined,
): { name: string; text: string } {
    if (!icon.drawings.some((d) => d.size === size))
        throw new RangeError(`${icon.pack}/${icon.name} has no drawing for ${size ?? "no size"}`);
    const sizes = icon.drawings.map((d) => d.size ?? 0);
    const largest = Math.max(...sizes);
    const base = `svg/${icon.pack}/${icon.name}`;
    const path = size === undefined || size === largest ? `${base}.svg` : `${base}.${size}.svg`;
    const file = svgFiles(icon).find((f) => f.path === path);
    if (file === undefined) throw new RangeError(`no file ${path}`);
    return {
        name: `${icon.pack}-${path.slice(base.length - icon.name.length)}`,
        text: file.content,
    };
}

// ---- the download worker's job

export interface BundleRequest {
    id: number;
    /** A raw config (rawConfig), out.targets included. */
    config: Record<string, unknown>;
    packs: PackMeta[];
    generator: string;
    icons: { pack: PackId; name: string; svg: string }[];
}

export type BundleReply =
    | { id: number; progress: number; total: number }
    | { id: number; error: string }
    | {
          id: number;
          zip: Uint8Array;
          failed: { key: string; error: string }[];
          /** Drawings whose animation was dropped for the markup budget (animationWarnings). */
          warnings: string[];
      };

/**
 * Checks names and the file count again, draws each icon (progress after each), and zips generate's files of those
 * drawn; an icon that cannot be drawn is left out and listed. Never rejects: a failure is an error reply.
 */
export async function runBundle(
    req: BundleRequest,
    progress: (done: number, total: number) => void,
    draw: (job: DrawJob, index: number) => ReturnType<typeof drawOne> = drawOne,
): Promise<BundleReply> {
    try {
        const config = resolveConfig(req.config);
        const clashes = bundleCheck(req.icons, config);
        if (clashes.length > 0) return { id: req.id, error: clashes.join("\n") };
        const count = bundleFileCount(req.icons.length, config);
        if (count > MAX_ZIP_ENTRIES)
            throw new ZipLimitError(`a zip holds at most ${MAX_ZIP_ENTRIES} files, not ${count}`);
        const job: DrawJob = {
            id: req.id,
            channel: "main",
            style: config.style.name,
            settings: config.style.settings,
            seed: config.seed,
            idPrefix: config.out.idPrefix,
            overrides: config.overrides,
            icons: req.icons,
        };
        if (config.sizes !== undefined) job.sizes = config.sizes;
        if (config.animate !== undefined) job.animate = config.animate;
        const drawn: DrawnIcon[] = [];
        const failed: { key: string; error: string }[] = [];
        for (let i = 0; i < req.icons.length; i++) {
            const r = draw(job, i);
            if (r.icon !== null) drawn.push(r.icon);
            else failed.push({ key: r.key, error: r.error ?? "cannot be drawn" });
            progress(i + 1, req.icons.length);
        }
        const files = await bundleFiles(drawn, config, req.packs, req.generator);
        return {
            id: req.id,
            zip: zipFiles(files),
            failed,
            warnings: drawn.flatMap(animationWarnings),
        };
    } catch (e) {
        return { id: req.id, error: message(e) };
    }
}
