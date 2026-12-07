// Watch mode with pen-icons/webpack or /rspack (the compiler's watch API), in copies of this project under checks/:
// the declaration file, redraws after config and SVG edits, mode B failures that recover by themselves, config
// helpers (ESM, CommonJS, createRequire; also on Node 20.19), config takeovers and creation, and custom: "*"
// listings. Each rebuild must start by itself within 20 s. `--only=<prefix>` runs some checks. Exits non-zero naming
// the failed check.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, rmSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import {
    buildInNewProcess,
    copy,
    errorsOf,
    expectBuild,
    exists,
    expected,
    expected2,
    ok,
    OUT,
    PRINT_CASES,
    PRINT_GENERATED,
    PRINT_ICON,
    project,
    read,
    RING,
    RING_EDITED,
    runChecks,
    runOutput,
    same,
    shared,
    STAR,
    TEXT_SVG,
    waitFor,
    watchNode,
    withWatch,
    write,
    writeConfig,
    equals,
} from "./check-lib.mjs";

const SEED2 = { ...shared, seed: "projects-2" };

/**
 * Waits for a build since the session's mark that succeeds and whose printed results pass `test` (which returns a
 * failure message, or nothing); returns the results.
 */
function good(session, dir, what, test = () => undefined) {
    return expectBuild(session, what, (stats) => {
        ok(!stats.hasErrors(), `the build failed:\n${errorsOf(stats)}`);
        const r = runOutput(dir);
        const failure = test(r);
        ok(failure === undefined, failure);
        return r;
    });
}

/** Waits for a build since the mark that fails with `text` in its errors and emits nothing. */
function bad(session, dir, text, what) {
    return expectBuild(session, what, (stats) => {
        ok(stats.hasErrors(), "the build succeeded");
        ok(errorsOf(stats).includes(text), `the errors do not say ${text}:\n${errorsOf(stats)}`);
        const written = filesUnder(join(dir, "dist-node")).filter(
            (f) => statSync(f).mtimeMs >= session.markedAt(),
        );
        ok(written.length === 0, `the failed build wrote ${written.join(", ")}`);
    });
}

/** Every file under `dir` (none when it is absent). */
function filesUnder(dir) {
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { recursive: true })
        .map((f) => join(dir, f))
        .filter((f) => statSync(f).isFile());
}

/** The first build: succeeds (or, with `failing`, fails with that text); then the watcher settles. */
async function started(session, dir, what, failing) {
    const r =
        failing === undefined
            ? await good(session, dir, what)
            : await bad(session, dir, failing, what);
    await session.settle();
    return r;
}

/** The edit-and-repair checks of a config that reads its seed from a helper file (mode B, generated-only entry). */
async function helperEdits(dir, helper, seedText, broken) {
    const watchGen = () =>
        watchNode(dir, "./src/gen.js", { mode: "development", plugin: { generate: true } });
    write(dir, helper, seedText("projects"));
    await withWatch(watchGen(), async (s) => {
        const r = await started(s, dir, "start");
        ok(same(r.calendar, expected.calendar), "start: the calendar differs");
        s.mark();
        write(dir, helper, seedText("projects-2"));
        await good(s, dir, `${helper} edit`, equals("calendar", expected2, `${helper} edit`));
        s.mark();
        write(dir, helper, broken);
        await bad(s, dir, "Pen Icons", `${helper} broken`);
        s.mark();
        write(dir, helper, seedText("projects"));
        await good(s, dir, `${helper} fixed`, equals("calendar", expected, `${helper} fixed`));
    });
    // a fresh watch with the helper already broken recovers when only the helper is fixed
    rmSync(join(dir, "dist-node"), { recursive: true, force: true });
    write(dir, helper, broken);
    await withWatch(watchGen(), async (s) => {
        await started(s, dir, `fresh start with ${helper} broken`, "Pen Icons");
        s.mark();
        write(dir, helper, seedText("projects-2"));
        await good(
            s,
            dir,
            `${helper} fixed after a broken start`,
            equals("calendar", expected2, "fixed"),
        );
    });
}

const SEED_CJS = (seed) => `exports.seed = ${JSON.stringify(seed)};\n`;

const helperChecks = [
    [
        "helper: a CommonJS pen-icons.config.js requiring ./seed.cjs",
        async () => {
            const dir = copy(undefined, {
                "src/gen.js": PRINT_GENERATED,
                "pen-icons.config.js": `const { seed } = require("./seed.cjs");\nmodule.exports = { ...${JSON.stringify({ ...shared, out: OUT })}, seed };\n`,
            });
            await helperEdits(dir, "seed.cjs", SEED_CJS, "exports.seed = ;\n");
        },
    ],
    [
        "helper: an ESM config loading ./seed.cjs through createRequire",
        async () => {
            const dir = copy(undefined, {
                "src/gen.js": PRINT_GENERATED,
                "pen-icons.config.mjs": `import { createRequire } from "node:module";\nconst { seed } = createRequire(import.meta.url)("./seed.cjs");\nexport default { ...${JSON.stringify({ ...shared, out: OUT })}, seed };\n`,
            });
            await helperEdits(dir, "seed.cjs", SEED_CJS, "exports.seed = ;\n");
        },
    ],
];

await runChecks([
    [
        "a: a production build wrote no declaration; the first watch build writes it",
        async () => {
            ok(
                !existsSync(join(project, "pen-icons.d.ts")),
                "a production build wrote pen-icons.d.ts",
            );
            const dir = copy(shared, { "src/print.js": PRINT_CASES });
            await withWatch(watchNode(dir, "./src/print.js"), async (s) => {
                await started(s, dir, "start");
                ok(exists(dir, "pen-icons.d.ts"), "the first watch build wrote no pen-icons.d.ts");
                ok(read(dir, "pen-icons.d.ts").includes("LucideCalendar"), "no LucideCalendar");
            });
        },
    ],
    [
        "b: a seed edit rebuilds by itself; adding bell rewrites the declaration; a ring edit changes ring only",
        async () => {
            const dir = copy(shared, { "src/print.js": PRINT_CASES });
            await withWatch(watchNode(dir, "./src/print.js"), async (s) => {
                const before = await started(s, dir, "start");
                ok(same(before.calendar, expected.calendar), "start: the calendar differs");
                const declaration = read(dir, "pen-icons.d.ts");
                s.mark();
                writeConfig(dir, SEED2);
                await good(s, dir, "seed edit", equals("calendar", expected2, "seed edit"));
                ok(
                    read(dir, "pen-icons.d.ts") === declaration,
                    "the seed edit changed the declaration",
                );
                s.mark();
                writeConfig(dir, {
                    ...SEED2,
                    icons: { ...shared.icons, lucide: ["calendar", "bell"] },
                });
                await waitFor("LucideBell in the declaration", () =>
                    read(dir, "pen-icons.d.ts").includes("LucideBell"),
                );
                await s.settle();
                const r2 = runOutput(dir);
                s.mark();
                write(dir, "custom/ring.svg", RING_EDITED);
                await good(s, dir, "ring edit", (r3) => {
                    const changed = Object.keys(r3).filter((k) => !same(r3[k], r2[k]));
                    return JSON.stringify(changed) === '["ring"]'
                        ? undefined
                        : `the ring edit changed: ${changed.join(", ") || "nothing"}`;
                });
            });
        },
    ],
    [
        "e: mode B with an invalid custom SVG fails the next build without output; restoring it rebuilds",
        async () => {
            const dir = copy({ ...shared, out: OUT }, { "src/print.js": PRINT_CASES });
            await withWatch(
                watchNode(dir, "./src/print.js", {
                    mode: "development",
                    plugin: { generate: true },
                }),
                async (s) => {
                    await started(s, dir, "start");
                    s.mark();
                    write(dir, "custom/ring.svg", TEXT_SVG);
                    await bad(s, dir, "custom/ring.svg:", "invalid ring.svg");
                    s.mark();
                    write(dir, "custom/ring.svg", RING);
                    await good(s, dir, "ring.svg restored", equals("ring", expected, "restored"));
                },
            );
        },
    ],
    [
        "f: a watch started with a throwing config (generated-only entry) recovers when it is fixed",
        async () => {
            const dir = copy(undefined, {
                "src/gen.js": PRINT_GENERATED,
                "pen-icons.config.ts": 'throw new Error("this config is broken");\n',
            });
            await withWatch(
                watchNode(dir, "./src/gen.js", { mode: "development", plugin: { generate: true } }),
                async (s) => {
                    await started(s, dir, "throwing config", "this config is broken");
                    s.mark();
                    writeConfig(dir, { ...shared, out: OUT });
                    await good(s, dir, "config fixed", equals("calendar", expected, "fixed"));
                },
            );
        },
    ],
    [
        "g: a config importing its seed from seed.mjs (mode B, generated-only entry)",
        async () => {
            const dir = copy(undefined, {
                "src/gen.js": PRINT_GENERATED,
                "pen-icons.config.ts": `import { seed } from "./seed.mjs";\nexport default { ...${JSON.stringify({ ...shared, out: OUT })}, seed };\n`,
            });
            await helperEdits(
                dir,
                "seed.mjs",
                (seed) => `export const seed = ${JSON.stringify(seed)};\n`,
                "export const seed = ;\n",
            );
        },
    ],
    ...helperChecks,
    [
        "h: the CommonJS and createRequire helper checks on Node 20.19.0",
        async () => {
            const r = spawnSync(
                "npx",
                ["-y", "node@20.19.0", "watch-check.mjs", "--only=helper:"],
                {
                    cwd: project,
                    encoding: "utf8",
                    timeout: 600_000,
                },
            );
            ok(r.status === 0, `on Node 20.19.0:\n${r.stdout}${r.stderr}`);
        },
    ],
    [
        "i: a JSON config taken over by a new pen-icons.config.ts (per-icon import; mode B, generated-only)",
        async () => {
            {
                const dir = copy(shared, { "src/icon.js": PRINT_ICON }, "pen-icons.config.json");
                await withWatch(watchNode(dir, "./src/icon.js"), async (s) => {
                    const r = await started(s, dir, "JSON config");
                    ok(same(r.calendar, expected.calendar), "JSON config: the calendar differs");
                    s.mark();
                    writeConfig(dir, SEED2);
                    await good(
                        s,
                        dir,
                        "TS config added",
                        equals("calendar", expected2, "TS config"),
                    );
                });
            }
            {
                const dir = copy(
                    { ...shared, out: OUT },
                    { "src/gen.js": PRINT_GENERATED },
                    "pen-icons.config.json",
                );
                await withWatch(
                    watchNode(dir, "./src/gen.js", { plugin: { generate: true } }),
                    async (s) => {
                        const r = await started(s, dir, "JSON config, mode B");
                        ok(
                            same(r.calendar, expected.calendar),
                            "JSON config: the calendar differs",
                        );
                        s.mark();
                        writeConfig(dir, { ...SEED2, out: OUT });
                        await good(
                            s,
                            dir,
                            "TS config, mode B",
                            equals("calendar", expected2, "mode B"),
                        );
                    },
                );
            }
        },
    ],
    [
        "j: per-icon imports without a config or with a seed-only one write no declaration; a new config redraws",
        async () => {
            {
                const dir = copy({ seed: "projects" }, { "src/icon.js": PRINT_ICON });
                await withWatch(watchNode(dir, "./src/icon.js"), async (s) => {
                    await started(s, dir, "seed-only config");
                    ok(!exists(dir, "pen-icons.d.ts"), "a seed-only config got a declaration");
                });
            }
            const dir = copy(undefined, { "src/icon.js": PRINT_ICON });
            const opts = { cache: true, cacheName: `configless-${process.pid}` };
            let first;
            await withWatch(watchNode(dir, "./src/icon.js", opts), async (s) => {
                first = await started(s, dir, "no config");
                ok(!exists(dir, "pen-icons.d.ts"), "no config, yet a declaration");
                s.mark();
                writeConfig(dir, { seed: "projects-2" });
                await good(s, dir, "config created", (r) =>
                    same(r.calendar, first.calendar)
                        ? "creating a config did not redraw"
                        : undefined,
                );
            });
            // the same after a restart on the warm persistent cache
            unlinkSync(join(dir, "pen-icons.config.ts"));
            let r = buildInNewProcess({
                target: "node",
                root: dir,
                entry: "./src/icon.js",
                ...opts,
            });
            ok(r.status === 0, `the configless rebuild failed:\n${r.out}`);
            ok(same(runOutput(dir).calendar, first.calendar), "the configless rebuild differs");
            writeConfig(dir, { seed: "projects-2" });
            r = buildInNewProcess({ target: "node", root: dir, entry: "./src/icon.js", ...opts });
            ok(r.status === 0, `the restart failed:\n${r.out}`);
            ok(
                !same(runOutput(dir).calendar, first.calendar),
                "the restart restored the old drawing",
            );
        },
    ],
    [
        'k: custom: "*" with per-icon imports only: adding and removing an SVG rewrites the declaration',
        async () => {
            const dir = copy(
                { ...shared, icons: { ...shared.icons, custom: "*" } },
                { "src/icon.js": PRINT_ICON },
            );
            await withWatch(watchNode(dir, "./src/icon.js"), async (s) => {
                await started(s, dir, "start");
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
    [
        'l: custom.dir "." holding dist-node/ and the declaration: star.svg rebuilds; the outputs never do (array and function ignored)',
        async () => {
            const config = {
                ...shared,
                custom: { dir: "." },
                icons: { ...shared.icons, custom: "*" },
            };
            // the user's own entries are kept: an array (twice, in two copies: webpack shares watch options between
            // equal-looking arrays in one process), and a function
            const array = ["**/node_modules/**"];
            const users = [array, [...array], (path) => path.includes("/node_modules/")];
            for (const [i, ignored] of users.entries()) {
                const what = `${typeof ignored === "function" ? "function" : "array"} ${i + 1}`;
                const dir = copy(config, { "src/icon.js": PRINT_ICON, "ring.svg": RING });
                await withWatch(watchNode(dir, "./src/icon.js", {}, { ignored }), async (s) => {
                    await started(s, dir, `${what}: start`);
                    ok(exists(dir, "pen-icons.d.ts"), `${what}: no declaration`);
                    s.mark();
                    write(dir, "star.svg", STAR);
                    await waitFor(`${what}: CustomStar in the declaration`, () =>
                        read(dir, "pen-icons.d.ts").includes("CustomStar"),
                    );
                    await s.settle();
                    // writes to the output folder, the declaration and its temporary files start no build
                    s.mark();
                    write(dir, "dist-node/own-write.txt", "x");
                    write(dir, "pen-icons.d.ts", read(dir, "pen-icons.d.ts"));
                    write(dir, ".pen-icons-0123abcd.tmp", "x");
                    unlinkSync(join(dir, ".pen-icons-0123abcd.tmp"));
                    await s.quiet(3000, `${what}: after writes to the build's own outputs`);
                });
            }
        },
    ],
]);
