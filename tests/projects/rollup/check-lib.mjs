// What the Rollup check scripts share beyond check-common.mjs: builds and watch sessions (Rollup's `watch` API) run
// in a copy of the project as the working folder (Pen Icons' root and Rollup's relative paths).
import { rollup, watch } from "rollup";
import {
    buildLog,
    CheckFailed,
    expectBuild,
    ok,
    runChecks as runNamed,
    runOutput,
} from "./check-common.mjs";
import { options } from "./config.mjs";

export * from "./check-common.mjs";

/** One Rollup build (`options(opts)`, every output written) in `dir`: `{ result }` (the outputs) or `{ error }`. */
export async function buildIn(dir, opts) {
    const cwd = process.cwd();
    process.chdir(dir);
    let bundle;
    try {
        const config = options(opts);
        bundle = await rollup(config);
        const result = [];
        for (const o of [config.output].flat()) result.push(...(await bundle.write(o)).output);
        return { result };
    } catch (e) {
        return { error: e?.message ?? String(e) };
    } finally {
        await bundle?.close();
        process.chdir(cwd);
    }
}
export const succeeded = (r, what) => {
    ok(r.error === undefined, `${what}: the build failed:\n${r.error}`);
    return r.result;
};

/**
 * A watch session (check-common's `buildLog`) in `dir`, which stays the working folder until it closes: each build is
 * `{}` or `{ failed: message }`.
 */
export function watchIn(dir, opts) {
    const cwd = process.cwd();
    process.chdir(dir);
    const log = buildLog();
    const watcher = watch(options(opts));
    watcher.on("event", (e) => {
        if (e.code === "BUNDLE_END") {
            e.result.close();
            log.push({});
        } else if (e.code === "ERROR") {
            e.result?.close();
            log.push({ failed: e.error?.message ?? String(e.error) });
        }
    });
    return {
        ...log,
        async close() {
            await watcher.close();
            process.chdir(cwd);
        },
    };
}

/** Waits for a successful build since the mark whose printed results pass `test` (a failure message or nothing). */
export function good(session, dir, what, test = () => undefined, file) {
    return expectBuild(session, what, (b) => {
        ok(b.failed === undefined, `the build failed:\n${b.failed}`);
        const r = runOutput(dir, file);
        const failure = test(r);
        if (failure !== undefined) throw new CheckFailed(failure);
        return r;
    });
}

/** Waits for a build since the mark that fails with `text` in its message; returns the message. */
export function bad(session, text, what) {
    return expectBuild(session, what, (b) => {
        ok(b.failed !== undefined, "the build succeeded");
        ok(b.failed.includes(text), `the error does not say ${text}:\n${b.failed}`);
        return b.failed;
    });
}

/** check-common's `runChecks`, naming Rollup. */
export const runChecks = (checks) => runNamed("rollup", checks);
