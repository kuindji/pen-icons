import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { defaultCacheDir } from "../../src/plugin/cache.js";
import { createResolver, type JestResolverOptions } from "../../src/plugin/jest-resolver.js";
import { createIconServer } from "../../src/plugin/server.js";
import { parseSpecifier } from "../../src/plugin/specifier.js";
import { workspace as linked } from "./workspace.js";

const CONFIG = { seed: "jest", custom: { dir: "icons-src" } };

/** A workspace by its real path, as process.cwd() names it after chdir. */
const workspace = (config: Record<string, unknown>): string => realpathSync(linked(config));

const cwd = process.cwd();
afterEach(() => process.chdir(cwd));

/** jest-resolve 30's ResolverOptions and SyncResolver, as a project typing its own resolver sees them. */
interface JestResolveOptions {
    basedir: string;
    conditions?: ReadonlyArray<string>;
    defaultResolver: JestSyncResolver;
    defaultAsyncResolver: (path: string, options: JestResolveOptions) => Promise<string>;
    extensions?: ReadonlyArray<string>;
    moduleDirectory?: ReadonlyArray<string>;
    paths?: ReadonlyArray<string>;
    rootDir?: string;
}
type JestSyncResolver = (path: string, options: JestResolveOptions) => string;

/** Jest's options for a resolver call; its default resolver records what it was asked. */
function options(asked: string[] = []): JestResolverOptions {
    return {
        basedir: "/nowhere",
        defaultResolver: (path) => {
            asked.push(path);
            return `/default/${path}`;
        },
    };
}

async function servedCode(root: string, spec: string): Promise<string> {
    const p = parseSpecifier(spec);
    if (p === undefined) throw new Error("not ours");
    const served = await createIconServer({ root, log: () => undefined }).load(spec, p, "cjs");
    if (!("code" in served)) throw new Error("an asset");
    return served.code;
}

/** Requires a cache file as Node would (it is CommonJS). */
const load = (path: string): Record<string, unknown> =>
    createRequire(import.meta.url)(path) as Record<string, unknown>;

describe("the Jest resolver", () => {
    test("an icon resolves to a CommonJS cache file, named by content, under the working directory", async () => {
        const app = workspace(CONFIG);
        process.chdir(app);
        const resolver = createResolver();
        expect(resolver.sync).toBe(resolver);
        for (const spec of ["pen-icons/react/lucide/calendar", "~pen-icons/react/custom/ring"]) {
            const path = resolver(spec, options());
            expect(dirname(path)).toBe(defaultCacheDir(app));
            expect(path).toEndWith(".cjs");
            expect(readFileSync(path, "utf8")).toBe(await servedCode(app, spec));
        }
        expect(resolver("~pen-icons/react/lucide/calendar", options())).toBe(
            resolver("pen-icons/react/lucide/calendar", options()),
        );
    });

    test("a failing icon or a malformed specifier resolves to a module that throws its message", () => {
        const app = workspace(CONFIG);
        process.chdir(app);
        const resolver = createResolver();
        for (const [spec, message] of [
            ["pen-icons/react/lucide/calender", 'the lucide pack has no icon "calender"'],
            ["pen-icons/react/LUCIDE/calendar", "unknown pack"],
        ] as const) {
            const path = resolver(spec, options());
            expect(() => load(path)).toThrow(`${spec}: `);
            expect(() => load(path)).toThrow(message);
        }
    });

    test("other requests go to Jest's default resolver, or to `next`", () => {
        const app = workspace(CONFIG);
        process.chdir(app);
        const asked: string[] = [];
        expect(createResolver()("react", options(asked))).toBe("/default/react");
        expect(createResolver()("pen-icons/node", options(asked))).toBe("/default/pen-icons/node");
        expect(asked).toEqual(["react", "pen-icons/node"]);
        const fn = createResolver({ next: (path) => `/fn/${path}` });
        expect(fn("@app/x", options())).toBe("/fn/@app/x");
        const file = join(app, "my-resolver.cjs");
        writeFileSync(
            file,
            "module.exports = { sync: (path, options) => path === '@app/x' ? '/mine/x' : options.defaultResolver(path, options) };\n",
        );
        const fromFile = createResolver({ next: file });
        expect(fromFile("@app/x", options())).toBe("/mine/x");
        expect(fromFile("react", options())).toBe("/default/react");
        expect(dirname(fromFile("pen-icons/svg/lucide/calendar", options()))).toBe(
            defaultCacheDir(app),
        );
    });

    test("Jest's own resolver types: a typed resolver is a valid `next`, and the result is a SyncResolver", () => {
        const app = workspace(CONFIG);
        process.chdir(app);
        const mine: JestSyncResolver = (path, o) =>
            path === "@app/x" ? "/x" : o.defaultResolver(path, o);
        const wrapped: JestSyncResolver = createResolver({ next: mine });
        const plain: JestSyncResolver = createResolver();
        const jestOptions: JestResolveOptions = {
            basedir: app,
            defaultResolver: (path) => `/default/${path}`,
            defaultAsyncResolver: async (path) => `/default/${path}`,
        };
        expect(wrapped("@app/x", jestOptions)).toBe("/x");
        expect(wrapped("react", jestOptions)).toBe("/default/react");
        expect(plain("react", jestOptions)).toBe("/default/react");
    });

    test("cacheDir, relative to the working directory, replaces the default folder", () => {
        const app = workspace(CONFIG);
        process.chdir(app);
        const path = createResolver({ cacheDir: "tmp/icons" })(
            "pen-icons/react/lucide/calendar",
            options(),
        );
        expect(dirname(path)).toBe(join(app, "tmp/icons"));
        expect(existsSync(defaultCacheDir(app))).toBe(false);
    });

    test("?url: an SVG file and a module exporting its path, the same bytes in any project root", () => {
        const roots = [workspace(CONFIG), workspace(CONFIG)];
        const modules: string[] = [];
        for (const root of roots) {
            process.chdir(root);
            const path = createResolver()("pen-icons/svg/lucide/calendar?url&size=16", options());
            modules.push(readFileSync(path, "utf8"));
            const url = load(path).default;
            expect(typeof url).toBe("string");
            expect(dirname(String(url))).toBe(defaultCacheDir(root));
            expect(String(url)).toEndWith(".svg");
            expect(readFileSync(String(url), "utf8")).toContain("<svg");
            expect(readdirSync(defaultCacheDir(root)).sort()).toHaveLength(2);
        }
        expect(modules[0]).toBe(modules[1] ?? "");
        expect(modules[0]).toStartWith("/*! lucide icon via lucide-static@");
        expect(modules[0]).not.toContain(roots[0] ?? "");
    });
});
