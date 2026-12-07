// Watch mode with pen-icons/esbuild (`context().watch()`), in copies of this project under checks/: redraws after
// config edits, config takeovers, mode B entries that import only generated files (a literal entry, a glob and
// stdin) rebuilding on config and SVG edits, and the notice following the bundle. Each rebuild must start by itself
// within 20 s. `--only=<prefix>` runs some checks. Exits non-zero naming the failed check.
import { join } from "node:path";
import {
    copy,
    equals,
    exists,
    expected,
    expected2,
    good,
    ok,
    OUT,
    PRINT_CASES,
    PRINT_GENERATED,
    PRINT_ICON,
    RING_EDITED,
    runChecks,
    same,
    shared,
    watchIn,
    withWatch,
    write,
    writeConfig,
} from "./check-lib.mjs";

const SEED2 = { ...shared, seed: "projects-2" };

/** The first build succeeds; then the watcher settles. */
async function started(s, dir, what, file) {
    const r = await good(s, dir, what, undefined, file);
    await s.settle();
    return r;
}

/** Mode B with a generated-only entry: a seed edit, then a ring edit, each rebuild by themselves. */
async function generatedOnly(name, opts, file) {
    const dir = copy({ ...shared, out: OUT }, { "src/gen.mjs": PRINT_GENERATED });
    await withWatch(
        watchIn(dir, { target: "node", plugin: { generate: true }, ...opts(dir) }),
        async (s) => {
            const r = await started(s, dir, `${name}: start`, file);
            ok(same(r.calendar, expected.calendar), `${name}: start: the calendar differs`);
            s.mark();
            writeConfig(dir, { ...SEED2, out: OUT });
            const seeded = await good(
                s,
                dir,
                `${name}: seed edit`,
                equals("calendar", expected2, `${name}: seed edit`),
                file,
            );
            await s.settle();
            s.mark();
            write(dir, "custom/ring.svg", RING_EDITED);
            // the ring of seed 2 (the seed edit redrew it too) gives way to the edited one
            await good(
                s,
                dir,
                `${name}: ring edit`,
                (r2) =>
                    same(r2.ring, seeded.ring)
                        ? `${name}: the ring edit did not redraw the ring`
                        : undefined,
                file,
            );
        },
    );
}

await runChecks([
    [
        "a: a seed edit rebuilds by itself; esbuild writes no declaration",
        async () => {
            const dir = copy(shared, { "src/print.mjs": PRINT_CASES });
            await withWatch(
                watchIn(dir, { target: "node", entryPoints: ["src/print.mjs"] }),
                async (s) => {
                    const r = await started(s, dir, "start", "dist-node/print.js");
                    ok(same(r.calendar, expected.calendar), "start: the calendar differs");
                    s.mark();
                    writeConfig(dir, SEED2);
                    await good(
                        s,
                        dir,
                        "seed edit",
                        equals("calendar", expected2, "seed edit"),
                        "dist-node/print.js",
                    );
                    ok(!exists(dir, "pen-icons.d.ts"), "esbuild wrote a declaration");
                },
            );
        },
    ],
    [
        "b: a JSON config taken over by a new pen-icons.config.ts rebuilds once, then settles (per-icon; mode B)",
        async () => {
            const cases = [
                ["per-icon", shared, PRINT_ICON, {}],
                [
                    "mode B, generated-only",
                    { ...shared, out: OUT },
                    PRINT_GENERATED,
                    { generate: true },
                ],
            ];
            for (const [name, config, entry, plugin] of cases) {
                const dir = copy(config, { "src/e.mjs": entry }, "pen-icons.config.json");
                const file = "dist-node/e.js";
                await withWatch(
                    watchIn(dir, { target: "node", entryPoints: ["src/e.mjs"], plugin }),
                    async (s) => {
                        const r = await started(s, dir, `${name}: JSON config`, file);
                        ok(
                            same(r.calendar, expected.calendar),
                            `${name}: JSON config: the calendar differs`,
                        );
                        s.mark();
                        writeConfig(dir, { ...config, seed: "projects-2" });
                        await good(
                            s,
                            dir,
                            `${name}: TS config`,
                            equals("calendar", expected2, name),
                            file,
                        );
                        await s.quiet(5000, `${name}: after the takeover`);
                        ok(
                            s.since().length === 1,
                            `${name}: ${s.since().length} rebuilds for the takeover`,
                        );
                    },
                );
            }
        },
    ],
    [
        "c: mode B, generated-only literal entry: a seed edit and a ring edit each rebuild",
        () =>
            generatedOnly("literal", () => ({ entryPoints: ["src/gen.mjs"] }), "dist-node/gen.js"),
    ],
    [
        "d: mode B, generated-only glob entry: a seed edit and a ring edit each rebuild",
        () => generatedOnly("glob", () => ({ entryPoints: ["src/ge*.mjs"] }), "dist-node/gen.js"),
    ],
    [
        "e: mode B, generated-only stdin: a seed edit and a ring edit each rebuild",
        () =>
            generatedOnly(
                "stdin",
                (dir) => ({
                    entryPoints: [],
                    stdin: {
                        contents: PRINT_GENERATED,
                        resolveDir: join(dir, "src"),
                        loader: "js",
                    },
                    outdir: undefined,
                    outfile: "dist-node/main.js",
                }),
                "dist-node/main.js",
            ),
    ],
    [
        "f: removing the last icon import removes the notice; adding it back restores it",
        async () => {
            const NONE = "console.log(JSON.stringify({ none: true }));\n";
            const dir = copy(shared, { "src/n.mjs": PRINT_ICON });
            const file = "dist-node/n.js";
            const notice = "dist-node/pen-icons-NOTICE.md";
            await withWatch(
                watchIn(dir, { target: "node", entryPoints: ["src/n.mjs"] }),
                async (s) => {
                    await started(s, dir, "start", file);
                    ok(exists(dir, notice), "no notice at the start");
                    s.mark();
                    write(dir, "src/n.mjs", NONE);
                    await good(
                        s,
                        dir,
                        "icon removed",
                        (r) => (r.none === true ? undefined : "old bundle"),
                        file,
                    );
                    ok(!exists(dir, notice), "the notice survived the last icon import");
                    s.mark();
                    write(dir, "src/n.mjs", PRINT_ICON);
                    await good(
                        s,
                        dir,
                        "icon back",
                        (r) => (r.calendar === undefined ? "no calendar" : undefined),
                        file,
                    );
                    ok(exists(dir, notice), "no notice after the icon came back");
                },
            );
        },
    ],
]);
