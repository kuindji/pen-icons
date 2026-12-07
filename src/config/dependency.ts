// Which modules a config's evaluation resolved count as its dependencies (Node).

import { realpathSync } from "node:fs";
import { isAbsolute, sep } from "node:path";
import { fileURLToPath } from "node:url";

function realPath(path: string): string | undefined {
    try {
        return realpathSync(path);
    } catch {
        return undefined;
    }
}

/**
 * A resolved module (a path or a `file:` URL) as the local file it is, symlinks resolved; undefined for anything else:
 * builtins, virtual modules, files inside a `node_modules`, and `config` (the config file's real path) itself.
 */
export function localDependency(resolved: unknown, config: string): string | undefined {
    let path: string;
    try {
        if (resolved instanceof URL) path = fileURLToPath(resolved);
        else if (typeof resolved !== "string") return undefined;
        else path = resolved.startsWith("file:") ? fileURLToPath(resolved) : resolved;
    } catch {
        return undefined;
    }
    if (!isAbsolute(path)) return undefined;
    let real = realPath(path);
    // Bun keeps an import's query on the resolved path (`/app/seed.mjs?build`)
    const query = path.search(/[?#]/);
    if (real === undefined && query > 0) real = realPath(path.slice(0, query));
    if (real === undefined || real === config || real.split(sep).includes("node_modules"))
        return undefined;
    return real;
}

/** The config file's real path, as localDependency compares it. */
export const configRealPath = (file: string): string => realPath(file) ?? file;
