// The Jest resolver (Node): each Pen Icons import becomes a CommonJS file in the cache folder, named by its content
// and drawn synchronously by a worker thread; every other request goes to the next resolver.

import { createRequire } from "node:module";
import { basename, resolve } from "node:path";
import { defaultCacheDir, writeCacheFileSync } from "./cache.js";
import { urlModule } from "./modules.js";
import { parseSpecifier } from "./specifier.js";
import { loadSync, type SyncOptions } from "./sync.js";

/**
 * What Jest passes a resolver (jest-resolve's ResolverOptions), as far as Pen Icons reads it. Jest's own type, with
 * its further fields, satisfies it, so a resolver typed with Jest's types can be passed as `next`.
 */
export interface JestResolverOptions {
    basedir: string;
    rootDir?: string;
    defaultResolver: (path: string, options: this) => string;
}

/** A resolver function: Jest's `SyncResolver` when `O` is Jest's ResolverOptions. */
export type Resolve<O extends JestResolverOptions = JestResolverOptions> = (
    path: string,
    options: O,
) => string;

/** A Jest `resolver` module's export: callable, and the same function as `sync`. */
export interface JestResolver<O extends JestResolverOptions = JestResolverOptions> {
    (path: string, options: O): string;
    sync: JestResolver<O>;
}

export interface JestResolverConfig<O extends JestResolverOptions = JestResolverOptions> {
    /** A config file, relative to the working directory. */
    config?: string;
    /** The cache folder, relative to the working directory; default `node_modules/.cache/pen-icons`. */
    cacheDir?: string;
    /** The resolver for every other request: an absolute path to a resolver module, or the function. */
    next?: string | Resolve<O>;
}

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** A resolver module's function, as Jest reads one: the export itself, its `sync`, or its `default`'s. */
function resolverOf<O extends JestResolverOptions>(value: unknown, from: string): Resolve<O> {
    if (typeof value === "function") return value as Resolve<O>;
    if (typeof value === "object" && value !== null) {
        if ("sync" in value && typeof value.sync === "function") return value.sync as Resolve<O>;
        if ("default" in value) return resolverOf(value.default, from);
    }
    throw new Error(`Pen Icons: ${from} exports no resolver function`);
}

/**
 * A Jest resolver: Pen Icons imports resolve to files in the cache folder (a failing one to a file that throws its
 * message, since Jest reports resolver errors as "Cannot find module"); every other request goes to `next`, else to
 * Jest's default resolver. The config is looked up from the working directory (Jest's `rootDir` may be `src`).
 */
export function createResolver<O extends JestResolverOptions = JestResolverOptions>(
    opts: JestResolverConfig<O> = {},
): JestResolver<O> {
    let next: Resolve<O> | undefined;
    const nextResolver = (): Resolve<O> | undefined => {
        if (next === undefined && opts.next !== undefined)
            next =
                typeof opts.next === "string"
                    ? resolverOf<O>(createRequire(import.meta.url)(opts.next), opts.next)
                    : opts.next;
        return next;
    };

    const resolver = ((path, options) => {
        let parsed: ReturnType<typeof parseSpecifier>;
        let failure: string | undefined;
        try {
            parsed = parseSpecifier(path);
        } catch (e) {
            failure = describe(e);
        }
        if (failure === undefined && parsed === undefined)
            return (nextResolver() ?? options.defaultResolver)(path, options);
        const root = process.cwd();
        const cacheDir =
            opts.cacheDir === undefined ? defaultCacheDir(root) : resolve(root, opts.cacheDir);
        const write = (content: string, ext: "cjs" | "svg"): string =>
            writeCacheFileSync(root, cacheDir, content, ext);
        if (parsed !== undefined) {
            const sync: SyncOptions = {
                root,
                ...(opts.config === undefined ? {} : { config: opts.config }),
                cacheDir,
            };
            const result = loadSync(sync, path, parsed, "cjs");
            if (result.ok && "code" in result) return write(result.code, "cjs");
            if (result.ok) {
                // the module and its SVG share the folder: the path is computed where the module runs, so the
                // module's bytes hold no checkout path
                const name = JSON.stringify(basename(write(result.asset.source, "svg")));
                return write(
                    urlModule(
                        `require("path").join(__dirname, ${name})`,
                        result.asset.licence,
                        "cjs",
                    ),
                    "cjs",
                );
            }
            failure = result.error;
        }
        return write(`"use strict";\nthrow new Error(${JSON.stringify(failure)});\n`, "cjs");
    }) as JestResolver<O>;
    resolver.sync = resolver;
    return resolver;
}
