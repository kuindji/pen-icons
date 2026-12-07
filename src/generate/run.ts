// `pen-icons generate`: load the config, draw every listed icon, write the outputs all or nothing (Node).

import { relative, resolve, sep } from "node:path";
import { declarationPath, inConfigFile, loadConfig } from "../config/load.js";
import {
    type IconLists,
    type ResolvedConfig,
    requireForGenerate,
    type Target,
} from "../config/schema.js";
import { type DrawnIcon, drawIcon } from "../draw.js";
import { openPack, type Pack } from "../packs/index.js";
import { PACK_IDS, type PackId } from "../packs/ids.js";
import { mergeWatch, type WatchInputs } from "../plugin/watch.js";
import { PACKAGE_VERSION } from "../version.js";
import { DECLARATION_HEADER, declarationFile } from "./declaration.js";
import { buildOutputs, type OutputContext } from "./outputs.js";
import { findCollisions } from "./names.js";
import { configInputs, declarationTargets } from "./project.js";
import { drawRequestFor } from "./request.js";
import { applyOutputs, applyOwnedFile, MAX_NAME_BYTES, OutputError } from "./write.js";

export type Failure =
    | { kind: "icon"; pack: PackId; name: string; message: string }
    | { kind: "pack"; pack: PackId; message: string }
    | { kind: "output"; path: string; reason: OutputError["reason"]; message: string };

export interface GenerateReport {
    /** Paths written (with `check`, that differ), relative to `out.dir`. */
    changed: string[];
    removed: string[];
    /** Stale paths left in place because they are not provably generated. */
    skipped: string[];
    failures: Failure[];
    /** The number of files generated into `out.dir` (manifest and notice included). */
    total: number;
    /** `out.dir`, absolute. */
    outDir: string;
    /** The config file used. */
    configPath: string;
    /** One-line notes about the config, to print once (see LoadedConfig). */
    notes: string[];
    /** The barrel's declaration file (absolute) and whether it was written (with `check`, differs); undefined when
     * none is configured or `declaration` is "skip". */
    declaration: { path: string; changed: boolean } | undefined;
    /** The config file, its dependencies and every custom SVG read or tried; the custom folder. Filled on failure. */
    inputs: WatchInputs;
}

export interface GenerateOptions {
    cwd: string;
    /** A config file, relative to `cwd`; default: the first of CONFIG_FILES in `cwd`. */
    configPath?: string;
    /** Write nothing; report what differs. */
    check: boolean;
    /** The declaration file: written after the outputs, only checked, or left alone. Default "write" ("check" with
     * `check`). */
    declaration?: "write" | "check" | "skip";
}

/** A failure as one line: `<pack>/<name>: …`, `<pack>: …` or `<path>: …`. */
export function failureLine(f: Failure): string {
    if (f.kind === "icon") return `${f.pack}/${f.name}: ${f.message}`;
    if (f.kind === "pack") return `${f.pack}: ${f.message}`;
    return `${f.path}: ${f.message}`;
}

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export interface ConfiguredIcons {
    /** The packs that opened. */
    packs: Map<PackId, Pack>;
    /** Every icon asked for in a pack that opened, `"*"` expanded, in PACK_IDS order. */
    wanted: { pack: PackId; name: string }[];
    /** A `pack` failure for each pack that could not be opened or listed. */
    failures: Failure[];
}

/** Opens each pack `icons` lists icons from, relative to the config's directory, and lists its icons. */
export async function openConfiguredPacks(
    config: ResolvedConfig,
    icons: IconLists,
    baseDir: string,
): Promise<ConfiguredIcons> {
    const failures: Failure[] = [];
    const packs = new Map<PackId, Pack>();
    const wanted: { pack: PackId; name: string }[] = [];
    const packOpts =
        config.customDir === undefined ? { baseDir } : { baseDir, customDir: config.customDir };
    for (const id of PACK_IDS) {
        const list = icons[id];
        if (list === undefined) continue;
        let pack: Pack;
        try {
            pack = await openPack(id, packOpts);
            const names = list === "*" ? await pack.list() : list;
            for (const name of names) wanted.push({ pack: id, name });
        } catch (e) {
            failures.push({ kind: "pack", pack: id, message: describe(e) });
            continue;
        }
        packs.set(id, pack);
    }
    return { packs, wanted, failures };
}

export interface IconChecks {
    /** An `icon` failure for each override of an icon that is not among the generated icons. */
    stray: Failure[];
    /** Per icon (`<pack>/<name>`): why its outputs cannot be written (names that clash or are too long). */
    byIcon: Map<string, string>;
}

export interface CheckOptions {
    /** The output targets: file names are checked only for these; undefined checks none. */
    targets: readonly Target[] | undefined;
    /** Check component names even when `targets` has no component target. */
    components: boolean;
    /** Report overrides of icons that are not wanted. */
    strayOverrides: boolean;
}

/** The failures `generate` finds before reading any icon. */
export function checkConfiguredIcons(
    config: ResolvedConfig,
    icons: Pick<ConfiguredIcons, "packs" | "wanted">,
    opts: CheckOptions,
): IconChecks {
    const { packs, wanted } = icons;
    const { targets } = opts;
    const stray: Failure[] = [];
    // every icon asked for: the explicit lists (whether or not their pack opened) and expanded "*" lists
    const generated = new Set(wanted.map((w) => `${w.pack}/${w.name}`));
    for (const id of PACK_IDS) {
        const list = config.icons?.[id];
        if (Array.isArray(list)) for (const name of list) generated.add(`${id}/${name}`);
    }
    for (const key of opts.strayOverrides ? Object.keys(config.overrides) : []) {
        if (generated.has(key)) continue;
        const slash = key.indexOf("/");
        const pack = PACK_IDS.find((p) => p === key.slice(0, slash));
        // a whole pack that failed to open cannot be checked; its failure is already reported
        if (pack === undefined || (config.icons?.[pack] === "*" && !packs.has(pack))) continue;
        stray.push({
            kind: "icon",
            pack,
            name: key.slice(slash + 1),
            message: "has an override but is not among the generated icons",
        });
    }
    // names whose outputs would share a path on a case-insensitive volume, or share a component name
    const clashing = new Map<string, string[]>();
    const clash = (group: string[], why: string): void => {
        for (const member of group)
            clashing.set(member, [
                ...(clashing.get(member) ?? []),
                `${why} ${group.filter((g) => g !== member).join(", ")}`,
            ]);
    };
    const byFolded = new Map<string, string[]>();
    if (targets !== undefined)
        for (const w of wanted) {
            const key = `${w.pack}/${w.name}`;
            const folded = key.toLowerCase();
            byFolded.set(folded, [...(byFolded.get(folded) ?? []), key]);
        }
    for (const group of byFolded.values())
        if (group.length > 1) clash(group, "its file names collide (differing only in case) with");
    if (opts.components || targets?.some((t) => t !== "svg"))
        for (const group of findCollisions(wanted))
            clash(group, "its component name collides with");
    // the longest file name an icon gets: `<name>.<size>.svg` for a size below the largest
    const suffixes: string[] = (targets ?? []).map((t) => (t === "svg" ? ".svg" : ".tsx"));
    if (targets?.includes("svg") === true && config.sizes !== undefined)
        suffixes.push(...config.sizes.slice(0, -1).map((size) => `.${size}.svg`));
    const byIcon = new Map<string, string>();
    for (const w of wanted) {
        const key = `${w.pack}/${w.name}`;
        const tooLong = suffixes.find(
            (suffix) => new TextEncoder().encode(w.name + suffix).length > MAX_NAME_BYTES,
        );
        if (tooLong !== undefined)
            clashing.set(key, [
                ...(clashing.get(key) ?? []),
                `its file name ${w.name}${tooLong} is longer than ${MAX_NAME_BYTES} bytes`,
            ]);
        const clashes = clashing.get(key);
        if (clashes !== undefined) byIcon.set(key, clashes.join("; "));
    }
    return { stray, byIcon };
}

/** An error reading or drawing an icon's SVG, prefixed with its file (relative to the config's directory). */
export function inSource(pack: Pack, name: string, baseDir: string, message: string): string {
    return `${relative(baseDir, pack.file(name)).split(sep).join("/")}: ${message}`;
}

/**
 * Draws every configured icon and writes the outputs. Any failure means nothing is written or removed; the
 * report lists every failure. A config that cannot be loaded throws its ConfigError.
 */
export async function generate(opts: GenerateOptions): Promise<GenerateReport> {
    const loaded = await loadConfig(opts.cwd, opts.configPath);
    const config = inConfigFile(loaded.path, () => requireForGenerate(loaded.config));
    const mode = opts.declaration ?? (opts.check ? "check" : "write");
    const declaration = mode === "skip" ? undefined : declarationPath(loaded);
    const declTargets = declaration === undefined ? [] : declarationTargets(loaded.baseDir);
    const customDir =
        config.customDir === undefined ? undefined : resolve(loaded.baseDir, config.customDir);
    const fromConfig = await configInputs(opts.cwd, opts.configPath, loaded.dependencies);
    // every custom SVG read or tried
    const read: string[] = [];
    const { packs, wanted, failures } = await openConfiguredPacks(
        config,
        config.icons,
        loaded.baseDir,
    );
    const checked = checkConfiguredIcons(
        config,
        { packs, wanted },
        {
            targets: config.out.targets,
            // the declaration names every icon's component, whatever out.targets is
            components: declTargets.length > 0,
            strayOverrides: true,
        },
    );
    failures.push(...checked.stray);
    const icons: DrawnIcon[] = [];
    for (const w of wanted) {
        const problem = checked.byIcon.get(`${w.pack}/${w.name}`);
        if (problem !== undefined) {
            failures.push({ kind: "icon", pack: w.pack, name: w.name, message: problem });
            continue;
        }
        const pack = packs.get(w.pack);
        if (pack === undefined) continue;
        if (w.pack === "custom") read.push(pack.file(w.name));
        let svg: string;
        try {
            svg = await pack.read(w.name);
        } catch (e) {
            failures.push({ kind: "icon", pack: w.pack, name: w.name, message: describe(e) });
            continue;
        }
        try {
            icons.push(drawIcon(drawRequestFor(config, w.pack, w.name, svg)));
        } catch (e) {
            const message = inSource(pack, w.name, loaded.baseDir, describe(e));
            failures.push({ kind: "icon", pack: w.pack, name: w.name, message });
        }
    }
    const ctx: OutputContext = {
        targets: config.out.targets,
        packs: Object.fromEntries(
            [...packs].map(([id, p]) => [id, { version: p.version, license: p.license }]),
        ),
        configHash: loaded.hash,
        generator: `pen-icons@${PACKAGE_VERSION}`,
    };
    const outDir = resolve(loaded.baseDir, config.out.dir);
    const outputs = buildOutputs(icons, ctx);
    const report: GenerateReport = {
        changed: [],
        removed: [],
        skipped: [],
        failures,
        total: outputs.size,
        outDir,
        configPath: loaded.path,
        notes: loaded.notes,
        declaration: undefined,
        inputs: mergeWatch(fromConfig, {
            files: read,
            dirs: customDir === undefined ? [] : [customDir],
        }),
    };
    const outputFailure = (e: unknown): void => {
        if (!(e instanceof OutputError)) throw e;
        failures.push({ kind: "output", path: e.path, reason: e.reason, message: e.message });
    };
    const declared = declaration === undefined ? undefined : declarationFile(wanted, declTargets);
    const header = { check: true, header: DECLARATION_HEADER };
    let declarationDiffers = false;
    try {
        // before anything is written: a declaration that cannot be written stops the whole run
        if (declaration !== undefined && declared !== undefined)
            declarationDiffers = await applyOwnedFile(
                loaded.baseDir,
                declaration,
                declared,
                header,
            );
    } catch (e) {
        outputFailure(e);
    }
    try {
        // with failures, only the preflight runs, so output problems are reported alongside
        const result = await applyOutputs(outDir, outputs, {
            check: opts.check || failures.length > 0,
        });
        if (failures.length === 0) Object.assign(report, result);
    } catch (e) {
        outputFailure(e);
    }
    if (failures.length > 0 || declaration === undefined || declared === undefined) return report;
    if (mode === "write" && !opts.check)
        report.declaration = {
            path: declaration,
            changed: await applyOwnedFile(loaded.baseDir, declaration, declared, {
                check: false,
                header: DECLARATION_HEADER,
            }),
        };
    else report.declaration = { path: declaration, changed: declarationDiffers };
    return report;
}
