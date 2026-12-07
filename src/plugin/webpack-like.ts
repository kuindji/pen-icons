// The webpack and Rspack adapter of the Pen Icons plugin (Node): unplugin's resolver and loader serve the virtual
// modules; the compiler's own hooks run mode B and the declaration file, emit the licence notice and keep the watcher
// and the persistent cache honest. Both hosts share one API for everything used here, typed structurally below.

import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { UnpluginBuildContext, UnpluginOptions } from "unplugin";
import { declarationPath, findConfigFileSync } from "../config/load.js";
import { NOTICE_ASSET, NOTICE_HEADER } from "../generate/outputs.js";
import { inspectOwnedFile, OutputError, removeOwnedFile } from "../generate/write.js";
import type { PackId } from "../packs/ids.js";
import {
    collision,
    escapeRegExp,
    packOfId,
    parsedOf,
    type PluginCore,
    type StepResult,
    VIRTUAL_PREFIX,
    within,
} from "./core.js";
import { urlModule } from "./modules.js";
import { IconLoadError } from "./server.js";
import { SpecifierError } from "./specifier.js";
import { mergeWatch, type WatchInputs } from "./watch.js";

const NAME = "pen-icons";

// ---- the parts of webpack's and Rspack's APIs the adapter uses ----

interface Tap<Args extends unknown[], R = void> {
    tap(name: string | { name: string; stage?: number }, f: (...args: Args) => R): void;
}
interface TapPromise<Args extends unknown[]> {
    tapPromise(
        name: string | { name: string; stage?: number },
        f: (...args: Args) => Promise<void>,
    ): void;
}
interface DependencySet {
    add(path: string): unknown;
}
interface HostModule {
    resource?: string;
    /** A concatenated module's modules. */
    modules?: Iterable<HostModule>;
    buildInfo?: { assets?: Record<string, unknown> | Map<string, unknown> } | null;
}
interface HostChunk {
    readonly name?: string | null;
}
interface HostCompilation {
    compiler: HostCompiler;
    outputOptions: {
        path?: string;
        assetModuleFilename?: unknown;
        hashDigestLength?: number;
    };
    chunks: Iterable<HostChunk>;
    chunkGraph: { getChunkModules(chunk: HostChunk): Iterable<HostModule> };
    errors: unknown[];
    warnings: unknown[];
    fileDependencies: DependencySet;
    contextDependencies: DependencySet;
    missingDependencies: DependencySet;
    getAsset(name: string): unknown;
    emitAsset(name: string, source: unknown): void;
    getPath(template: unknown, data: Record<string, unknown>): string;
    hooks: { processAssets: TapPromise<[unknown]> };
}
interface HostCompiler {
    name?: string;
    context: string;
    watchMode?: boolean;
    watching?: { watchOptions?: { ignored?: unknown } };
    options: {
        output: { path?: string };
        cache?: unknown;
        module: { rules: unknown[] };
    };
    webpack: {
        WebpackError: new (message: string) => Error;
        Compilation: { PROCESS_ASSETS_STAGE_SUMMARIZE: number };
        sources: { RawSource: new (source: string) => unknown };
    };
    getInfrastructureLogger?(name: string): {
        info(line: string): void;
        warn(line: string): void;
        error(line: string): void;
    };
    hooks: {
        beforeRun: TapPromise<[HostCompiler]>;
        watchRun: TapPromise<[HostCompiler]>;
        thisCompilation: Tap<[HostCompilation]>;
        shouldEmit: Tap<[HostCompilation], boolean | undefined>;
        afterEmit: TapPromise<[HostCompilation]>;
    };
}
interface HostLoaderContext {
    clearDependencies(): void;
    addDependency(path: string): void;
    addContextDependency(path: string): void;
    addMissingDependency(path: string): void;
    emitFile(
        name: string,
        content: string,
        sourceMap?: undefined,
        info?: Record<string, unknown>,
    ): void;
    _compilation?: HostCompilation;
}

/** The virtual id a webpack or Rspack module path stands for (unplugin encodes it as the file's name). */
function idOfResource(resource: string | undefined): string | undefined {
    if (resource === undefined) return undefined;
    let name = basename(resource.split("?")[0] ?? resource);
    if (name.startsWith("_virtual_")) name = name.slice("_virtual_".length);
    try {
        name = decodeURIComponent(name);
    } catch {
        return undefined;
    }
    return name.startsWith(VIRTUAL_PREFIX) ? name : undefined;
}

/** The modules of a chunk module: itself, or a concatenated module's parts. */
function* leaves(m: HostModule): Generator<HostModule> {
    if (m.modules === undefined) {
        yield m;
        return;
    }
    for (const inner of m.modules) yield* leaves(inner);
}

/** The names of the assets a module emitted (restored with it from a persistent cache). */
function assetNames(m: HostModule): string[] {
    const assets = m.buildInfo?.assets;
    if (assets === undefined || assets === null) return [];
    return assets instanceof Map ? [...assets.keys()] : Object.keys(assets);
}

/** The watcher's `ignored` with `extra` added (each entry kept as the user wrote it). */
function withIgnored(user: unknown, extra: RegExp[]): unknown[] {
    const own = user === undefined || user === null ? [] : Array.isArray(user) ? [...user] : [user];
    return [...own, ...extra];
}

/** A path as a pattern of the watcher's (forward slashes, as both hosts match). */
const exactly = (path: string, below = false): RegExp =>
    new RegExp(`^${escapeRegExp(path.replaceAll("\\", "/"))}${below ? "(?:/|$)" : "$"}`);

export function webpackLike(
    core: PluginCore,
    framework: "webpack" | "rspack",
): Pick<UnpluginOptions, "resolveId" | "load" | "webpack" | "rspack"> {
    const { options } = core;

    /** The outcome of this compiler's last mode B or declaration run, and what selecting the config read. */
    let step: StepResult | undefined;
    let discovery: WatchInputs = mergeWatch();
    /** Packs of the compilation being emitted, for `onPacks`. */
    const packsOf = new WeakMap<HostCompilation, PackId[]>();
    /** Compilations whose notice the plugin emitted. */
    const noticed = new WeakSet<HostCompilation>();

    const registerOn = (c: HostCompilation, inputs: WatchInputs): void => {
        for (const f of inputs.files) c.fileDependencies.add(f);
        for (const d of inputs.dirs) c.contextDependencies.add(d);
        for (const m of inputs.missing) c.missingDependencies.add(m);
    };
    const registerOnModule = (lc: HostLoaderContext, inputs: WatchInputs): void => {
        for (const f of inputs.files) lc.addDependency(f);
        for (const d of inputs.dirs) lc.addContextDependency(d);
        for (const m of inputs.missing) lc.addMissingDependency(m);
    };

    /**
     * The asset's name from the compilation's `output.assetModuleFilename`, as the host names its own asset modules:
     * `[hash]` and `[contenthash]` are the asset's content hash (filled in here, the same on both hosts), the rest is
     * the host's `getPath` with the asset's file name.
     */
    function assetFileName(c: HostCompilation, name: string, source: string): string {
        const full = createHash("sha256").update(source).digest("hex");
        const length = c.outputOptions.hashDigestLength ?? 20;
        const contentHash = full.slice(0, length);
        let template = c.outputOptions.assetModuleFilename ?? "[hash][ext][query]";
        if (typeof template === "string")
            template = template.replace(
                /\[(?:contenthash|hash)(?::(\d+))?\]/g,
                (_, n: string | undefined) => full.slice(0, n === undefined ? length : Number(n)),
            );
        return c.getPath(template, { filename: name, contentHash });
    }

    /** Mode B, or (in watch mode) the declaration file: before the compilation, never rejecting. */
    async function beforeBuild(compiler: HostCompiler, watching: boolean): Promise<void> {
        discovery = await core.discoveryInputs();
        await core.printNotes();
        step = undefined;
        if (core.generateMode) {
            step = await core.runGenerate(watching);
            if (step.line !== undefined) core.logger.info(step.line);
        } else if (core.declarationOn && watching) step = await core.runDeclaration(false);
        if (watching) await ignoreOwnOutputs(compiler);
    }

    /** The build's outputs and the declaration (with its temporary files) never trigger a rebuild. */
    async function ignoreOwnOutputs(compiler: HostCompiler): Promise<void> {
        const w = compiler.watching?.watchOptions;
        if (w === undefined) return;
        const patterns: RegExp[] = [];
        const out = compiler.options.output.path;
        if (out !== undefined) patterns.push(exactly(out, true));
        try {
            const declaration = declarationPath(await core.iconServer().config());
            if (declaration !== undefined)
                patterns.push(
                    exactly(declaration),
                    new RegExp(
                        `^${escapeRegExp(dirname(declaration).replaceAll("\\", "/"))}/\\.pen-icons-[0-9a-f]+\\.tmp$`,
                    ),
                );
        } catch {
            // reported by the build
        }
        const known = new Set(
            (Array.isArray(w.ignored) ? w.ignored : []).map((p: unknown) => String(p)),
        );
        const added = patterns.filter((p) => !known.has(String(p)));
        if (added.length > 0) w.ignored = withIgnored(w.ignored, added);
    }

    /** End of the compilation: the notice from the packs of the modules in its chunks, and asset collisions. */
    async function processAssets(compiler: HostCompiler, c: HostCompilation): Promise<void> {
        registerOn(c, discovery);
        if (step !== undefined) registerOn(c, step.inputs);
        const packs = new Set<PackId>();
        const outDir = c.outputOptions.path;
        for (const chunk of c.chunks)
            for (const top of c.chunkGraph.getChunkModules(chunk))
                for (const m of leaves(top)) {
                    const id = idOfResource(m.resource);
                    if (id === undefined) continue;
                    const pack = packOfId(id);
                    if (pack === undefined) continue;
                    packs.add(pack);
                    if (outDir === undefined) continue;
                    for (const name of assetNames(m)) {
                        const target = join(outDir, name);
                        const s = await lstat(target).catch(() => undefined);
                        if (s === undefined) continue;
                        const fail = (why: string) =>
                            c.errors.push(
                                new compiler.webpack.WebpackError(collision(target, why)),
                            );
                        if (s.isSymbolicLink()) fail("is a symlink");
                        else if (!s.isFile()) fail("exists and is not a file");
                        else {
                            const asset = c.getAsset(name) as
                                { source: { source(): string | Buffer } } | undefined;
                            const bytes = asset?.source.source();
                            if (
                                bytes !== undefined &&
                                (await readFile(target, "utf8")) !== bytes.toString()
                            )
                                fail("exists with other content");
                        }
                    }
                }
        const list = [...packs].sort();
        if (options.onPacks !== undefined) {
            packsOf.set(c, list);
            return;
        }
        const text = await core.iconServer().noticeFor(list);
        if (text === undefined) return;
        const error = (message: string): void => {
            c.errors.push(new compiler.webpack.WebpackError(message));
        };
        if (c.getAsset(NOTICE_ASSET) !== undefined)
            return error(collision(NOTICE_ASSET, "is already an output of this build"));
        if (outDir !== undefined) {
            try {
                await inspectOwnedFile(outDir, join(outDir, NOTICE_ASSET), NOTICE_HEADER);
            } catch (e) {
                if (e instanceof OutputError)
                    return error(
                        collision(
                            join(outDir, NOTICE_ASSET),
                            "exists and was not written by Pen Icons",
                        ),
                    );
                throw e;
            }
        }
        c.emitAsset(NOTICE_ASSET, new compiler.webpack.sources.RawSource(text));
        noticed.add(c);
    }

    function apply(compiler: HostCompiler): void {
        core.bundlerRoot(compiler.context);
        const logger = compiler.getInfrastructureLogger?.(NAME);
        if (logger !== undefined)
            core.logger = {
                info: (line) => logger.info(line),
                warn: (line) => logger.warn(line),
                error: (line) => logger.error(line),
            };
        // a persistent cache never restores modules drawn under another config file
        const cache = compiler.options.cache;
        if (
            typeof cache === "object" &&
            cache !== null &&
            "type" in cache &&
            (cache.type === "filesystem" || cache.type === "persistent")
        ) {
            const selected = findConfigFileSync(core.rootOf(), options.config).selected ?? "none";
            const hash = createHash("sha256").update(selected).digest("hex").slice(0, 16);
            const own =
                "version" in cache && typeof cache.version === "string" ? cache.version : "";
            Object.assign(cache, { version: `${own}|pen-icons:${hash}` });
        }
        // our modules have no side effects: an import whose value is unused is dropped with its icon
        compiler.options.module.rules.push({
            test: (path: string) => idOfResource(path) !== undefined,
            sideEffects: false,
        });
        compiler.hooks.beforeRun.tapPromise(NAME, (c) => beforeBuild(c, false));
        compiler.hooks.watchRun.tapPromise(NAME, (c) => beforeBuild(c, true));
        compiler.hooks.thisCompilation.tap(NAME, (c) => {
            registerOn(c, discovery);
            if (step !== undefined) {
                registerOn(c, step.inputs);
                if (step.error !== undefined) {
                    const message = step.error;
                    // a failed mode B fails the build; a declaration that was not written only warns
                    (core.generateMode ? c.errors : c.warnings).push(
                        new compiler.webpack.WebpackError(message),
                    );
                }
            }
            c.hooks.processAssets.tapPromise(
                { name: NAME, stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_SUMMARIZE },
                () => processAssets(compiler, c),
            );
        });
        compiler.hooks.shouldEmit.tap(NAME, () =>
            core.generateMode && step?.error !== undefined ? false : undefined,
        );
        compiler.hooks.afterEmit.tapPromise(NAME, async (c) => {
            if (options.onPacks !== undefined) {
                await options.onPacks(compiler.name, packsOf.get(c) ?? []);
                return;
            }
            const outDir = c.outputOptions.path;
            if (noticed.has(c) || c.errors.length > 0 || outDir === undefined) return;
            // a build with no Pen Icons pack leaves no notice of an earlier build behind
            await removeOwnedFile(
                within(outDir, core.rootOf()) ? core.rootOf() : outDir,
                join(outDir, NOTICE_ASSET),
                NOTICE_HEADER,
            );
        });
    }

    /** The loader context of a `load` call (unplugin's native build context). */
    function loaderContextOf(ctx: UnpluginBuildContext): HostLoaderContext {
        const native = ctx.getNativeBuildContext?.();
        const lc =
            native !== undefined &&
            (native.framework === "webpack" || native.framework === "rspack")
                ? native.loaderContext
                : undefined;
        if (lc === undefined) throw new Error(`Pen Icons: no ${framework} loader context`);
        return lc as unknown as HostLoaderContext;
    }

    return {
        resolveId(source) {
            try {
                return core.resolveImport(source) ?? null;
            } catch (e) {
                // the message names the specifier as written
                if (e instanceof SpecifierError) throw new Error(e.message);
                throw e;
            }
        },
        load: {
            filter: { id: new RegExp(`^${escapeRegExp(VIRTUAL_PREFIX)}`) },
            async handler(id) {
                if (parsedOf(id) === undefined) return null;
                const lc = loaderContextOf(this);
                // the module's inputs are what it was drawn from, not unplugin's in-memory placeholder file, which a
                // new process recreates (with a new time) and so would never let a persistent cache reuse the module
                lc.clearDependencies();
                let served;
                try {
                    served = await core.serve(id);
                } catch (e) {
                    if (e instanceof IconLoadError) {
                        registerOnModule(lc, e.watch);
                        throw new Error(e.message);
                    }
                    throw e;
                }
                if (served === undefined) return null;
                registerOnModule(lc, served.watch);
                if ("code" in served) return served.code;
                const { asset } = served;
                const c = lc._compilation;
                if (c === undefined) throw new Error(`Pen Icons: no ${framework} compilation`);
                const fileName = assetFileName(c, asset.name, asset.source);
                const placement = options.assetPlacement?.({
                    compilerName: c.compiler.name,
                    fileName,
                }) ?? {
                    emitName: fileName,
                    publicUrlExpression: `__webpack_public_path__ + ${JSON.stringify(fileName)}`,
                };
                lc.emitFile(placement.emitName, asset.source, undefined, {
                    sourceFilename: asset.name,
                });
                return urlModule(placement.publicUrlExpression, asset.licence, "esm");
            },
        },
        [framework]: (compiler: unknown) => apply(compiler as HostCompiler),
    };
}
