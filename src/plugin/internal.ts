// The Pen Icons bundler plugin over unplugin (Node): resolves our specifiers to virtual modules the icon server
// draws, emits the licence notice and `?url` assets, and runs mode B and the declaration file. Not a package entry:
// the entries (`pen-icons/vite`, …) wrap `penIcons` with their own host's types.

import { existsSync } from "node:fs";
import { lstat, readFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { Plugin as RollupPlugin } from "rollup";
import { createUnplugin, type UnpluginInstance, type UnpluginOptions } from "unplugin";
import type { Plugin as VitePlugin, UserConfig, ViteDevServer } from "vite";
import { declarationPath } from "../config/load.js";
import { TARGETS } from "../config/schema.js";
import { NOTICE_ASSET, NOTICE_HEADER } from "../generate/outputs.js";
import { inspectOwnedFile, OutputError, ownedOutputs, removeOwnedFile } from "../generate/write.js";
import type { PackId } from "../packs/ids.js";
import {
    collision,
    createPluginCore,
    describe,
    escapeRegExp,
    type InternalOptions,
    packOfId,
    type PluginCore,
    VIRTUAL_PREFIX,
    within,
} from "./core.js";
import { esbuildPlugin, bunPlugin } from "./esbuild-like.js";
import { urlModule } from "./modules.js";
import type { PenIconsOptions } from "./options.js";
import { outputDir, outputsOf, uncoveredOutputs } from "./rollup-watch.js";
import { serialRunner } from "./serial.js";
import { IconLoadError, type Served } from "./server.js";
import { SpecifierError } from "./specifier.js";
import { watchConfigInputs } from "./watch-config.js";
import type { WatchInputs } from "./watch.js";
import { webpackLike } from "./webpack-like.js";

export { type InternalOptions, packOfId, VIRTUAL_PREFIX } from "./core.js";

/** What a failed mode B run guards: the files an earlier run wrote, and the target folders under `out.dir`. */
interface GeneratedFiles {
    owned: string[];
    targetDirs: string[];
}

/** Extensions an extensionless import of a file in a target folder may be resolved with. */
const IMPORT_EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".mjs", ".cjs", ".json", ".svg"];

/** Whether an import of `path` (with or without its extension, or a folder's index) finds a file. */
const existsAsImport = (path: string): boolean =>
    existsSync(path) ||
    IMPORT_EXTENSIONS.some((e) => existsSync(`${path}${e}`) || existsSync(join(path, `index${e}`)));

/** The Vite hooks also serve Rollup, whose plugin context they share. */
type RollupLikeHooks = Pick<
    VitePlugin,
    "resolveId" | "load" | "buildStart" | "generateBundle" | "writeBundle"
>;

/** The Rollup and Vite plugin. */
function rollupAndVite(core: PluginCore): Pick<UnpluginOptions, "vite" | "rollup"> {
    const { options, rootOf, generateMode, checkOnly, declarationOn } = core;
    const iconServer = () => core.iconServer();
    const logger = {
        info: (line: string) => core.logger.info(line),
        warn: (line: string) => core.logger.warn(line),
        error: (line: string) => core.logger.error(line),
    };
    const printNotes = () => core.printNotes();
    const discoveryInputs = () => core.discoveryInputs();
    const runGenerate = (watching: boolean) => core.runGenerate(watching);
    const runDeclaration = (check: boolean) => core.runDeclaration(check);
    const bundlerRoot = (r: string) => core.bundlerRoot(r);

    // ---- Rollup and Vite ----

    let serving = false;
    let viteWatch = false;
    let publicDir: string | undefined;
    let vite: ViteDevServer | undefined;
    // the `?url` assets emitted in the current build: reference → pack and bytes
    const emitted = new Map<string, { pack: PackId; source: string }>();
    const watchAll = (ctx: { addWatchFile(id: string): void }, inputs: WatchInputs): void => {
        for (const p of [...inputs.files, ...inputs.dirs, ...inputs.missing]) ctx.addWatchFile(p);
    };

    /** The module code for a virtual id, with its inputs registered (also when it fails). */
    async function loadVirtual(
        ctx: {
            addWatchFile(id: string): void;
            emitFile(file: { type: "asset"; name: string; source: string }): string;
        },
        id: string,
    ): Promise<string | undefined> {
        let served: Served | undefined;
        try {
            served = await core.serve(id);
        } catch (e) {
            if (e instanceof IconLoadError) watchAll(ctx, e.watch);
            throw e;
        }
        if (served === undefined) return undefined;
        watchAll(ctx, served.watch);
        if ("code" in served) return served.code;
        const { asset } = served;
        if (serving) {
            // the dev server emits no assets: the same bytes as a data URL
            const url = `data:image/svg+xml,${encodeURIComponent(asset.source)}`;
            return urlModule(JSON.stringify(url), asset.licence, "esm");
        }
        const ref = ctx.emitFile({ type: "asset", name: asset.name, source: asset.source });
        const pack = packOfId(id);
        if (pack !== undefined) emitted.set(ref, { pack, source: asset.source });
        return urlModule(`import.meta.ROLLUP_FILE_URL_${ref}`, asset.licence, "esm");
    }

    /** Build start in a build (any watch rebuild included): mode B, or the declaration file in watch mode. */
    async function startBuild(ctx: {
        addWatchFile(id: string): void;
        error(message: string): never;
        warn(message: string): void;
        meta: object;
    }): Promise<void> {
        emitted.clear();
        watchAll(ctx, await discoveryInputs());
        await printNotes();
        const watching = viteWatch || ("watchMode" in ctx.meta && ctx.meta.watchMode === true);
        if (generateMode) {
            const r = await runGenerate(watching);
            watchAll(ctx, r.inputs);
            if (r.error !== undefined) ctx.error(r.error);
            if (r.line !== undefined) logger.info(r.line);
        } else if (declarationOn && watching) {
            const r = await runDeclaration(false);
            watchAll(ctx, r.inputs);
            if (r.error !== undefined) ctx.warn(r.error);
        }
    }

    const rollupLike: RollupLikeHooks = {
        resolveId(source) {
            try {
                return core.resolveImport(source) ?? null;
            } catch (e) {
                if (e instanceof SpecifierError) this.error(e.message);
                throw e;
            }
        },

        async load(id) {
            if (!id.startsWith(VIRTUAL_PREFIX)) return null;
            try {
                const code = await loadVirtual(
                    {
                        addWatchFile: (p) => this.addWatchFile(p),
                        emitFile: (f) => this.emitFile(f),
                    },
                    id,
                );
                return code === undefined ? null : { code, moduleSideEffects: false };
            } catch (e) {
                if (e instanceof IconLoadError) this.error(e.message);
                throw e;
            }
        },

        async buildStart() {
            await startBuild(this);
        },

        // after every other plugin's generateBundle, so an asset another plugin emits under the notice's name is seen
        generateBundle: {
            order: "post",
            async handler(outputOptions, bundle, isWrite) {
                const outDir = outputDir(outputOptions);
                const packs = new Set<PackId>();
                for (const file of Object.values(bundle)) {
                    if (file.type !== "chunk") continue;
                    for (const [id, m] of Object.entries(file.modules)) {
                        const pack = m.renderedLength > 0 ? packOfId(id) : undefined;
                        if (pack !== undefined) packs.add(pack);
                    }
                }
                for (const [ref, asset] of emitted) {
                    let fileName: string;
                    try {
                        fileName = this.getFileName(ref);
                    } catch {
                        continue; // emitted by another build
                    }
                    if (bundle[fileName] === undefined) continue;
                    packs.add(asset.pack);
                    if (!isWrite || outDir === undefined) continue;
                    const target = join(outDir, fileName);
                    const s = await lstat(target).catch(() => undefined);
                    if (s === undefined) continue;
                    if (s.isSymbolicLink()) this.error(collision(target, "is a symlink"));
                    if (!s.isFile()) this.error(collision(target, "exists and is not a file"));
                    if ((await readFile(target, "utf8")) !== asset.source)
                        this.error(collision(target, "exists with other content"));
                }
                if (options.onPacks !== undefined) return;
                const text = await iconServer().noticeFor([...packs]);
                if (text === undefined) return;
                if (bundle[NOTICE_ASSET] !== undefined)
                    this.error(collision(NOTICE_ASSET, "is already an output of this build"));
                if (isWrite && outDir !== undefined) {
                    try {
                        await inspectOwnedFile(outDir, join(outDir, NOTICE_ASSET), NOTICE_HEADER);
                    } catch (e) {
                        if (e instanceof OutputError)
                            this.error(
                                collision(
                                    join(outDir, NOTICE_ASSET),
                                    "exists and was not written by Pen Icons",
                                ),
                            );
                        throw e;
                    }
                }
                this.emitFile({ type: "asset", fileName: NOTICE_ASSET, source: text });
            },
        },

        async writeBundle(outputOptions, bundle) {
            if (options.onPacks !== undefined || bundle[NOTICE_ASSET] !== undefined) return;
            const outDir = outputDir(outputOptions);
            // a build with no Pen Icons pack leaves no notice of an earlier build behind; the notice must be reached
            // without a symlink from the root (from the output folder itself when that is outside the root)
            if (outDir !== undefined)
                await removeOwnedFile(
                    within(outDir, rootOf()) ? rootOf() : outDir,
                    join(outDir, NOTICE_ASSET),
                    NOTICE_HEADER,
                );
        },
    };

    // ---- Vite's dev server ----

    /**
     * The last dev-time run's failure: its message and, when the config loaded, the files an earlier `generate` wrote
     * (its manifest's list) and the target folders it writes into (undefined when the config itself failed).
     */
    let devFailure: { message: string; generated: GeneratedFiles | undefined } | undefined;
    /** The last dev-time run's failure messages (none when it succeeded). */
    let devErrors: string[] = [];

    /**
     * Sends a failure to the connected pages. With none connected it is not sent (Vite would keep it for the next
     * page even after a later run succeeds): pages that connect get the current failures instead.
     */
    function sendError(message: string): void {
        if (vite !== undefined && vite.ws.clients.size > 0)
            vite.ws.send({ type: "error", err: { message, stack: "" } });
    }

    /** The declaration file and mode B, at start and after a change; failures are logged and sent to the page. */
    const devRunner = serialRunner(async () => {
        const errors: string[] = [];
        let failure: typeof devFailure;
        if (generateMode) {
            const r = await runGenerate(true);
            if (r.error !== undefined) {
                let generated: GeneratedFiles | undefined;
                try {
                    const c = await iconServer().config();
                    if (c.config.out.dir !== undefined) {
                        const outDir = resolve(c.baseDir, c.config.out.dir);
                        generated = {
                            owned: await ownedOutputs(outDir),
                            targetDirs: TARGETS.map((t) => join(outDir, t)),
                        };
                    }
                } catch {
                    // the config itself failed
                }
                failure = { message: r.error, generated };
                errors.push(r.error);
            } else if (r.line !== undefined) logger.info(r.line);
        } else if (declarationOn) {
            const r = await runDeclaration(checkOnly);
            if (r.error !== undefined) errors.push(r.error);
        }
        devFailure = failure;
        devErrors = errors;
        // generated modules Vite already transformed must fail too, not be served from its cache
        if (failure?.generated !== undefined && vite !== undefined)
            invalidateUnder(vite, failure.generated.owned);
        for (const message of errors) {
            logger.error(message);
            sendError(message);
        }
    });
    // the first run, shared by every environment's build start
    let devStart: Promise<void> | undefined;

    /** Drops every served Pen Icons module from Vite's module graphs (their importers follow). */
    function invalidateAll(server: ViteDevServer): void {
        for (const env of Object.values(server.environments))
            for (const [id, mod] of env.moduleGraph.idToModuleMap)
                if (id.startsWith(VIRTUAL_PREFIX)) env.moduleGraph.invalidateModule(mod);
    }

    /** Drops every module of one of `paths` from Vite's module graphs. */
    function invalidateUnder(server: ViteDevServer, paths: readonly string[]): void {
        for (const env of Object.values(server.environments))
            for (const mod of env.moduleGraph.idToModuleMap.values()) {
                const file = mod.file;
                if (file !== null && paths.includes(file)) env.moduleGraph.invalidateModule(mod);
            }
    }

    /**
     * While the last run failed, a module an earlier `generate` wrote fails with that run's message (not a stale
     * drawing), and so does an import of a file not there (yet) in a target folder (not a missing file). The app's
     * own files beside them keep working.
     */
    function failedOutput(path: string): string | undefined {
        const f = devFailure;
        if (f === undefined || f.generated === undefined) return undefined;
        const { owned, targetDirs } = f.generated;
        if (owned.includes(path)) return f.message;
        return targetDirs.some((d) => within(path, d)) && !existsAsImport(path)
            ? f.message
            : undefined;
    }

    /** The file a dev-server import or id names, when it is a path. */
    function devPath(source: string, importer: string | undefined): string | undefined {
        if (source.startsWith("\0")) return undefined;
        const bare = source.split("?")[0] ?? source;
        if (isAbsolute(bare)) return within(bare, rootOf()) ? bare : join(rootOf(), bare);
        if (!bare.startsWith(".")) return undefined;
        const from = importer === undefined ? undefined : (importer.split("?")[0] ?? importer);
        return resolve(from === undefined ? rootOf() : dirname(from), bare);
    }

    /**
     * Keeps the current failures in front of each page that connects, and a config error the visible overlay: sent
     * again right after any other error the server sends.
     */
    function keepConfigErrorVisible(server: ViteDevServer): void {
        const ws = server.ws;
        const send = ws.send.bind(ws) as (...args: unknown[]) => void;
        const configError = (): string | undefined =>
            devFailure !== undefined && devFailure.generated === undefined
                ? devFailure.message
                : undefined;
        let resending = false;
        ws.send = ((...args: unknown[]) => {
            send(...args);
            const [payload] = args;
            const message = configError();
            if (
                message === undefined ||
                resending ||
                typeof payload !== "object" ||
                payload === null ||
                !("type" in payload) ||
                payload.type !== "error" ||
                ("err" in payload &&
                    typeof payload.err === "object" &&
                    payload.err !== null &&
                    "message" in payload.err &&
                    payload.err.message === message)
            )
                return;
            resending = true;
            try {
                send({ type: "error", err: { message, stack: "" } });
            } finally {
                resending = false;
            }
        }) as typeof ws.send;
        // the current failures, the config's last, for each page that connects
        ws.on("connection", () => {
            for (const message of devErrors) send({ type: "error", err: { message, stack: "" } });
        });
    }

    const vitePlugin: Partial<VitePlugin> = {
        ...rollupLike,

        async config(user, env) {
            serving = env.command === "serve";
            bundlerRoot(user.root ?? process.cwd());
            const out: UserConfig = {
                optimizeDeps: { exclude: ["pen-icons"] },
                ssr: { noExternal: ["pen-icons"] },
            };
            const watch = user.build?.watch;
            if (env.command === "build" && watch !== undefined && watch !== null) {
                // the build's own outputs and the declaration never trigger a rebuild
                const dirs: string[] = [resolve(rootOf(), user.build?.outDir ?? "dist")];
                const outputs = [
                    user.build?.rollupOptions?.output,
                    (user.build as { rolldownOptions?: { output?: unknown } } | undefined)
                        ?.rolldownOptions?.output,
                ];
                for (const o of outputs.flatMap(outputsOf)) {
                    const dir = outputDir(o);
                    if (dir !== undefined) dirs.push(dir);
                }
                const patterns = dirs.map((d) => new RegExp(`^${escapeRegExp(d)}(?:[\\\\/]|$)`));
                try {
                    const declaration = declarationPath(await iconServer().config());
                    if (declaration !== undefined)
                        patterns.push(
                            new RegExp(`^${escapeRegExp(declaration)}$`),
                            new RegExp(
                                `^${escapeRegExp(dirname(declaration))}[\\\\/]\\.pen-icons-[0-9a-f]+\\.tmp$`,
                            ),
                        );
                } catch {
                    // reported by the build
                }
                // Rolldown-based Vite (8+) reads `exclude`; Rollup-based Vite (6, 7) the chokidar option
                out.build = {
                    watch: Object.assign(
                        { exclude: patterns },
                        { chokidar: { ignored: patterns } },
                    ),
                };
            }
            return out;
        },

        async configResolved(config) {
            bundlerRoot(config.root);
            core.logger = {
                info: (line) => config.logger.info(line),
                warn: (line) => config.logger.warn(line),
                error: (line) => config.logger.error(line),
            };
            viteWatch = config.command === "build" && config.build.watch !== null;
            publicDir = config.publicDir === "" ? undefined : config.publicDir;
            // Vite copies the public folder before any build hook: a notice there that is not ours fails first
            if (config.command === "build" && publicDir !== undefined) {
                try {
                    await inspectOwnedFile(publicDir, join(publicDir, NOTICE_ASSET), NOTICE_HEADER);
                } catch (e) {
                    if (e instanceof OutputError)
                        throw new Error(
                            collision(
                                join(publicDir, NOTICE_ASSET),
                                "exists and was not written by Pen Icons",
                            ),
                        );
                    throw e;
                }
            }
        },

        configureServer(server) {
            // a plugin instance used for another server starts afresh
            vite = server;
            devStart = undefined;
            devFailure = undefined;
            devErrors = [];
            keepConfigErrorVisible(server);
            if (!generateMode && declarationOn) devStart ??= devRunner.run();
            const watcher = watchConfigInputs(rootOf(), options.config, (_kind, path) => {
                iconServer().fileChanged(path);
                invalidateAll(server);
                devRunner.run().then(
                    () => {
                        // a reload would clear the overlay showing a failure
                        if (devErrors.length === 0)
                            server.ws.send({ type: "full-reload", path: "*" });
                    },
                    (e: unknown) => sendError(`Pen Icons: ${describe(e)}`),
                );
            });
            const close = server.close.bind(server);
            server.close = async () => {
                watcher.close();
                return close();
            };
        },

        async buildStart() {
            if (!serving) return startBuild(this);
            emitted.clear();
            await printNotes();
            // mode B's first run happens before the dev server serves anything; it never throws
            if (generateMode)
                await (devStart ??= devRunner.run().catch((e: unknown) => {
                    logger.error(`Pen Icons: ${describe(e)}`);
                }));
        },

        resolveId(source, importer, opts) {
            if (serving && devFailure !== undefined) {
                const path = devPath(source, importer);
                const message = path === undefined ? undefined : failedOutput(path);
                if (message !== undefined) this.error(message);
            }
            const hook = rollupLike.resolveId;
            return typeof hook === "function" ? hook.call(this, source, importer, opts) : null;
        },

        load(id, opts) {
            if (serving && devFailure !== undefined) {
                const path = devPath(id, undefined);
                const message = path === undefined ? undefined : failedOutput(path);
                if (message !== undefined) this.error(message);
            }
            const hook = rollupLike.load;
            return typeof hook === "function" ? hook.call(this, id, opts) : null;
        },
    };

    const rollupPlugin: Partial<RollupPlugin> = {
        // the hooks use only what Rollup's own plugin context has too (Vite types it as Rolldown's)
        ...(rollupLike as unknown as Partial<RollupPlugin>),

        async options(raw) {
            if (!this.meta.watchMode) return null;
            const c = await iconServer()
                .config()
                .catch(() => undefined); // a failing config is reported by the build
            if (c === undefined) return null;
            const message = uncoveredOutputs(
                c,
                generateMode,
                raw as { output?: unknown; watch?: unknown },
            );
            if (message !== undefined) throw new Error(message);
            return null;
        },
    };
    return { vite: vitePlugin, rollup: rollupPlugin };
}

/**
 * The plugin with `base` options under the user's: what `penIcons` is with the defaults, and what `pen-icons/next`
 * builds with its own. Each bundler gets its own hooks over one core per plugin instance.
 */
export function createPenIcons(
    base: InternalOptions,
): UnpluginInstance<PenIconsOptions | undefined, false> {
    return createUnplugin<PenIconsOptions | undefined, false>((user, meta): UnpluginOptions => {
        const core = createPluginCore({ ...base, ...user });
        const named = { name: "pen-icons", enforce: "pre" as const };
        switch (meta.framework) {
            case "webpack":
            case "rspack":
                return { ...named, ...webpackLike(core, meta.framework) };
            case "esbuild":
                return { ...named, esbuild: esbuildPlugin(core) };
            case "bun":
                return { ...named, bun: bunPlugin(core) };
            default:
                return { ...named, ...rollupAndVite(core) };
        }
    });
}
