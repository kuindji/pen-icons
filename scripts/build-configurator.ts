// The configurator's production build: dist/configurator/ holds the page (index.html, its bundled script and CSS,
// minified; the fonts under fonts/ with their OFL.txt; the background tile is inlined into the CSS) and the two
// workers (worker.js, bundle-worker.js) at the URLs the page uses. Run by `bun run build`; prints the files it wrote.

import { copyFileSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { buildWorkers } from "../configurator/build-worker.js";

const repo = resolve(import.meta.dir, "..");
const page = join(repo, "configurator");

export interface ConfiguratorBuild {
    /** The files written, relative to the output folder, sorted. */
    files: string[];
    /** Every source file the page and the workers read, absolute, sorted. */
    inputs: string[];
}

function listFiles(dir: string, rel = ""): string[] {
    const out: string[] = [];
    for (const name of readdirSync(join(dir, rel)).sort()) {
        const r = rel === "" ? name : `${rel}/${name}`;
        if (statSync(join(dir, r)).isDirectory()) out.push(...listFiles(dir, r));
        else out.push(r);
    }
    return out;
}

/** Builds the page and its workers into `outDir` (emptied first). */
export async function buildConfigurator(outDir: string): Promise<ConfiguratorBuild> {
    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(outDir, { recursive: true });
    const result = await Bun.build({
        entrypoints: [join(page, "index.html")],
        outdir: outDir,
        target: "browser",
        minify: true,
        metafile: true,
        // fonts keep their names under fonts/, beside OFL.txt
        naming: { asset: "[dir]/[name].[ext]" },
    });
    if (!result.success)
        throw new Error(
            `cannot build the configurator: ${result.logs.map((l) => String(l)).join("\n")}`,
        );
    const workers = await buildWorkers({ minify: true });
    for (const [name, code] of workers.files) writeFileSync(join(outDir, name), code);
    mkdirSync(join(outDir, "fonts"), { recursive: true });
    copyFileSync(join(page, "fonts/OFL.txt"), join(outDir, "fonts/OFL.txt"));
    const inputs = new Set(workers.inputs);
    for (const input of Object.keys(result.metafile?.inputs ?? {}))
        inputs.add(resolve(repo, input));
    return { files: listFiles(outDir), inputs: [...inputs].sort() };
}

if (import.meta.main) {
    const out = join(repo, "dist/configurator");
    const { files } = await buildConfigurator(out);
    for (const f of files) console.log(`${relative(repo, out)}/${f}`);
}
