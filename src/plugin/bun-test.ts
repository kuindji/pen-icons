/// <reference types="bun" />
// `registerForBunTest` (Node and Bun): `bun test` runs no bundler plugin and Bun's runtime plugins never see package
// imports, so a preload draws every icon the config's `icons` lists and registers each import with `mock.module`.

import { dirname, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { inConfigFile } from "../config/load.js";
import { requireIcons } from "../config/schema.js";
import { failureLine, openConfiguredPacks } from "../generate/run.js";
import { packageLookup } from "../packs/index.js";
import { defaultCacheDir, writeCacheFile } from "./cache.js";
import { createIconServer } from "./server.js";
import { parseSpecifier } from "./specifier.js";

/**
 * Registers, under both prefixes and as ES modules, every icon the config's `icons` lists: `react/…` (when react
 * resolves from the config's folder), `react-native/…` (when react-native-svg does), plain `svg/…`, and the barrels.
 * `config` is the config file (a preload's working directory is the test run's).
 */
export async function registerForBunTest(opts: { config: string }): Promise<void> {
    const { mock } = await import("bun:test");
    const file = resolve(opts.config);
    const root = dirname(file);
    const server = createIconServer({ root, config: relative(root, file), revalidate: false });
    const c = await server.config();
    const path = c.path ?? file;
    const lists = inConfigFile(path, () => requireIcons(c.config, "registerForBunTest"));
    const { wanted, failures } = await openConfiguredPacks(c.config, lists, c.baseDir);
    if (failures.length > 0) throw new Error(`Pen Icons: ${failures.map(failureLine).join("\n")}`);
    const cacheDir = defaultCacheDir(root);

    /** The served module of `spec`, written to the cache folder and imported. */
    async function imported(spec: string): Promise<Record<string, unknown>> {
        const parsed = parseSpecifier(spec);
        if (parsed === undefined) throw new Error(`${spec} is not a Pen Icons import`);
        const served = await server.load(spec, parsed, "esm");
        if (!("code" in served)) throw new Error(`${spec} is an asset`);
        const written = await writeCacheFile(root, cacheDir, served.code, "mjs");
        return (await import(pathToFileURL(written).href)) as Record<string, unknown>;
    }
    const register = (spec: string, ns: Record<string, unknown>): void => {
        mock.module(spec, () => ns);
        mock.module(`~${spec}`, () => ns);
    };

    // a component target only where its runtime resolves (an svg-only project has no React)
    const targets: string[] = [];
    if (packageLookup("react", root).found !== undefined) targets.push("react");
    if (packageLookup("react-native-svg", root).found !== undefined) targets.push("react-native");
    for (const target of targets) {
        for (const { pack, name } of wanted) {
            const spec = `pen-icons/${target}/${pack}/${name}`;
            register(spec, await imported(spec));
        }
        // the barrel imports the icons registered above
        register(`pen-icons/${target}`, await imported(`pen-icons/${target}`));
    }
    for (const { pack, name } of wanted) {
        const spec = `pen-icons/svg/${pack}/${name}`;
        register(spec, await imported(spec));
    }
}
