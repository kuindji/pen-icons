// Watch mode with pen-icons/rollup (Rollup's `watch` API), in copies of this project under checks/: the declaration
// on the first watch build, a seed edit, a throwing config that recovers, a config takeover, and custom: "*" listings
// (in a custom directory holding the output and the declaration, with and without the watch.chokidar.ignored line
// the plugin asks for). Each rebuild must start by itself within 20 s. `--only=<prefix>` runs some checks. Exits
// non-zero naming the failed check.
import { unlinkSync } from "node:fs";
import { join } from "node:path";
import {
    bad,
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
    RING,
    read,
    runChecks,
    same,
    shared,
    STAR,
    waitFor,
    watchIn,
    withWatch,
    write,
    writeConfig,
} from "./check-lib.mjs";

const SEED2 = { ...shared, seed: "projects-2" };
/** An entry printing the names the React barrel exports. */
const PRINT_BARREL =
    'import * as all from "pen-icons/react";\nconsole.log(JSON.stringify({ names: Object.keys(all) }));\n';

/** The first build succeeds; then the watcher settles. */
async function started(s, dir, what, file) {
    const r = await good(s, dir, what, undefined, file);
    await s.settle();
    return r;
}

/** After an edit: exactly one rebuild, passing `test`, and none more within 5 s. */
async function onceThenQuiet(s, dir, what, test, file) {
    await good(s, dir, what, test, file);
    await s.quiet(5000, what);
    ok(s.since().length === 1, `${what}: ${s.since().length} rebuilds`);
}

await runChecks([
    [
        "a: the first watch build writes the declaration; a seed edit rebuilds by itself",
        async () => {
            const dir = copy(shared, { "src/print.mjs": PRINT_CASES });
            const file = "dist-node/print.js";
            await withWatch(watchIn(dir, { target: "node", input: "src/print.mjs" }), async (s) => {
                const r = await started(s, dir, "start", file);
                ok(same(r.calendar, expected.calendar), "start: the calendar differs");
                ok(exists(dir, "pen-icons.d.ts"), "the first watch build wrote no pen-icons.d.ts");
                ok(read(dir, "pen-icons.d.ts").includes("LucideCalendar"), "no LucideCalendar");
                s.mark();
                writeConfig(dir, SEED2);
                await good(s, dir, "seed edit", equals("calendar", expected2, "seed edit"), file);
            });
        },
    ],
    [
        "b: a watch started with a throwing config (generated-only entry) recovers when it is fixed",
        async () => {
            const dir = copy(undefined, {
                "src/gen.mjs": PRINT_GENERATED,
                "pen-icons.config.ts": 'throw new Error("this config is broken");\n',
            });
            const file = "dist-node/gen.js";
            await withWatch(
                watchIn(dir, { target: "node", input: "src/gen.mjs", plugin: { generate: true } }),
                async (s) => {
                    await bad(s, "this config is broken", "throwing config");
                    await s.settle();
                    s.mark();
                    writeConfig(dir, { ...shared, out: OUT });
                    await good(s, dir, "config fixed", equals("calendar", expected, "fixed"), file);
                },
            );
        },
    ],
    [
        "c: a JSON config (dist/ under the root) taken over by a new pen-icons.config.ts rebuilds once, then settles",
        async () => {
            const dir = copy(shared, { "src/icon.mjs": PRINT_ICON }, "pen-icons.config.json");
            const file = "dist/icon.js";
            const opts = { target: "node", input: "src/icon.mjs", output: { dir: "dist" } };
            await withWatch(watchIn(dir, opts), async (s) => {
                const r = await started(s, dir, "JSON config", file);
                ok(same(r.calendar, expected.calendar), "JSON config: the calendar differs");
                s.mark();
                writeConfig(dir, SEED2);
                await onceThenQuiet(
                    s,
                    dir,
                    "TS config added",
                    equals("calendar", expected2, "TS config"),
                    file,
                );
            });
        },
    ],
    [
        'd: custom.dir "." holding dist/ and the declaration: without the ignored line the watch build fails; with it, star.svg is added and removed once each',
        async () => {
            const config = {
                ...shared,
                custom: { dir: "." },
                icons: { ...shared.icons, custom: "*" },
            };
            const dir = copy(config, { "src/barrel.mjs": PRINT_BARREL, "ring.svg": RING });
            const file = "dist/barrel.js";
            const opts = { target: "node", input: "src/barrel.mjs", output: { dir: "dist" } };
            let message;
            await withWatch(watchIn(dir, opts), async (s) => {
                message = await bad(s, "chokidar", "without the ignored line");
            });
            for (const named of [
                join(dir, "dist"),
                join(dir, "pen-icons.d.ts"),
                ".pen-icons-*.tmp",
            ])
                ok(message.includes(named), `the message does not name ${named}:\n${message}`);
            const line = /watch: \{ chokidar: \{ ignored: .*\} \}/.exec(message)?.[0];
            ok(line !== undefined, `no watch line in the message:\n${message}`);
            const { watch } = Function(`return { ${line} };`)();
            const hasStar = (r) => r.names.includes("CustomStar");
            await withWatch(watchIn(dir, { ...opts, watch }), async (s) => {
                const r = await started(s, dir, "with the ignored line", file);
                ok(!hasStar(r), "CustomStar before star.svg");
                ok(r.names.includes("CustomRing"), "no CustomRing in the barrel");
                s.mark();
                write(dir, "star.svg", STAR);
                await onceThenQuiet(
                    s,
                    dir,
                    "star.svg added",
                    (r2) => (hasStar(r2) ? undefined : "no CustomStar"),
                    file,
                );
                ok(
                    read(dir, "pen-icons.d.ts").includes("CustomStar"),
                    "no CustomStar in the declaration",
                );
                s.mark();
                unlinkSync(join(dir, "star.svg"));
                await onceThenQuiet(
                    s,
                    dir,
                    "star.svg removed",
                    (r2) => (hasStar(r2) ? "CustomStar left" : undefined),
                    file,
                );
                ok(
                    !read(dir, "pen-icons.d.ts").includes("CustomStar"),
                    "CustomStar left in the declaration",
                );
            });
        },
    ],
    [
        'e: custom: "*" with per-icon imports only: adding and removing an SVG rewrites the declaration',
        async () => {
            const dir = copy(
                { ...shared, icons: { ...shared.icons, custom: "*" } },
                { "src/icon.mjs": PRINT_ICON },
            );
            await withWatch(watchIn(dir, { target: "node", input: "src/icon.mjs" }), async (s) => {
                await started(s, dir, "start", "dist-node/icon.js");
                ok(
                    !read(dir, "pen-icons.d.ts").includes("CustomStar"),
                    "CustomStar before star.svg",
                );
                write(dir, "custom/star.svg", STAR);
                await waitFor("CustomStar in the declaration", () =>
                    read(dir, "pen-icons.d.ts").includes("CustomStar"),
                );
                unlinkSync(join(dir, "custom/star.svg"));
                await waitFor(
                    "CustomStar gone from the declaration",
                    () => !read(dir, "pen-icons.d.ts").includes("CustomStar"),
                );
            });
        },
    ],
]);
