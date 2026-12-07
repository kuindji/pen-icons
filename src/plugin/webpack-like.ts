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
    /** webpack: a string, a set or undefined; Rspack: a set. */
    readonly runtime?: unknown;
}
interface HostCompilation {
    compiler: HostCompiler;
    outputOptions: {
        path?: string;
        assetModuleFilename?: unknown;
        hashDigestLength?: number;
    };
    chunks: Iterable<HostChunk>;
    modules: Iterable<HostModule>;
    chunkGraph: { getChunkModules(chunk: HostChunk): Iterable<HostModule> };
    moduleGraph: {
        /** webpack: a set of names; Rspack: an array. True or null: any or unknown; false: none. */
        getUsedExports?(module: HostModule, runtime: never): unknown;
    };
    errors: unknown[];
    warnings: unknown[];
    fileDependencies: DependencySet;
    contextDependencies: DependencySet;
    missingDependencies: DependencySet;
    getAsset(name: string): unknown;
    emitAsset(name: string, source: unknown): void;
    deleteAsset(name: string): void;
    getPath(template: unknown, data: Record<string, unknown>): string;
    hooks: { processAssets: TapPromise<[unknown]> };
}
interface HostCompiler {
    name?: string;
    context: string;
    watchMode?: boolean;
    watching?: { watchOptions?: { ignored?: unknown } };
    options: {
        output: { path?: string; assetModuleFilename?: unknown; hashDigestLength?: number };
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

/**
 * The virtual id a webpack or Rspack module path stands for (unplugin encodes it as the file's name), without the
 * id suffix.
 */
function idOfResource(resource: string | undefined, suffix: string): string | undefined {
    if (resource === undefined) return undefined;
    let name = basename(resource.split("?")[0] ?? resource);
    if (name.startsWith("_virtual_")) name = name.slice("_virtual_".length);
    try {
        name = decodeURIComponent(name);
    } catch {
        return undefined;
    }
    if (!name.startsWith(VIRTUAL_PREFIX)) return undefined;
    return suffix !== "" && name.endsWith(suffix) ? name.slice(0, -suffix.length) : name;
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

/** What the build's own outputs are, for the watcher to ignore. */
export interface OwnOutputs {
    /** Ignored with everything below. */
    dirs: string[];
    files: string[];
    /** Folders whose `.pen-icons-*.tmp` files are ignored. */
    tmpIn: string[];
}

const slashes = (p: string): string => p.replaceAll("\\", "/");

/**
 * The watcher's `ignored` with the build's own outputs added, keeping the user's entries. Strings, never RegExps:
 * webpack shares one watcher pool between `ignored` arrays with equal JSON, and every RegExp is `{}` in JSON. A plain
 * path is ignored with everything below it on webpack; Rspack's globs need the `/**` form too. A user's function or
 * RegExp (Next's default) becomes a function testing it and ours: an array cannot hold either.
 */
export function withIgnored(user: unknown, own: OwnOutputs): unknown {
    if (typeof user === "function" || user instanceof RegExp) {
        const ownTest = (path: string): boolean => {
            const p = slashes(path);
            return (
                own.dirs.some((d) => p === slashes(d) || p.startsWith(`${slashes(d)}/`)) ||
                own.files.some((f) => p === slashes(f)) ||
                own.tmpIn.some((d) =>
                    new RegExp(`^${escapeRegExp(slashes(d))}/\\.pen-icons-[^/]*\\.tmp$`).test(p),
                )
            );
        };
        const userTest: (...args: unknown[]) => unknown =
            user instanceof RegExp
                ? // tested as watchpack tests a RegExp: on the path with forward slashes
                  (path) => typeof path === "string" && user.test(slashes(path))
                : (user as (...args: unknown[]) => unknown);
        return (path: string, ...rest: unknown[]) =>
            ownTest(path) || userTest(path, ...rest) === true;
    }
    const entries: unknown[] =
        user === undefined || user === null || user === ""
            ? []
            : Array.isArray(user)
              ? [...user]
              : [user];
    for (const d of own.dirs) entries.push(slashes(d), `${slashes(d)}/**`);
    for (const f of own.files) entries.push(slashes(f));
    for (const d of own.tmpIn) entries.push(`${slashes(d)}/.pen-icons-*.tmp`);
    return [...new Set(entries)];
}

export function webpackLike(
    core: PluginCore,
    framework: "webpack" | "rspack",
): Pick<UnpluginOptions, "resolveId" | "load" | "webpack" | "rspack"> {
    const { options } = core;
    const suffix = options.idSuffix ?? "";
    const idOf = (resource: string | undefined): string | undefined =>
        idOfResource(resource, suffix);

    /** The outcome of this compiler's last mode B or declaration run, and what selecting the config read. */
    let step: StepResult | undefined;
    let discovery: WatchInputs = mergeWatch();
    /** Packs of the compilation being emitted, for `onPacks`. */
    const packsOf = new WeakMap<HostCompilation, PackId[]>();
    /** Compilations whose notice the plugin emitted. */
    const noticed = new WeakSet<HostCompilation>();
    /** Watch options whose `ignored` has the build's own outputs. */
    const ignoring = new WeakSet<object>();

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
        let template: unknown = c.outputOptions.assetModuleFilename ?? "[hash][ext][query]";
        // a function names the file from the same path data the host would give it
        if (typeof template === "function")
            template = (template as (data: Record<string, unknown>, info: object) => unknown)(
                { filename: name, contentHash },
                {},
            );
        if (typeof template !== "string")
            throw new Error(
                `Pen Icons: output.assetModuleFilename gave ${String(template)}, not a file name`,
            );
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
        const own: OwnOutputs = { dirs: [], files: [], tmpIn: [] };
        const out = compiler.options.output.path;
        if (out !== undefined) own.dirs.push(out);
        try {
            const declaration = declarationPath(await core.iconServer().config());
            if (declaration !== undefined) {
                own.files.push(declaration);
                own.tmpIn.push(dirname(declaration));
            }
        } catch {
            // reported by the build
        }
        // once per watcher: the user's entries as they were, with ours (a new declaration path waits for a restart)
        if (!ignoring.has(w)) {
            ignoring.add(w);
            w.ignored = withIgnored(w.ignored, own);
        }
    }

    /** Whether the host knows that no export of `m` is used in `chunk` (so its drawing is not in the output). */
    function unused(c: HostCompilation, m: HostModule, chunk: HostChunk): boolean {
        const runtime =
            chunk.runtime instanceof Set ? [...(chunk.runtime as Set<string>)] : chunk.runtime;
        let used: unknown;
        try {
            used = c.moduleGraph.getUsedExports?.(m, runtime as never);
        } catch {
            return false;
        }
        if (used === false) return true;
        if (Array.isArray(used)) return used.length === 0;
        return used instanceof Set && used.size === 0;
    }

    /**
     * End of the compilation: the notice from the packs of the modules in its chunks (unless no export of theirs is
     * used) and of every emitted `?url` asset (a module dropped from the chunks still emits its asset), and asset
     * collisions (the asset is then not written).
     */
    async function processAssets(compiler: HostCompiler, c: HostCompilation): Promise<void> {
        registerOn(c, discovery);
        if (step !== undefined) registerOn(c, step.inputs);
        const packs = new Set<PackId>();
        const outDir = c.outputOptions.path;
        for (const chunk of c.chunks)
            for (const top of c.chunkGraph.getChunkModules(chunk))
                for (const m of leaves(top)) {
                    const id = idOf(m.resource);
                    const pack = id === undefined ? undefined : packOfId(id);
                    if (pack !== undefined && !unused(c, m, chunk)) packs.add(pack);
                }
        const seen = new Set<string>();
        for (const top of c.modules)
            for (const m of leaves(top)) {
                const id = idOf(m.resource);
                const pack = id === undefined ? undefined : packOfId(id);
                if (pack === undefined) continue;
                for (const name of assetNames(m)) {
                    if (seen.has(name) || c.getAsset(name) === undefined) continue;
                    seen.add(name);
                    packs.add(pack);
                    if (outDir === undefined) continue;
                    const target = join(outDir, name);
                    const s = await lstat(target).catch(() => undefined);
                    if (s === undefined) continue;
                    let why: string | undefined;
                    if (s.isSymbolicLink()) why = "is a symlink";
                    else if (!s.isFile()) why = "exists and is not a file";
                    else {
                        const asset = c.getAsset(name) as
                            { source: { source(): string | Buffer } } | undefined;
                        const bytes = asset?.source.source();
                        if (
                            bytes !== undefined &&
                            (await readFile(target, "utf8")) !== bytes.toString()
                        )
                            why = "exists with other content";
                    }
                    if (why === undefined) continue;
                    // a build that emits on errors (webpack's development default) must not write it either
                    c.deleteAsset(name);
                    c.errors.push(new compiler.webpack.WebpackError(collision(target, why)));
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
        // a persistent cache never restores modules drawn under another config file ...
        const cache = compiler.options.cache;
        if (
            typeof cache === "object" &&
            cache !== null &&
            "type" in cache &&
            (cache.type === "filesystem" || cache.type === "persistent")
        ) {
            // ... nor `?url` modules named under another asset file name template
            const selected = findConfigFileSync(core.rootOf(), options.config).selected ?? "none";
            const out = compiler.options.output;
            const naming = [
                String(out.assetModuleFilename ?? ""),
                String(out.hashDigestLength ?? ""),
                String(options.assetPlacement ?? ""),
            ];
            const hash = createHash("sha256")
                .update(JSON.stringify([selected, ...naming]))
                .digest("hex")
                .slice(0, 16);
            const own =
                "version" in cache && typeof cache.version === "string" ? cache.version : "";
            Object.assign(cache, { version: `${own}|pen-icons:${hash}` });
        }
        // our modules have no side effects: an import whose value is unused is dropped with its icon
        compiler.options.module.rules.push({
            test: (path: string) => idOf(path) !== undefined,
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
                // a compilation emitted with errors (Next's production default) records nothing
                if (c.errors.length === 0)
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
                const id = core.resolveImport(source);
                return id === undefined ? null : id + suffix;
            } catch (e) {
                // the message names the specifier as written
                if (e instanceof SpecifierError) throw new Error(e.message);
                throw e;
            }
        },
        load: {
            filter: { id: new RegExp(`^${escapeRegExp(VIRTUAL_PREFIX)}`) },
            async handler(raw) {
                const id =
                    suffix !== "" && raw.endsWith(suffix) ? raw.slice(0, -suffix.length) : raw;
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
