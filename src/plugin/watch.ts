// What a served module, a declaration file or a generate run depends on: the paths a watcher registers (core).

/**
 * Absolute paths. `files` are watched for their content; `dirs` for their listing (webpack's context dependencies,
 * esbuild's `watchDirs`); `missing` are paths whose appearance would change the result (webpack's missing
 * dependencies).
 */
export interface WatchInputs {
    files: string[];
    dirs: string[];
    missing: string[];
}

/** The union of several watch inputs, each list de-duplicated in first-seen order. */
export function mergeWatch(...parts: Partial<WatchInputs>[]): WatchInputs {
    const files = new Set<string>();
    const dirs = new Set<string>();
    const missing = new Set<string>();
    for (const p of parts) {
        for (const f of p.files ?? []) files.add(f);
        for (const d of p.dirs ?? []) dirs.add(d);
        for (const m of p.missing ?? []) missing.add(m);
    }
    return { files: [...files], dirs: [...dirs], missing: [...missing] };
}
