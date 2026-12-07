// `pen-icons/next`: `withPenIcons(nextConfig, options)`, the Next.js config wrapper (Node). Under webpack it adds the
// Pen Icons webpack plugin to each compiler and publishes one licence notice per build; under Turbopack, which has no
// resolve hook, it draws the icons the config lists ahead of time into the cache folder and aliases their specifiers
// there. Mode B, the declaration file and the dev-time watcher run once per build or dev server, in the first config
// run of its process tree. Typed with Next's types only (`import type`: nothing of `next` loads at runtime).

import { lstat, readdir, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { basename, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";
import type { PluginConfig } from "./config/load.js";
import { componentName } from "./generate/names.js";
import { NOTICE_ASSET, NOTICE_HEADER } from "./generate/outputs.js";
import { checkConfiguredIcons, failureLine, openConfiguredPacks } from "./generate/run.js";
import { applyOwnedFile, OutputError, removeOwnedFile } from "./generate/write.js";
import { packageLookup } from "./packs/index.js";
import { PACK_IDS, type PackId } from "./packs/ids.js";
import { defaultCacheDir, makeCacheFolder, writeCacheFile } from "./plugin/cache.js";
import { collision, createPluginCore, describe, escapeRegExp } from "./plugin/core.js";
import { createPenIcons } from "./plugin/internal.js";
import { barrelModule } from "./plugin/modules.js";
import type { PenIconsOptions } from "./plugin/options.js";
import { serialRunner } from "./plugin/serial.js";
import { createIconServer, IconLoadError, type IconServer } from "./plugin/server.js";
import {
    type ComponentTarget,
    moduleKey,
    parseSpecifier,
    SPECIFIER_PREFIXES,
} from "./plugin/specifier.js";
import { watchConfigInputs } from "./plugin/watch-config.js";

export type { PenIconsOptions } from "./plugin/options.js";

/** `withPenIcons`'s options: the plugin's, and the cache folder Turbopack's modules and the notice records go in. */
export type PenIconsNextOptions = PenIconsOptions & {
    /** Relative to the Next project's directory; default `node_modules/.cache/pen-icons`. */
    cacheDir?: string;
};

/** What Next passes a function-form config. */
export interface NextConfigContext {
    defaultConfig: NextConfig;
}

export type NextConfigFunction = (
    phase: string,
    ctx: NextConfigContext,
) => NextConfig | Promise<NextConfig>;

const BUILD_PHASE = "phase-production-build";
const DEV_PHASE = "phase-development-server";
/** The pid of the first config run of a build or dev process tree (inherited by Next's workers). */
const OWNER_ENV = "PEN_ICONS_NEXT_OWNER";
/** The build's token, `<pid>-<start ms>`, naming its notice record folder. */
const BUILD_ENV = "PEN_ICONS_NEXT_BUILD";
/** Leave the notice record folder in place (the test project reads it). */
const KEEP_ENV = "PEN_ICONS_KEEP_RECORDS";

const QUERY_LOADER = fileURLToPath(new URL("./plugin/next-query-loader.cjs", import.meta.url));

// ---- per process ----

const printed = new Set<string>();
/** Prints a config-time problem once per process (Next runs the config function more than once). */
function print(line: string): void {
    if (printed.has(line)) return;
    printed.add(line);
    console.error(line);
}

const servers = new Map<string, IconServer>();
function serverFor(root: string, config: string | undefined): IconServer {
    const key = `${root}\0${config ?? ""}`;
    let server = servers.get(key);
    if (server === undefined) {
        server = createIconServer({
            root,
            ...(config === undefined ? {} : { config }),
            log: (line) => print(line),
        });
        servers.set(key, server);
    }
    return server;
}

let watcherStarted = false;

/** True for the first config run of the process tree, which takes ownership of mode B and the dev-time work. */
function claimOwnership(): boolean {
    if (process.env[OWNER_ENV] !== undefined) return false;
    process.env[OWNER_ENV] = String(process.pid);
    process.env[BUILD_ENV] = `${process.pid}-${Date.now()}`;
    return true;
}

/**
 * The directory of the `next.config.*` file evaluating this call (Next's `next.config.compiled.js` when it compiles
 * a TypeScript config itself): Next's project directory, which Turbopack resolves alias targets from and the config
 * function is not told. Undefined when no such file is on the stack.
 */
function nextConfigDirOnStack(): string | undefined {
    const prepare = Error.prepareStackTrace;
    const limit = Error.stackTraceLimit;
    let sites: unknown;
    try {
        Error.prepareStackTrace = (_e, callSites) => callSites;
        Error.stackTraceLimit = 50;
        const holder: { stack?: unknown } = {};
        Error.captureStackTrace(holder, nextConfigDirOnStack);
        sites = holder.stack;
    } finally {
        Error.prepareStackTrace = prepare;
        Error.stackTraceLimit = limit;
    }
    if (!Array.isArray(sites)) return undefined;
    for (const site of sites as unknown[]) {
        if (
            typeof site !== "object" ||
            site === null ||
            !("getFileName" in site) ||
            typeof site.getFileName !== "function"
        )
            continue;
        const name: unknown = site.getFileName();
        if (typeof name !== "string") continue;
        let file = name;
        if (file.startsWith("file:")) {
            try {
                file = fileURLToPath(file);
            } catch {
                continue;
            }
        }
        if (/^next\.config(?:\.compiled)?\.[cm]?[jt]s$/.test(basename(file)))
            return resolve(file, "..");
    }
    return undefined;
}

// ---- mode B, the declaration file, the dev-time watcher (the owner only) ----

async function ownerWork(root: string, options: PenIconsNextOptions, dev: boolean): Promise<void> {
    const core = createPluginCore({
        root,
        ...(options.config === undefined ? {} : { config: options.config }),
        ...(options.generate === undefined ? {} : { generate: options.generate }),
    });
    await core.printNotes();
    if (!dev) {
        // a production build: mode B once, failing the build; never the declaration file
        if (!core.generateMode) return;
        const r = await core.runGenerate(false);
        if (r.error !== undefined) throw new Error(r.error);
        if (r.line !== undefined) console.log(r.line);
        return;
    }
    // Next has no overlay for config-time work: failures go to its terminal and never stop the dev server
    const runner = serialRunner(async () => {
        const r = core.generateMode
            ? await core.runGenerate(true)
            : await core.runDeclaration(false);
        if (r.error !== undefined) console.error(r.error);
        else if (r.line !== undefined) console.log(r.line);
    });
    await runner.run().catch((e: unknown) => console.error(`Pen Icons: ${describe(e)}`));
    if (watcherStarted) return;
    watcherStarted = true;
    watchConfigInputs(root, options.config, (_kind, path) => {
        core.iconServer().fileChanged(path);
        runner.run().catch((e: unknown) => console.error(`Pen Icons: ${describe(e)}`));
    });
}

// ---- webpack ----

/** The part of a webpack config the wrapper reads and changes. */
interface WebpackConfigLike {
    plugins?: unknown[];
    output?: { publicPath?: unknown };
}

/** Next's `webpack(config, ctx)` context (`dir`, `dev`, `isServer`, `nextRuntime` are read). */
type WebpackContext = Parameters<NonNullable<NextConfig["webpack"]>>[1];

/** The cache folder: `options.cacheDir` against the project directory, else `defaultCacheDir(fallback)`. */
function cacheDirOf(
    options: PenIconsNextOptions,
    projectDir: string,
    fallback: string,
): { dir: string; base: string } {
    return options.cacheDir === undefined
        ? { dir: defaultCacheDir(fallback), base: fallback }
        : { dir: resolve(projectDir, options.cacheDir), base: projectDir };
}

const recordFolder = (options: PenIconsNextOptions, projectDir: string, token: string) => {
    const { dir, base } = cacheDirOf(options, projectDir, projectDir);
    return { folder: join(dir, `next-notice-${token}`), base };
};

/** Writes one compiler's packs into the build's record folder, as `<compiler name>.json`. */
async function writeRecord(
    options: PenIconsNextOptions,
    projectDir: string,
    token: string,
    compiler: string | undefined,
    packs: readonly PackId[],
): Promise<void> {
    const { folder, base } = recordFolder(options, projectDir, token);
    await makeCacheFolder(base, folder);
    const target = join(folder, `${compiler ?? "compiler"}.json`);
    const s = await lstat(target).catch(() => undefined);
    if (s !== undefined && !s.isFile())
        throw new Error(`Pen Icons: ${target} exists and is not a file`);
    await writeFile(target, JSON.stringify(packs));
}

const isPackId = (v: unknown): v is PackId => PACK_IDS.some((p) => p === v);

/**
 * After every compiler succeeded: the union of the build's records rendered into `<distDir>/static/` (an empty union
 * removes an owned notice there); then the record folder is removed (its record files only).
 */
async function publishNotice(
    root: string,
    options: PenIconsNextOptions,
    token: string,
    meta: { projectDir: string; distDir: string },
): Promise<void> {
    const { folder } = recordFolder(options, meta.projectDir, token);
    let names: string[] = [];
    try {
        names = (await readdir(folder)).filter((n) => n.endsWith(".json"));
    } catch (e) {
        if (!(e instanceof Error && "code" in e && e.code === "ENOENT")) throw e;
    }
    try {
        const packs = new Set<PackId>();
        for (const name of names) {
            const list: unknown = JSON.parse(await readFile(join(folder, name), "utf8"));
            if (Array.isArray(list)) for (const p of list) if (isPackId(p)) packs.add(p);
        }
        const target = join(meta.distDir, "static", NOTICE_ASSET);
        const text =
            packs.size === 0
                ? undefined
                : await serverFor(root, options.config).noticeFor([...packs]);
        try {
            if (text === undefined) await removeOwnedFile(meta.distDir, target, NOTICE_HEADER);
            else
                await applyOwnedFile(meta.distDir, target, text, {
                    check: false,
                    header: NOTICE_HEADER,
                });
        } catch (e) {
            if (e instanceof OutputError)
                throw new Error(collision(target, "exists and was not written by Pen Icons"));
            throw e;
        }
    } finally {
        if (process.env[KEEP_ENV] !== "1") {
            for (const name of names) await unlink(join(folder, name)).catch(() => undefined);
            await rmdir(folder).catch(() => undefined);
        }
    }
}

function withWebpack(
    user: NextConfig,
    root: string,
    options: PenIconsNextOptions,
    dev: boolean,
): NextConfig {
    const own = user.webpack;
    // the notice is published once per build, from every compiler's record; dev writes none
    const token = dev ? undefined : process.env[BUILD_ENV];
    const config: NextConfig = {
        ...user,
        webpack(webpackConfig: WebpackConfigLike, ctx: WebpackContext): WebpackConfigLike {
            const out: WebpackConfigLike =
                typeof own === "function" ? own(webpackConfig, ctx) : webpackConfig;
            const client = !ctx.isServer;
            // where Next's image loader puts its files: the client's static/media, reached from a server compiler's
            // output folder (`server/chunks` in a production build, `server` in dev and for edge)
            const up = client ? "" : ctx.dev || ctx.nextRuntime === "edge" ? "../" : "../../";
            const publicPath = out.output?.publicPath;
            const plugin = createPenIcons({
                root,
                ...(options.config === undefined ? {} : { config: options.config }),
                declaration: false,
                idSuffix: ".js",
                assetPlacement: ({ fileName }) => {
                    const media = `static/media/${fileName}`;
                    return {
                        emitName: up + media,
                        publicUrlExpression:
                            typeof publicPath === "string"
                                ? JSON.stringify(publicPath + media)
                                : `__webpack_public_path__ + ${JSON.stringify(media)}`,
                    };
                },
                onPacks:
                    token === undefined
                        ? () => undefined
                        : (compiler, packs) =>
                              writeRecord(options, ctx.dir, token, compiler, packs),
            }).webpack();
            out.plugins = [...(out.plugins ?? []), plugin];
            return out;
        },
    };
    if (token !== undefined && process.env[OWNER_ENV] === String(process.pid)) {
        const theirs = user.compiler?.runAfterProductionCompile;
        config.compiler = {
            ...user.compiler,
            async runAfterProductionCompile(meta) {
                if (theirs !== undefined) await theirs(meta);
                await publishNotice(root, options, token, meta);
            },
        };
    }
    return config;
}

// ---- Turbopack ----

type TurbopackOptions = NonNullable<NextConfig["turbopack"]>;
type TurbopackRules = NonNullable<TurbopackOptions["rules"]>;
type TurbopackRule = Extract<TurbopackRules[string], unknown[]>[number];

/** A module that throws `message` when evaluated (an icon Next's dev server cannot serve). */
const errorModule = (message: string): string =>
    `/*! Pen Icons https://pen-icons.bearingkind.com: this icon failed */\nthrow new Error(${JSON.stringify(message)});\n`;

/** An alias target: the file relative to Next's project directory, as Turbopack wants it. */
function aliasTarget(projectDir: string, file: string): string {
    const rel = relative(projectDir, file).split(sep).join("/");
    return rel.startsWith("../") ? rel : `./${rel}`;
}

/** The rule failing any request with a query that reaches a cache module (Turbopack keeps it on an alias target). */
function queryRule(
    projectDir: string,
    cacheDir: string,
    files: Record<string, string>,
): TurbopackRule {
    const parts = relative(projectDir, cacheDir)
        .split(sep)
        .filter((p) => p !== ".." && p !== "");
    const folder = parts.map(escapeRegExp).join("[\\\\/]");
    return {
        condition: {
            all: [
                { path: new RegExp(`(?:^|[\\\\/])${folder}[\\\\/][0-9a-f]{16}\\.mjs$`) },
                { query: /./ },
            ],
        },
        loaders: [{ loader: QUERY_LOADER, options: { files } }],
    };
}

/**
 * The listed icons drawn into the cache folder for Turbopack: each icon's `react`, `react-native` (when
 * `react-native-svg` resolves) and plain `svg` module, and the barrels, aliased under both prefixes. In the build
 * phase any problem rejects with every message; in dev each is printed, a failing icon's aliases point at a module
 * that throws its message, and the barrels export it (and colliding names) as components that throw when rendered.
 * Undefined without `icons` (or, in dev, when the config fails).
 */
async function drawListed(
    root: string,
    projectDir: string,
    options: PenIconsNextOptions,
    dev: boolean,
): Promise<{ aliases: Record<string, string>; rule: TurbopackRule } | undefined> {
    const server = serverFor(root, options.config);
    const problems: string[] = [];
    const report = (message: string): void => {
        if (dev) print(`Pen Icons: ${message}`);
        else problems.push(message);
    };
    let c: PluginConfig;
    try {
        c = await server.config();
    } catch (e) {
        if (!dev) throw new Error(`Pen Icons: ${describe(e)}`);
        print(`Pen Icons: ${describe(e)}`);
        return undefined;
    }
    const lists = c.config.icons;
    if (lists === undefined) return undefined;
    const configured = await openConfiguredPacks(c.config, lists, c.baseDir);
    for (const f of configured.failures) report(failureLine(f));
    const checks = checkConfiguredIcons(c.config, configured, {
        targets: undefined,
        components: true,
        strayOverrides: false,
    });
    const colliding = new Map<string, string>();
    for (const [icon, why] of checks.byIcon) {
        report(`${icon}: ${why}`);
        const slash = icon.indexOf("/");
        colliding.set(
            componentName(icon.slice(0, slash), icon.slice(slash + 1)),
            `${icon}: ${why}`,
        );
    }
    // in dev, an explicitly listed icon of a pack that failed to open still gets its (failing) modules
    const icons = [...configured.wanted];
    if (dev)
        for (const f of configured.failures) {
            const list = f.kind === "pack" ? lists[f.pack] : undefined;
            if (f.kind === "pack" && Array.isArray(list))
                for (const name of list) icons.push({ pack: f.pack, name });
        }
    const targets: ComponentTarget[] =
        packageLookup("react-native-svg", c.baseDir).found === undefined
            ? ["react"]
            : ["react", "react-native"];
    const { dir: cacheDir, base } = cacheDirOf(options, projectDir, root);
    const modules = new Map<string, string>();
    const files: Record<string, string> = {};
    const write = async (specifier: string, code: string): Promise<string> => {
        const file = await writeCacheFile(base, cacheDir, code, "mjs");
        files[basename(file)] = specifier;
        return file;
    };
    const broken = new Map<ComponentTarget, Map<string, string>>(
        targets.map((t) => [t, new Map(colliding)]),
    );
    for (const icon of icons) {
        let failed = false;
        for (const kind of [...targets, "svg"] as const) {
            const specifier = `pen-icons/${kind}/${icon.pack}/${icon.name}`;
            const parsed = parseSpecifier(specifier);
            if (parsed === undefined) continue;
            let code: string;
            try {
                const served = await server.load(specifier, parsed, "esm");
                if (!("code" in served)) throw new Error(`${specifier}: no module was served`);
                code = served.code;
            } catch (e) {
                if (!(e instanceof IconLoadError)) throw e;
                // one message per icon: its targets fail for the same reason
                if (!failed) report(e.message);
                failed = true;
                code = errorModule(e.message);
                if (kind !== "svg")
                    broken.get(kind)?.set(componentName(icon.pack, icon.name), e.message);
            }
            modules.set(moduleKey(parsed), await write(specifier, code));
        }
    }
    if (problems.length > 0) throw new Error(`Pen Icons:\n${problems.join("\n")}`);
    for (const target of targets)
        modules.set(
            target,
            await write(
                `pen-icons/${target}`,
                barrelModule(target, icons, "esm", broken.get(target)),
            ),
        );
    const aliases: Record<string, string> = {};
    for (const [key, file] of modules)
        for (const prefix of SPECIFIER_PREFIXES)
            aliases[prefix + key] = aliasTarget(projectDir, file);
    return { aliases, rule: queryRule(projectDir, cacheDir, files) };
}

async function withTurbopack(
    user: NextConfig,
    root: string,
    projectDir: string,
    options: PenIconsNextOptions,
    dev: boolean,
): Promise<NextConfig> {
    const drawn = await drawListed(root, projectDir, options, dev);
    if (drawn === undefined) return user;
    const theirs = user.turbopack ?? {};
    const rules: TurbopackRules = { ...theirs.rules };
    const existing = rules["*.mjs"];
    rules["*.mjs"] = [
        ...(existing === undefined ? [] : Array.isArray(existing) ? existing : [existing]),
        drawn.rule,
    ];
    return {
        ...user,
        turbopack: {
            ...theirs,
            // the user's own entries win on the same key
            resolveAlias: { ...drawn.aliases, ...theirs.resolveAlias },
            rules,
        },
    };
}

// ---- the wrapper ----

/**
 * The Next config with Pen Icons: under webpack (`--webpack`) its plugin in each compiler; under Turbopack the icons
 * the config lists, drawn ahead and aliased. Pen Icons works only in the production build and dev server phases;
 * any other phase (`next start`) gets the config unchanged.
 */
export function withPenIcons(
    nextConfig: NextConfig | NextConfigFunction,
    options: PenIconsNextOptions = {},
): (phase: string, ctx: NextConfigContext) => Promise<NextConfig> {
    const projectDir = nextConfigDirOnStack();
    return async (phase, ctx) => {
        const user = typeof nextConfig === "function" ? await nextConfig(phase, ctx) : nextConfig;
        if (phase !== BUILD_PHASE && phase !== DEV_PHASE) return user;
        const dev = phase === DEV_PHASE;
        // the spec's rule: Next gives the config function no root, so the config is the working directory's
        const root = resolve(process.cwd());
        if (claimOwnership()) await ownerWork(root, options, dev);
        return process.env.TURBOPACK
            ? withTurbopack(user, root, projectDir ?? root, options, dev)
            : withWebpack(user, root, options, dev);
    };
}

export default withPenIcons;
