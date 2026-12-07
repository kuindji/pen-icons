// What the esbuild check scripts share beyond check-common.mjs: builds and watch sessions (`context().watch()`)
// with esbuild's working folder set to a copy of the project.
import { build, context } from "esbuild";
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

/** One esbuild build in `dir` (as its working folder): `{ result }` or `{ error }` (the messages). */
export async function buildIn(dir, opts) {
    try {
        return { result: await build({ ...options(opts), absWorkingDir: dir }) };
    } catch (e) {
        return { error: [e?.message, ...(e?.errors ?? []).map((x) => x.text)].join("\n") };
    }
}
export const succeeded = (r, what) => {
    ok(r.error === undefined, `${what}: the build failed:\n${r.error}`);
    return r.result;
};

/** A watch session (check-common's `buildLog`) in `dir`: its builds are esbuild results. */
export async function watchIn(dir, opts) {
    const log = buildLog();
    const counter = {
        name: "count-builds",
        setup: (b) => b.onEnd((result) => void log.push(result)),
    };
    const base = options(opts);
    const ctx = await context({ ...base, absWorkingDir: dir, plugins: [...base.plugins, counter] });
    await ctx.watch();
    return { ...log, close: () => ctx.dispose() };
}

/** Waits for a successful build since the mark whose printed results pass `test` (a failure message or nothing). */
export function good(session, dir, what, test = () => undefined, file) {
    return expectBuild(session, what, (result) => {
        ok(
            result.errors.length === 0,
            `the build failed:\n${result.errors.map((e) => e.text).join("\n")}`,
        );
        const r = runOutput(dir, file);
        const failure = test(r);
        if (failure !== undefined) throw new CheckFailed(failure);
        return r;
    });
}

/** check-common's `runChecks`, naming esbuild. */
export const runChecks = (checks) => runNamed("esbuild", checks);
