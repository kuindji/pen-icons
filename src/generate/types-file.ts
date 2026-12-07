// The barrel's declaration file on disk: which targets it declares, and `pen-icons types` (Node).

import { resolve } from "node:path";
import { declarationPath, inConfigFile, loadConfig } from "../config/load.js";
import { requireIcons } from "../config/schema.js";
import { mergeWatch, type WatchInputs } from "../plugin/watch.js";
import { DECLARATION_HEADER, declarationFile } from "./declaration.js";
import { configInputs, declarationTargets } from "./project.js";
import { checkConfiguredIcons, type Failure, openConfiguredPacks } from "./run.js";
import { applyOwnedFile, OutputError } from "./write.js";

export { declarationTargets } from "./project.js";

export interface TypesReport {
    /** The declaration file's absolute path. */
    path: string;
    /** It was written (with `check`, it differs). */
    changed: boolean;
    failures: Failure[];
    /** The config file and its dependencies, and the custom folder when `icons` lists `custom: "*"`. */
    inputs: WatchInputs;
}

export interface TypesOptions {
    cwd: string;
    /** A config file, relative to `cwd`; default: the first of CONFIG_FILES in `cwd`. */
    configPath?: string;
    /** Write nothing; report whether the file differs. */
    check: boolean;
    /** Receives the config's one-line notes. */
    log?: (line: string) => void;
}

/**
 * Writes (or checks) the declaration file for the config's `icons`; undefined when no declaration is configured.
 * Pack failures and component name collisions are reported as `generate` reports them, and nothing is written.
 */
export async function writeTypes(opts: TypesOptions): Promise<TypesReport | undefined> {
    const loaded = await loadConfig(opts.cwd, opts.configPath);
    for (const note of loaded.notes) opts.log?.(note);
    const path = declarationPath(loaded);
    if (path === undefined) return undefined;
    const { config, baseDir } = loaded;
    const icons = inConfigFile(loaded.path, () => requireIcons(config, "types"));
    const custom =
        icons.custom === "*" && config.customDir !== undefined
            ? [resolve(baseDir, config.customDir)]
            : [];
    const inputs = mergeWatch(await configInputs(opts.cwd, opts.configPath, loaded.dependencies), {
        dirs: custom,
    });
    const { packs, wanted, failures } = await openConfiguredPacks(config, icons, baseDir);
    const targets = declarationTargets(baseDir);
    // component names matter only when the declaration declares components
    const checks = checkConfiguredIcons(
        config,
        { packs, wanted },
        { targets: undefined, components: targets.length > 0, strayOverrides: false },
    );
    for (const w of wanted) {
        const problem = checks.byIcon.get(`${w.pack}/${w.name}`);
        if (problem !== undefined)
            failures.push({ kind: "icon", pack: w.pack, name: w.name, message: problem });
    }
    if (failures.length > 0) return { path, changed: false, failures, inputs };
    const content = declarationFile(wanted, targets);
    try {
        const changed = await applyOwnedFile(baseDir, path, content, {
            check: opts.check,
            header: DECLARATION_HEADER,
        });
        return { path, changed, failures, inputs };
    } catch (e) {
        if (!(e instanceof OutputError)) throw e;
        failures.push({ kind: "output", path: e.path, reason: e.reason, message: e.message });
        return { path, changed: false, failures, inputs };
    }
}
