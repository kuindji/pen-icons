// The Pen Icons bundler plugin over unplugin (Node): resolves our specifiers to virtual modules the icon server
// draws, emits the licence notice and `?url` assets, and runs mode B and the declaration file. Not a package entry:
// the entries (`pen-icons/vite`, …) wrap `penIcons` with their own host's types.

import { lstat, readFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { createUnplugin, type UnpluginInstance, type UnpluginOptions } from "unplugin";
import type { Plugin as VitePlugin, UserConfig, ViteDevServer } from "vite";
import { ConfigError } from "../config/errors.js";
import { declarationPath } from "../config/load.js";
import { NOTICE_ASSET, NOTICE_HEADER } from "../generate/outputs.js";
import { configInputs } from "../generate/project.js";
import { failureLine, generate } from "../generate/run.js";
import { writeTypes } from "../generate/types-file.js";
import { inspectOwnedFile, OutputError, removeOwnedFile } from "../generate/write.js";
import type { PackId } from "../packs/ids.js";
import { urlModule } from "./modules.js";
import type { PenIconsOptions } from "./options.js";
import { serialRunner } from "./serial.js";
import { createIconServer, IconLoadError, type IconServer, type Served } from "./server.js";
import { moduleKey, type ParsedImport, parseSpecifier, SpecifierError } from "./specifier.js";
import { watchConfigInputs } from "./watch-config.js";
import { mergeWatch, type WatchInputs } from "./watch.js";

export interface InternalOptions extends PenIconsOptions {
    /** Write (or, with `generate: "check"`, check) the declaration file in dev and watch mode; default true. */
    declaration?: boolean;
    /** Where a `?url` asset goes and how its module names it (webpack and Rspack; Section 4). */
    assetPlacement?: (ctx: { compilerName: string | undefined; fileName: string }) => {
        emitName: string;
        publicUrlExpression: string;
    };
    /** Receives the packs of each emitted compilation, instead of the plugin emitting the notice (Next). */
    onPacks?: (compilerName: string | undefined, packs: PackId[]) => void | Promise<void>;
    /** The config lookup root, instead of the bundler's. */
    root?: string;
}

/** The id of every module Pen Icons serves: one per import, whichever prefix named it. */
export const VIRTUAL_PREFIX = "\0pen-icons:";

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The import a virtual id stands for. */
function parsedOf(id: string): { specifier: string; parsed: ParsedImport } | undefined {
    if (!id.startsWith(VIRTUAL_PREFIX)) return undefined;
    const specifier = `pen-icons/${id.slice(VIRTUAL_PREFIX.length)}`;
    try {
        const parsed = parseSpecifier(specifier);
        return parsed === undefined ? undefined : { specifier, parsed };
    } catch {
        return undefined;
    }
}

/** The pack of a virtual id's icon (undefined for a barrel or any other id). */
export function packOfId(id: string): PackId | undefined {
    const p = parsedOf(id)?.parsed;
    return p === undefined || p.kind === "barrel" ? undefined : p.pack;
}

/** Whether `path` is `dir` or inside it. */
const within = (path: string, dir: string): boolean => {
    const rel = relative(dir, path);
    return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
};

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A step's outcome: what it read (to watch), and its failure message or its success line. */
interface StepResult {
    inputs: WatchInputs;
    error?: string;
    line?: string;
}

interface Logger {
    info(line: string): void;
    warn(line: string): void;
    error(line: string): void;
}

/** A failure of a file Pen Icons emits into an output directory. */
const collision = (path: string, why: string): string =>
    `Pen Icons: ${path} ${why}; Pen Icons never replaces a file it did not write. Move it away and build again.`;

/** The Vite hooks also serve Rollup, whose plugin context they share. */
type RollupLikeHooks = Pick<
    VitePlugin,
    "resolveId" | "load" | "buildStart" | "generateBundle" | "writeBundle"
>;

function penIconsPlugin(options: InternalOptions): UnpluginOptions {
    let root = options.root === undefined ? undefined : resolve(options.root);
    const rootOf = (): string => root ?? process.cwd();
    /** The bundler's root, unless `options.root` overrides it; a new root gets a new icon server. */
    const bundlerRoot = (r: string): void => {
        if (options.root !== undefined || resolve(r) === root) return;
        root = resolve(r);
        server = undefined;
    };
    let logger: Logger = {
        info: (line) => console.log(line),
        warn: (line) => console.warn(line),
        error: (line) => console.error(line),
    };
    let server: IconServer | undefined;
    const iconServer = (): IconServer => {
        if (server === undefined)
            server = createIconServer({
                root: rootOf(),
                ...(options.config === undefined ? {} : { config: options.config }),
                log: (line) => logger.warn(line),
            });
        return server;
    };
    const generateMode = options.generate === true || options.generate === "check";
    const checkOnly = options.generate === "check";
    const declarationOn = options.declaration !== false;

    const printed = new Set<string>();
    const note = (line: string): void => {
        if (printed.has(line)) return;
        printed.add(line);
        logger.warn(`Pen Icons: ${line}`);
    };

    /** Prints the config's notes once each (a failing config prints nothing here). */
    async function printNotes(): Promise<void> {
        try {
            for (const line of (await iconServer().config()).notes) note(line);
        } catch {
            // reported where the config is used
        }
    }

    /** What the config file selection depends on, before anything is evaluated. */
    const discoveryInputs = (): Promise<WatchInputs> => configInputs(rootOf(), options.config, []);

    /** Mode B: `generate` (or `generate --check`); `watching` writes the declaration file too. */
    async function runGenerate(watching: boolean): Promise<StepResult> {
        try {
            const report = await generate({
                cwd: rootOf(),
                ...(options.config === undefined ? {} : { configPath: options.config }),
                check: checkOnly,
                declaration: checkOnly ? "check" : watching ? "write" : "skip",
            });
            for (const line of report.notes) note(line);
            const outDir = relative(rootOf(), report.outDir) || ".";
            if (report.failures.length > 0)
                return {
                    inputs: report.inputs,
                    error: `Pen Icons: generate failed; nothing was written.\n${report.failures.map(failureLine).join("\n")}`,
                };
            if (checkOnly) {
                const differ = [
                    ...report.changed.map((p) => join(outDir, p)),
                    ...report.removed.map((p) => join(outDir, p)),
                    ...(report.declaration?.changed === true
                        ? [relative(rootOf(), report.declaration.path)]
                        : []),
                ];
                if (differ.length > 0)
                    return {
                        inputs: report.inputs,
                        error: `Pen Icons: generated files are out of date (run pen-icons generate):\n${differ.map((p) => `  differs: ${p}`).join("\n")}`,
                    };
                return {
                    inputs: report.inputs,
                    line: `Pen Icons: checked ${report.total} files in ${outDir}`,
                };
            }
            return {
                inputs: report.inputs,
                line: `Pen Icons: generated ${report.changed.length} of ${report.total} files in ${outDir}`,
            };
        } catch (e) {
            const inputs = mergeWatch(await discoveryInputs(), {
                files: e instanceof ConfigError ? [...e.dependencies] : [],
            });
            return { inputs, error: `Pen Icons: ${describe(e)}` };
        }
    }

    /**
     * The declaration file without mode B: written (or checked). Skipped without a config file, without `icons`, or
     * with `types: false`.
     */
    async function runDeclaration(check: boolean): Promise<StepResult> {
        let inputs = await discoveryInputs();
        try {
            const c = await iconServer().config();
            inputs = mergeWatch(inputs, { files: c.dependencies });
            if (
                c.path === undefined ||
                c.config.icons === undefined ||
                declarationPath(c) === undefined
            )
                return { inputs };
            const report = await writeTypes({
                cwd: rootOf(),
                ...(options.config === undefined ? {} : { configPath: options.config }),
                check,
                log: note,
            });
            if (report === undefined) return { inputs };
            inputs = mergeWatch(inputs, report.inputs);
            const path = relative(rootOf(), report.path);
            if (report.failures.length > 0)
                return {
                    inputs,
                    error: `Pen Icons: ${path} was not written:\n${report.failures.map(failureLine).join("\n")}`,
                };
            if (check && report.changed)
                return {
                    inputs,
                    error: `Pen Icons: ${path} is out of date (run pen-icons types).`,
                };
            return { inputs };
        } catch (e) {
            // a config that fails to load is watched through every file it reached
            if (e instanceof ConfigError)
                inputs = mergeWatch(inputs, { files: [...e.dependencies] });
            return { inputs, error: `Pen Icons: ${describe(e)}` };
        }
    }

    // ---- Rollup and Vite ----

    let serving = false;
    let viteWatch = false;
    let publicDir: string | undefined;
    let vite: ViteDevServer | undefined;
    // the `?url` assets emitted in the current build: reference → pack and bytes
    const emitted = new Map<string, { pack: PackId; source: string }>();
    // each virtual id's specifier as an import first wrote it, so a failure names what the user wrote
    const written = new Map<string, string>();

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
        const of = parsedOf(id);
        if (of === undefined) return undefined;
        let served: Served;
        try {
            served = await iconServer().load(written.get(id) ?? of.specifier, of.parsed, "esm");
        } catch (e) {
            if (e instanceof IconLoadError) watchAll(ctx, e.watch);
            throw e;
        }
        watchAll(ctx, served.watch);
        if ("code" in served) return served.code;
        const { asset } = served;
        if (serving) {
            // the dev server emits no assets: the same bytes as a data URL
            const url = `data:image/svg+xml,${encodeURIComponent(asset.source)}`;
            return urlModule(JSON.stringify(url), asset.licence, "esm");
        }
        const ref = ctx.emitFile({ type: "asset", name: asset.name, source: asset.source });
        if (of.parsed.kind !== "barrel")
            emitted.set(ref, { pack: of.parsed.pack, source: asset.source });
        return urlModule(`import.meta.ROLLUP_FILE_URL_${ref}`, asset.licence, "esm");
    }

    /**
     * The output directory of a Rollup output: a relative `dir` or `file` is relative to the working directory, as the
     * bundler writes it (Vite's own `build.outDir` reaches the output options absolute).
     */
    const outputDir = (o: {
        dir?: string | undefined;
        file?: string | undefined;
    }): string | undefined =>
        o.dir !== undefined
            ? resolve(o.dir)
            : o.file !== undefined
              ? dirname(resolve(o.file))
              : undefined;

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
            let parsed: ParsedImport | undefined;
            try {
                parsed = parseSpecifier(source);
            } catch (e) {
                if (e instanceof SpecifierError) this.error(e.message);
                throw e;
            }
            if (parsed === undefined) return null;
            const id = VIRTUAL_PREFIX + moduleKey(parsed);
            if (!written.has(id)) written.set(id, source);
            return id;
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
     * The last dev-time run's failure: its message, and `out.dir` when the config loaded (undefined when the config
     * itself failed).
     */
    let devFailure: { message: string; outDir: string | undefined } | undefined;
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
                let outDir: string | undefined;
                try {
                    const c = await iconServer().config();
                    if (c.config.out.dir !== undefined)
                        outDir = resolve(c.baseDir, c.config.out.dir);
                } catch {
                    // the config itself failed
                }
                failure = { message: r.error, outDir };
                errors.push(r.error);
            } else if (r.line !== undefined) logger.info(r.line);
        } else if (declarationOn) {
            const r = await runDeclaration(checkOnly);
            if (r.error !== undefined) errors.push(r.error);
        }
        devFailure = failure;
        devErrors = errors;
        // generated modules Vite already transformed must fail too, not be served from its cache
        if (failure?.outDir !== undefined && vite !== undefined)
            invalidateUnder(vite, failure.outDir);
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

    /** Drops every module of a file under `dir` from Vite's module graphs. */
    function invalidateUnder(server: ViteDevServer, dir: string): void {
        for (const env of Object.values(server.environments))
            for (const mod of env.moduleGraph.idToModuleMap.values())
                if (mod.file !== null && within(mod.file, dir))
                    env.moduleGraph.invalidateModule(mod);
    }

    /** While the last run failed, a module under `out.dir` fails with that run's message (not a missing file). */
    function failedOutput(path: string): string | undefined {
        const f = devFailure;
        if (f === undefined || f.outDir === undefined) return undefined;
        return within(path, f.outDir) ? f.message : undefined;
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
            devFailure !== undefined && devFailure.outDir === undefined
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
                for (const o of outputs.flatMap((x) =>
                    x === undefined ? [] : Array.isArray(x) ? x : [x],
                )) {
                    if (typeof o !== "object" || o === null) continue;
                    const dir = outputDir(o as { dir?: string; file?: string });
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
            logger = {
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

    return {
        name: "pen-icons",
        enforce: "pre",
        vite: vitePlugin,
        rollup: rollupLike,
    };
}

/**
 * The plugin with `base` options under the user's: what `penIcons` is with the defaults, and what `pen-icons/next`
 * builds with its own.
 */
export function createPenIcons(
    base: InternalOptions,
): UnpluginInstance<PenIconsOptions | undefined, false> {
    return createUnplugin<PenIconsOptions | undefined, false>((user) =>
        penIconsPlugin({ ...base, ...user }),
    );
}
