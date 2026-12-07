// The esbuild and Bun adapters of the Pen Icons plugin (Node): their own resolve and load hooks (unplugin's generic
// ones cannot return a loader or watch inputs), mode B in the awaited start hook, `?url` assets through the host's
// own `file` loader, and the notice from the build's metafile.

import { createHash } from "node:crypto";
import { basename, dirname, join, resolve } from "node:path";
import type { PluginBuild, PartialMessage, BuildResult, OutputFile } from "esbuild";
import type { UnpluginOptions } from "unplugin";
import { NOTICE_ASSET, NOTICE_HEADER } from "../generate/outputs.js";
import { applyOwnedFile, OutputError, removeOwnedFile } from "../generate/write.js";
import type { PackId } from "../packs/ids.js";
import {
    collision,
    describe,
    packOfId,
    parsedOf,
    type PluginCore,
    type StepResult,
    VIRTUAL_PREFIX,
    within,
} from "./core.js";
import { urlModule } from "./modules.js";
import { IconLoadError, type Served } from "./server.js";
import { SpecifierError } from "./specifier.js";
import { mergeWatch, type WatchInputs } from "./watch.js";

/** The namespace of every module Pen Icons serves to esbuild and Bun. */
const NAMESPACE = "pen-icons";
/** The injected module that carries the config's and mode B's watch inputs (esbuild). */
const WATCH_MODULE = "pen-icons-watch-inputs";
const WATCH_NAMESPACE = "pen-icons-watch";
/** A `?url` asset's module path: `pen-icons-asset/<8 hex of its module key>/<asset name>`. */
const ASSET_DIR = "pen-icons-asset/";

const SPECIFIER_FILTER = /^~?pen-icons\//;

/** The asset module path of a `?url` import's asset (no `?` reaches the asset's name). */
const assetPath = (id: string, name: string): string =>
    `${ASSET_DIR}${createHash("sha256").update(id).digest("hex").slice(0, 8)}/${name}`;

/** The pack an esbuild metafile input stands for: a Pen Icons module, or a `?url` asset module. */
function packOfInput(input: string, assets: ReadonlyMap<string, string>): PackId | undefined {
    const prefix = `${NAMESPACE}:`;
    if (!input.startsWith(prefix)) return undefined;
    const path = input.slice(prefix.length);
    const id = path.startsWith(ASSET_DIR) ? assets.get(path) : VIRTUAL_PREFIX + path;
    return id === undefined ? undefined : packOfId(id);
}

/** The `?url` module: the asset module's default (a URL the host gives it) under the icon's licence comment. */
const urlReExport = (path: string, licence: string): string =>
    `${urlModule("url", licence, "esm")}import url from ${JSON.stringify(path)};\n`;

/** Whether an esbuild entry point (or Bun output) name would be the notice's. */
const isNoticeName = (name: string): boolean => name.includes("pen-icons-NOTICE");

// ---- esbuild ----

const watchResult = (inputs: WatchInputs): { watchFiles: string[]; watchDirs: string[] } => ({
    // esbuild watches an absent file for its creation
    watchFiles: [...inputs.files, ...inputs.missing],
    watchDirs: inputs.dirs,
});

/** Outputs and names esbuild would give the notice's name: refused before esbuild writes anything. */
function refuseNoticeNames(build: PluginBuild): void {
    const o = build.initialOptions;
    const named: string[] = [];
    if (o.outfile !== undefined && basename(o.outfile) === NOTICE_ASSET)
        named.push(`outfile ${o.outfile}`);
    for (const [from, to] of Object.entries(o.outExtension ?? {}))
        if (to === ".md") named.push(`outExtension ${from} → ${to}`);
    for (const [option, value] of [
        ["entryNames", o.entryNames],
        ["chunkNames", o.chunkNames],
        ["assetNames", o.assetNames],
    ] as const)
        if (value !== undefined && isNoticeName(value)) named.push(`${option} ${value}`);
    const entries = o.entryPoints;
    const names: string[] = [];
    if (Array.isArray(entries)) {
        for (const e of entries) names.push(typeof e === "string" ? e : e.out);
    } else if (entries !== undefined) names.push(...Object.keys(entries));
    for (const n of names) if (isNoticeName(basename(n))) named.push(`entry point ${n}`);
    if (named.length > 0)
        throw new Error(
            `Pen Icons: ${named.join(", ")} would name a build output ${NOTICE_ASSET}, the licence notice's file name. Rename it.`,
        );
}

function setupEsbuild(core: PluginCore, build: PluginBuild): void {
    const o = build.initialOptions;
    const root = resolve(o.absWorkingDir ?? process.cwd());
    core.bundlerRoot(root);
    refuseNoticeNames(build);
    o.metafile = true;
    o.inject = [...(o.inject ?? []), WATCH_MODULE];
    const writing = o.write !== false;
    let step: StepResult | undefined;
    let discovery: WatchInputs = mergeWatch();
    // asset module path → the `?url` module's virtual id
    const assets = new Map<string, string>();

    build.onStart(async () => {
        discovery = await core.discoveryInputs();
        await core.printNotes();
        step = undefined;
        if (!core.generateMode) return undefined;
        step = await core.runGenerate(false);
        if (step.error !== undefined) return { errors: [{ text: step.error }] };
        if (step.line !== undefined) core.logger.info(step.line);
        return undefined;
    });

    build.onResolve({ filter: new RegExp(`^${WATCH_MODULE}$`) }, () => ({
        path: WATCH_MODULE,
        namespace: WATCH_NAMESPACE,
    }));
    build.onLoad({ filter: /.*/, namespace: WATCH_NAMESPACE }, () => ({
        contents: "",
        loader: "js",
        ...watchResult(mergeWatch(discovery, step?.inputs ?? {})),
    }));

    build.onResolve({ filter: SPECIFIER_FILTER }, (args) => {
        try {
            const id = core.resolveImport(args.path);
            // our modules have no side effects: an import whose value is unused is dropped with its icon
            return id === undefined
                ? undefined
                : {
                      path: id.slice(VIRTUAL_PREFIX.length),
                      namespace: NAMESPACE,
                      sideEffects: false,
                  };
        } catch (e) {
            if (e instanceof SpecifierError) return { errors: [{ text: e.message }] };
            throw e;
        }
    });
    build.onResolve({ filter: new RegExp(`^${ASSET_DIR}`), namespace: NAMESPACE }, (args) => ({
        path: args.path,
        namespace: NAMESPACE,
    }));

    build.onLoad({ filter: /.*/, namespace: NAMESPACE }, async (args) => {
        const asset = args.path.startsWith(ASSET_DIR);
        const id = asset ? assets.get(args.path) : VIRTUAL_PREFIX + args.path;
        if (id === undefined) return { errors: [{ text: `Pen Icons: no asset ${args.path}` }] };
        let served: Served | undefined;
        try {
            served = await core.serve(id);
        } catch (e) {
            if (e instanceof IconLoadError)
                return { errors: [{ text: e.message }], ...watchResult(e.watch) };
            throw e;
        }
        if (served === undefined) return undefined;
        const watch = watchResult(served.watch);
        if ("code" in served)
            return { contents: served.code, loader: "js", resolveDir: root, ...watch };
        if (asset) return { contents: served.asset.source, loader: "file", ...watch };
        // esbuild writes assets before any hook sees their names: only a content-hashed name is surely its own
        const names = o.assetNames ?? "[name]-[hash]";
        if (writing && !names.includes("[hash]"))
            return {
                errors: [
                    {
                        text: `pen-icons/${args.path}: Pen Icons ?url assets need [hash] in esbuild's assetNames (it is ${JSON.stringify(names)}), so that an asset never replaces a file of yours.`,
                    },
                ],
                ...watch,
            };
        const path = assetPath(id, served.asset.name);
        assets.set(path, id);
        return {
            contents: urlReExport(path, served.asset.licence),
            loader: "js",
            resolveDir: root,
            ...watch,
        };
    });

    build.onEnd(async (result) => noticeEsbuild(core, o, root, writing, assets, result));
}

/** The notice beside esbuild's outputs (or among its in-memory outputs), or an old one of ours removed. */
async function noticeEsbuild(
    core: PluginCore,
    o: PluginBuild["initialOptions"],
    root: string,
    writing: boolean,
    assets: ReadonlyMap<string, string>,
    result: BuildResult,
): Promise<{ errors: PartialMessage[] } | undefined> {
    // a failed build touches no notice
    if (result.errors.length > 0 || result.metafile === undefined) return undefined;
    const outDir =
        o.outdir !== undefined
            ? resolve(root, o.outdir)
            : o.outfile !== undefined
              ? dirname(resolve(root, o.outfile))
              : undefined;
    // an in-memory build without an output path (`<stdout>`) gets it in its working folder; a build to stdout none
    const dir = outDir ?? (writing ? undefined : root);
    if (dir === undefined) return undefined;
    const target = join(dir, NOTICE_ASSET);
    const packs = new Set<PackId>();
    for (const [output, info] of Object.entries(result.metafile.outputs)) {
        if (resolve(root, output) === target)
            return { errors: [{ text: collision(target, "is an output of this build") }] };
        for (const [input, used] of Object.entries(info.inputs)) {
            const pack = used.bytesInOutput > 0 ? packOfInput(input, assets) : undefined;
            if (pack !== undefined) packs.add(pack);
        }
    }
    const text = await core.iconServer().noticeFor([...packs]);
    if (!writing) {
        if (text !== undefined) result.outputFiles?.push(outputFile(target, text));
        return undefined;
    }
    const base = within(dir, root) ? root : dir;
    if (text === undefined) {
        // a build with no Pen Icons pack leaves no notice of an earlier build behind
        await removeOwnedFile(base, target, NOTICE_HEADER);
        return undefined;
    }
    try {
        await applyOwnedFile(base, target, text, { check: false, header: NOTICE_HEADER });
    } catch (e) {
        if (e instanceof OutputError)
            return {
                errors: [{ text: collision(target, "exists and was not written by Pen Icons") }],
            };
        return { errors: [{ text: `Pen Icons: ${describe(e)}` }] };
    }
    return undefined;
}

/** An in-memory output file, as esbuild gives them with `write: false`. */
function outputFile(path: string, text: string): OutputFile {
    const contents = new TextEncoder().encode(text);
    return {
        path,
        contents,
        hash: createHash("sha256").update(contents).digest("base64url").slice(0, 12),
        get text() {
            return text;
        },
    };
}

export function esbuildPlugin(core: PluginCore): NonNullable<UnpluginOptions["esbuild"]> {
    return { setup: (build) => setupEsbuild(core, build) };
}

// ---- Bun ----

/** The parts of Bun's plugin builder the adapter uses (typed here: the package's own build has only Node's types). */
interface BunBuilder {
    config: {
        outdir?: string;
        naming?: string | { entry?: string; chunk?: string; asset?: string };
        metafile?: boolean | string;
    };
    onStart(callback: () => Promise<void>): unknown;
    onResolve(
        constraints: { filter: RegExp },
        callback: (args: {
            path: string;
            kind: string;
        }) => { path: string; namespace: string } | undefined,
    ): unknown;
    onLoad(
        constraints: { filter: RegExp; namespace: string },
        callback: (args: { path: string }) => Promise<{ contents: string; loader: "js" | "file" }>,
    ): unknown;
    onEnd(callback: (result: BunResult) => Promise<void>): unknown;
}
interface BunArtifact {
    path: string;
    /** In bytes (a Blob's). */
    size: number;
    kind: string;
    text(): Promise<string>;
}
interface BunResult {
    success: boolean;
    outputs: BunArtifact[];
    metafile?: { outputs: Record<string, { inputs: Record<string, { bytesInOutput: number }> }> };
}

/**
 * A module's path in Bun: its virtual id without the NUL. Bun 1.4 reads a plugin module path's first segment as a
 * package name: `react/lucide/calendar` would count as part of React (CommonJS), and Bun would wrap the module as
 * CommonJS and drop its body.
 */
const bunPath = (id: string): string => id.slice(1);
const idOfBunPath = (path: string): string => `\0${path}`;

function setupBun(core: PluginCore, build: BunBuilder): void {
    core.bundlerRoot(process.cwd());
    const root = core.rootOf();
    const cfg = build.config;
    // output names giving the notice's: refused before Bun writes anything (it writes before its end hook)
    const naming =
        typeof cfg.naming === "string"
            ? [cfg.naming]
            : [cfg.naming?.entry, cfg.naming?.chunk, cfg.naming?.asset];
    const noticeNamed = naming.filter((n): n is string => n !== undefined && isNoticeName(n));
    if (noticeNamed.length > 0)
        throw new Error(
            `Pen Icons: naming ${noticeNamed.join(", ")} would name a build output ${NOTICE_ASSET}, the licence notice's file name. Rename it.`,
        );
    cfg.metafile = true;
    const outdir = cfg.outdir === undefined ? undefined : resolve(root, cfg.outdir);
    let failure: string | undefined;
    // asset module path → the `?url` module's virtual id and the asset's bytes
    const assets = new Map<string, { id: string; source: string }>();
    // a drawn module's path → a piece of its drawing's path data (see onEnd)
    const markers = new Map<string, string>();

    build.onStart(async () => {
        failure = undefined;
        await core.printNotes();
        if (!core.generateMode) return;
        const step = await core.runGenerate(false);
        if (step.error !== undefined) failure = step.error;
        else if (step.line !== undefined) core.logger.info(step.line);
    });
    // Bun's start hook cannot fail the build (a throw ends the process): a failed mode B fails the entry points
    build.onResolve({ filter: /.*/ }, (args) => {
        if (failure !== undefined && args.kind.startsWith("entry-point")) throw new Error(failure);
        return undefined;
    });
    build.onResolve({ filter: SPECIFIER_FILTER }, (args) => {
        let id: string | undefined;
        try {
            id = core.resolveImport(args.path);
        } catch (e) {
            if (e instanceof SpecifierError) throw new Error(e.message);
            throw e;
        }
        return id === undefined ? undefined : { path: bunPath(id), namespace: NAMESPACE };
    });
    build.onResolve({ filter: new RegExp(`^${ASSET_DIR}`) }, (args) => ({
        path: args.path,
        namespace: NAMESPACE,
    }));

    build.onLoad({ filter: /.*/, namespace: NAMESPACE }, async (args) => {
        const asset = assets.get(args.path);
        if (asset !== undefined) return { contents: asset.source, loader: "file" };
        const id = idOfBunPath(args.path);
        let served: Served | undefined;
        try {
            served = await core.serve(id);
        } catch (e) {
            if (e instanceof IconLoadError) throw new Error(e.message);
            throw e;
        }
        if (served === undefined) throw new Error(`Pen Icons: no module ${args.path}`);
        if ("code" in served) {
            const marker = /M[0-9][^"\\]{15,}/.exec(served.code)?.[0].slice(0, 40);
            if (marker !== undefined) markers.set(args.path, marker);
            return { contents: served.code, loader: "js" };
        }
        // Bun writes assets before any hook sees their names: only a content-hashed name is surely its own
        const names =
            (typeof cfg.naming === "object" ? cfg.naming.asset : undefined) ??
            "[name]-[hash].[ext]";
        if (outdir !== undefined && !names.includes("[hash]"))
            throw new Error(
                `pen-icons/${id.slice(VIRTUAL_PREFIX.length)}: Pen Icons ?url assets need [hash] in Bun's naming.asset (it is ${JSON.stringify(names)}), so that an asset never replaces a file of yours.`,
            );
        const path = assetPath(id, served.asset.name);
        assets.set(path, { id, source: served.asset.source });
        return { contents: urlReExport(path, served.asset.licence), loader: "js" };
    });

    build.onEnd(async (result) => {
        // a failed mode B fails the build even when another plugin resolved the entry points
        if (failure !== undefined) throw new Error(failure);
        if (!result.success || result.metafile === undefined) return;
        const packs = new Set<PackId>();
        const prefix = `${NAMESPACE}:`;
        /** The text of the output a metafile output path names. */
        const textOf = async (output: string): Promise<string> => {
            const name = output.replace(/^\.\//, "");
            const artifact = result.outputs.find(
                (o) => o.path === output || o.path.endsWith(`/${name}`),
            );
            return artifact === undefined ? "" : artifact.text();
        };
        for (const [output, info] of Object.entries(result.metafile.outputs))
            for (const [input, used] of Object.entries(info.inputs)) {
                if (used.bytesInOutput === 0 || !input.startsWith(prefix)) continue;
                const path = input.slice(prefix.length);
                const parsed = parsedOf(idOfBunPath(path))?.parsed;
                // `?url` packs count through their emitted SVGs (below), barrels through their icons
                if (
                    parsed === undefined ||
                    parsed.kind === "barrel" ||
                    (parsed.kind === "svg" && parsed.url)
                )
                    continue;
                // Bun keeps an unused module's imports and licence comment: it counts only when its drawing is there
                const marker = markers.get(path);
                if (marker !== undefined && !(await textOf(output)).includes(marker)) continue;
                packs.add(parsed.pack);
            }
        // an emitted asset of ours counts, whatever `naming.asset` called it, even when its URL module has no bytes
        // in the output
        const sizes = new Set([...assets.values()].map((a) => Buffer.byteLength(a.source)));
        for (const out of result.outputs) {
            if (out.kind !== "asset" || !sizes.has(out.size)) continue;
            const text = await out.text();
            for (const a of assets.values())
                if (a.source === text) {
                    const pack = packOfId(a.id);
                    if (pack !== undefined) packs.add(pack);
                }
        }
        const target = join(outdir ?? root, NOTICE_ASSET);
        if (result.outputs.some((o) => basename(o.path) === NOTICE_ASSET))
            throw new Error(collision(target, "is an output of this build"));
        const text = await core.iconServer().noticeFor([...packs]);
        if (outdir === undefined) {
            if (text !== undefined)
                result.outputs.push(
                    Object.assign(new Blob([text], { type: "text/markdown" }), {
                        path: `./${NOTICE_ASSET}`,
                        kind: "asset",
                        hash: null,
                        loader: "file",
                        sourcemap: null,
                    }),
                );
            return;
        }
        const base = within(outdir, root) ? root : outdir;
        if (text === undefined) {
            await removeOwnedFile(base, target, NOTICE_HEADER);
            return;
        }
        try {
            await applyOwnedFile(base, target, text, { check: false, header: NOTICE_HEADER });
        } catch (e) {
            if (e instanceof OutputError)
                throw new Error(collision(target, "exists and was not written by Pen Icons"));
            throw e;
        }
    });
}

export function bunPlugin(core: PluginCore): NonNullable<UnpluginOptions["bun"]> {
    return { setup: (build) => setupBun(core, build as unknown as BunBuilder) };
}
