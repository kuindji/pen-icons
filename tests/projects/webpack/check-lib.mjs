// What the webpack/Rspack check scripts share beyond check-common.mjs: builds in this process or in a new one, and
// watch sessions of the compiler's watch API.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { join } from "node:path";
import { buildLog, project, runChecks as runNamed } from "./check-common.mjs";

export * from "./check-common.mjs";

const require = createRequire(import.meta.url);
export const { make, compile, watch, moduleList, errorsOf } = require("./lib.cjs");
export const bundlerName = require("./bundler.cjs").bundler.name;

/** One Node build of `entry` in `dir` in this process (no persistent cache unless asked); its stats. */
export function buildNode(dir, entry, opts = {}) {
    return compile(make({ target: "node", root: dir, entry, cache: false, ...opts }));
}

/**
 * One build in a new process (the persistent cache's case): `make(opts)` with `root`. Returns `{ status, out }`
 * (out: the build's errors).
 */
export function buildInNewProcess(opts) {
    const code = `const { compile, make, errorsOf } = require(${JSON.stringify(join(project, "lib.cjs"))});
compile(make(${JSON.stringify(opts)})).then((s) => { if (s.hasErrors()) { console.error(errorsOf(s)); process.exit(1); } }, (e) => { console.error(e); process.exit(1); });`;
    const r = spawnSync(process.execPath, ["-e", code], { cwd: project, encoding: "utf8" });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

/**
 * A watch session (check-common's `buildLog`) of a Node build of `entry` in `dir`: its builds are stats, or
 * `{ error }`. webpack rebuilds once right after the start when the copy's files are newer than its time accuracy:
 * `settle()` waits that out.
 */
export function watchNode(dir, entry, opts = {}, watchOptions = {}) {
    const log = buildLog();
    const session = watch(
        make({ target: "node", root: dir, entry, cache: false, ...opts }),
        (stats, err) => log.push(err === undefined ? stats : { error: err }),
        watchOptions,
    );
    return { ...log, close: () => session.close() };
}

/** check-common's `runChecks`, naming the bundler. */
export const runChecks = (checks) => runNamed(bundlerName, checks);
