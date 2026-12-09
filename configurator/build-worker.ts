// The page's two workers as single ES module files (Bun's HTML build does not emit `new Worker(…)` entries): the dev
// bench serves them on each request, and the production build writes the same files beside the page.

import { resolve } from "node:path";

const HERE = import.meta.dir;

const ENTRIES = [
    { file: "worker.js", source: resolve(HERE, "src/worker.ts") },
    { file: "bundle-worker.js", source: resolve(HERE, "src/bundle-worker.ts") },
];

export interface BuiltWorkers {
    /** File name (`worker.js`, `bundle-worker.js`) → code. */
    files: Map<string, string>;
    /** Every source file the bundles read, absolute. */
    inputs: string[];
}

/** Bundles both workers for the browser; rejects with the build's messages when it fails. */
export async function buildWorkers(o: { minify: boolean }): Promise<BuiltWorkers> {
    const files = new Map<string, string>();
    const inputs = new Set<string>();
    for (const entry of ENTRIES) {
        const result = await Bun.build({
            entrypoints: [entry.source],
            target: "browser",
            format: "esm",
            minify: o.minify,
            metafile: true,
        });
        if (!result.success)
            throw new Error(
                `cannot build ${entry.file}: ${result.logs.map((l) => String(l)).join("\n")}`,
            );
        const [output] = result.outputs;
        if (output === undefined || result.outputs.length !== 1)
            throw new Error(`building ${entry.file} gave ${result.outputs.length} files, not one`);
        files.set(entry.file, await output.text());
        for (const input of Object.keys(result.metafile?.inputs ?? {}))
            inputs.add(resolve(process.cwd(), input));
    }
    return { files, inputs: [...inputs].sort() };
}
