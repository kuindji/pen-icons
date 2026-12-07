// What every bundler adapter of the Pen Icons plugin shares (Node): the options, the icon server, the virtual ids,
// mode B and the declaration file. The adapters (Rollup/Vite in internal.ts, webpack/Rspack, esbuild/Bun) build their
// hooks on one `PluginCore` per plugin instance.

import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { ConfigError } from "../config/errors.js";
import { declarationPath } from "../config/load.js";
import { configInputs } from "../generate/project.js";
import { failureLine, generate } from "../generate/run.js";
import { writeTypes } from "../generate/types-file.js";
import type { PackId } from "../packs/ids.js";
import type { PenIconsOptions } from "./options.js";
import { createIconServer, type IconServer, type Served } from "./server.js";
import { moduleKey, type ParsedImport, parseSpecifier } from "./specifier.js";
import { mergeWatch, type WatchInputs } from "./watch.js";

export interface InternalOptions extends PenIconsOptions {
    /** Write (or, with `generate: "check"`, check) the declaration file in dev and watch mode; default true. */
    declaration?: boolean;
    /**
     * Where a webpack or Rspack `?url` asset goes and how its module names it. `fileName` is the name the
     * compilation's `output.assetModuleFilename` gives the asset; default: emitted under that name and named
     * `__webpack_public_path__ + fileName`.
     */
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

export const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The import a virtual id stands for. */
export function parsedOf(id: string): { specifier: string; parsed: ParsedImport } | undefined {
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
export const within = (path: string, dir: string): boolean => {
    const rel = relative(dir, path);
    return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
};

export const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A step's outcome: what it read (to watch), and its failure message or its success line. */
export interface StepResult {
    inputs: WatchInputs;
    error?: string;
    line?: string;
}

export interface Logger {
    info(line: string): void;
    warn(line: string): void;
    error(line: string): void;
}

/** A failure of a file Pen Icons emits into an output directory. */
export const collision = (path: string, why: string): string =>
    `Pen Icons: ${path} ${why}; Pen Icons never replaces a file it did not write. Move it away and build again.`;

export interface PluginCore {
    readonly options: InternalOptions;
    /** `generate` is `true` or `"check"`. */
    readonly generateMode: boolean;
    readonly checkOnly: boolean;
    readonly declarationOn: boolean;
    /** The config lookup root. */
    rootOf(): string;
    /** The bundler's root, unless `options.root` overrides it; a new root gets a new icon server. */
    bundlerRoot(root: string): void;
    logger: Logger;
    iconServer(): IconServer;
    /** Prints a config note once per plugin instance. */
    note(line: string): void;
    /** Prints the config's notes once each (a failing config prints nothing here). */
    printNotes(): Promise<void>;
    /** What the config file selection depends on, before anything is evaluated. */
    discoveryInputs(): Promise<WatchInputs>;
    /** Mode B: `generate` (or `generate --check`); `watching` writes the declaration file too. */
    runGenerate(watching: boolean): Promise<StepResult>;
    /**
     * The declaration file without mode B: written (or checked). Skipped without a config file, without `icons`, or
     * with `types: false`.
     */
    runDeclaration(check: boolean): Promise<StepResult>;
    /** The virtual id of a Pen Icons import (undefined for any other); throws a SpecifierError. */
    resolveImport(source: string): string | undefined;
    /** The served module of a virtual id (undefined for any other id); rejects with an IconLoadError. */
    serve(id: string): Promise<Served | undefined>;
}

export function createPluginCore(options: InternalOptions): PluginCore {
    let root = options.root === undefined ? undefined : resolve(options.root);
    const rootOf = (): string => root ?? process.cwd();
    let server: IconServer | undefined;
    const generateMode = options.generate === true || options.generate === "check";
    const checkOnly = options.generate === "check";
    const printed = new Set<string>();
    // each virtual id's specifier as an import first wrote it, so a failure names what the user wrote
    const written = new Map<string, string>();

    const core: PluginCore = {
        options,
        generateMode,
        checkOnly,
        declarationOn: options.declaration !== false,
        rootOf,
        bundlerRoot(r) {
            if (options.root !== undefined || resolve(r) === root) return;
            root = resolve(r);
            server = undefined;
        },
        logger: {
            info: (line) => console.log(line),
            warn: (line) => console.warn(line),
            error: (line) => console.error(line),
        },
        iconServer() {
            if (server === undefined)
                server = createIconServer({
                    root: rootOf(),
                    ...(options.config === undefined ? {} : { config: options.config }),
                    log: (line) => core.logger.warn(line),
                });
            return server;
        },
        note(line) {
            if (printed.has(line)) return;
            printed.add(line);
            core.logger.warn(`Pen Icons: ${line}`);
        },
        async printNotes() {
            try {
                for (const line of (await core.iconServer().config()).notes) core.note(line);
            } catch {
                // reported where the config is used
            }
        },
        discoveryInputs: () => configInputs(rootOf(), options.config, []),

        async runGenerate(watching) {
            try {
                const report = await generate({
                    cwd: rootOf(),
                    ...(options.config === undefined ? {} : { configPath: options.config }),
                    check: checkOnly,
                    declaration: checkOnly ? "check" : watching ? "write" : "skip",
                });
                for (const line of report.notes) core.note(line);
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
                const inputs = mergeWatch(await core.discoveryInputs(), {
                    files: e instanceof ConfigError ? [...e.dependencies] : [],
                });
                return { inputs, error: `Pen Icons: ${describe(e)}` };
            }
        },

        async runDeclaration(check) {
            let inputs = await core.discoveryInputs();
            try {
                const c = await core.iconServer().config();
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
                    log: core.note,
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
        },

        resolveImport(source) {
            const parsed = parseSpecifier(source);
            if (parsed === undefined) return undefined;
            const id = VIRTUAL_PREFIX + moduleKey(parsed);
            if (!written.has(id)) written.set(id, source);
            return id;
        },

        async serve(id) {
            const of = parsedOf(id);
            if (of === undefined) return undefined;
            return core.iconServer().load(written.get(id) ?? of.specifier, of.parsed, "esm");
        },
    };
    return core;
}
