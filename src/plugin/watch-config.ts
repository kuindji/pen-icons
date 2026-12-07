// The dev-time watcher of a config's inputs (Node): the config file and the candidates ranked above it, the files the
// config imports, and the custom folder. Used by Vite's dev server and the Next wrapper.

import { type FSWatcher, watch } from "node:fs";
import { readdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { ConfigError } from "../config/errors.js";
import { type ConfigDiscovery, findConfigFileSync, loadPluginConfig } from "../config/load.js";
import { stampOf } from "./server.js";

export interface ConfigWatcher {
    close(): void;
    /** The config file selection as last seen. */
    current(): ConfigDiscovery;
    /** Settles once the first load of the config has set up every watch. */
    ready: Promise<void>;
}

/**
 * Watches what the config in `root` (or `file`, relative to it) depends on and calls `onChange("config", path)` when
 * the file selected or its content changes (a candidate added, removed or edited, or a file the config imports
 * edited), and `onChange("custom", path)` when an `.svg` in the custom folder is added, removed or changed.
 * Directories are watched one level deep, never recursively; anything else in them is ignored.
 */
export function watchConfigInputs(
    root: string,
    file: string | undefined,
    onChange: (kind: "config" | "custom", path: string) => void,
): ConfigWatcher {
    const base = resolve(root);
    let discovery = findConfigFileSync(base, file);
    let dependencies: string[] = [];
    let customDir: string | undefined;
    // stamps of the selected config and its dependencies, and of each custom SVG
    let configStamps = new Map<string, string>();
    const svgStamps = new Map<string, string>();
    const watchers = new Map<string, FSWatcher>();
    let closed = false;
    let queue: Promise<void> = Promise.resolve();
    /**
     * While the config fails to load: the names in each watched config folder at that load. A file the config imports
     * but could not find is not among its dependencies, so a name new to its folder retries the config.
     */
    let failedListing: Map<string, Set<string>> | undefined;

    const configPaths = (): Set<string> =>
        new Set([
            ...(discovery.selected === undefined ? [] : [discovery.selected]),
            ...discovery.missing,
            ...dependencies,
        ]);

    async function stampConfig(): Promise<Map<string, string>> {
        const stamps = new Map<string, string>();
        const paths = [
            ...(discovery.selected === undefined ? [] : [discovery.selected]),
            ...dependencies,
        ];
        for (const p of paths) stamps.set(p, await stampOf(p));
        return stamps;
    }

    async function stampCustom(): Promise<void> {
        svgStamps.clear();
        if (customDir === undefined) return;
        const names = await readdir(customDir).catch(() => [] as string[]);
        for (const name of names)
            if (name.endsWith(".svg"))
                svgStamps.set(join(customDir, name), await stampOf(join(customDir, name)));
    }

    /** Loads the config for its dependencies and custom folder (also when it fails), then watches them. */
    async function refresh(): Promise<void> {
        let failed = false;
        try {
            const c = await loadPluginConfig(base, file);
            dependencies = c.dependencies;
            customDir =
                c.path === undefined || c.config.customDir === undefined
                    ? undefined
                    : resolve(c.baseDir, c.config.customDir);
        } catch (e) {
            dependencies = e instanceof ConfigError ? [...e.dependencies] : [];
            failed = true;
            // a broken config keeps the custom folder it had
        }
        failedListing = undefined;
        if (failed) {
            const listing = new Map<string, Set<string>>();
            for (const dir of new Set([...configPaths()].map((p) => dirname(p))))
                listing.set(dir, new Set(await readdir(dir).catch(() => [] as string[])));
            failedListing = listing;
        }
        // a stamp is only ever moved forward by checkConfig, which reports the change: a file already stamped keeps
        // its stamp, so an edit made while the config loaded is still seen as one
        const stamps = await stampConfig();
        for (const [p, s] of configStamps) if (stamps.has(p)) stamps.set(p, s);
        configStamps = stamps;
        await stampCustom();
        sync();
    }

    function sync(): void {
        if (closed) return;
        const dirs = new Set([...configPaths()].map((p) => dirname(p)));
        if (customDir !== undefined) {
            dirs.add(customDir);
            // so the folder's creation is seen
            dirs.add(dirname(customDir));
        }
        for (const [dir, w] of watchers)
            if (!dirs.has(dir)) {
                w.close();
                watchers.delete(dir);
            }
        for (const dir of dirs) {
            if (watchers.has(dir)) continue;
            try {
                const w = watch(dir, { persistent: false }, (_event, name) =>
                    event(dir, name === null ? undefined : String(name)),
                );
                w.on("error", () => {
                    w.close();
                    if (watchers.get(dir) === w) watchers.delete(dir);
                });
                watchers.set(dir, w);
            } catch {
                // not there (yet)
            }
        }
    }

    const enqueue = (work: () => Promise<void>): void => {
        queue = queue.then(work).catch(() => undefined);
    };

    async function checkConfig(): Promise<void> {
        const before = discovery.selected;
        discovery = findConfigFileSync(base, file);
        const stamps = await stampConfig();
        // the path to report: the file selected instead, or the first file whose content changed
        let changed: string | undefined =
            discovery.selected !== before ? (discovery.selected ?? before) : undefined;
        for (const [p, s] of stamps)
            if (changed === undefined && configStamps.get(p) !== s) changed = p;
        configStamps = stamps;
        if (changed === undefined) return;
        if (!closed) onChange("config", changed);
        await refresh();
    }

    async function checkCustom(path: string): Promise<void> {
        const stamp = await stampOf(path);
        const before = svgStamps.get(path) ?? "absent";
        if (stamp === before) return;
        if (stamp === "absent") svgStamps.delete(path);
        else svgStamps.set(path, stamp);
        if (!closed) onChange("custom", path);
    }

    /** Re-reads the custom folder's listing and reports each SVG added, removed or changed. */
    async function rescanCustom(): Promise<void> {
        const before = new Map(svgStamps);
        await stampCustom();
        sync();
        for (const p of new Set([...before.keys(), ...svgStamps.keys()]))
            if (before.get(p) !== svgStamps.get(p) && !closed) onChange("custom", p);
    }

    /** A file new to a config folder while the config fails: the config loads again, reported as changed. */
    async function retryFailed(dir: string, name: string): Promise<void> {
        if (failedListing?.get(dir)?.has(name) !== false) return;
        const path = join(dir, name);
        if ((await stampOf(path)) === "absent") return;
        if (!closed) onChange("config", path);
        await refresh();
    }

    function event(dir: string, name: string | undefined): void {
        if (closed) return;
        const interesting = configPaths();
        const path = name === undefined ? undefined : join(dir, name);
        if (
            path === undefined
                ? [...interesting].some((p) => dirname(p) === dir)
                : interesting.has(path)
        )
            enqueue(checkConfig);
        else if (name !== undefined && failedListing?.get(dir)?.has(name) === false)
            enqueue(() => retryFailed(dir, name));
        if (customDir === undefined) return;
        if (path !== undefined && dirname(path) === customDir && path.endsWith(".svg"))
            enqueue(() => checkCustom(path));
        else if (path === customDir || (path === undefined && dir === customDir))
            enqueue(rescanCustom);
    }

    sync();
    enqueue(refresh);
    const ready = queue;

    return {
        ready,
        close() {
            closed = true;
            for (const w of watchers.values()) w.close();
            watchers.clear();
        },
        current: () => discovery,
    };
}
