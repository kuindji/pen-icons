// Jest: a misspelt icon fails its test with the icon's message; a project's own resolver wrapped by createResolver
// (with its own cache folder); a seed edit takes effect in a new Jest process.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import {
    exists,
    expected2,
    ok,
    project,
    read,
    rmIn,
    runChecks,
    same,
    shared,
    write,
    writeConfig,
} from "./check-common.mjs";

/** `npx jest …` in a new process. */
function jest(args, env = {}) {
    const r = spawnSync("npx", ["jest", ...args], {
        encoding: "utf8",
        env: { ...process.env, ...env },
    });
    return { ok: r.status === 0, output: `${r.stdout}\n${r.stderr}` };
}

/** Runs `f` with `template` materialized as `test`; removes it after. */
function withTest(template, test, f) {
    write(project, test, read(project, template));
    try {
        f();
    } finally {
        rmIn(project, test);
    }
}

const calendar = () => JSON.parse(read(project, "jest-results.json")).calendar;

await runChecks("jest", [
    [
        "a misspelt icon fails its test with the icon's message",
        () =>
            withTest("calender.jest.tmpl.cjs", "src/calender.test.cjs", () => {
                const r = jest(["calender.test"]);
                ok(!r.ok, "the misspelt icon's test passed");
                ok(
                    r.output.includes(
                        'pen-icons/react/lucide/calender: the lucide pack has no icon "calender"',
                    ),
                    `no icon message in:\n${r.output.slice(-3000)}`,
                );
                ok(!r.output.includes("Cannot find module"), "Jest reported Cannot find module");
            }),
    ],
    [
        "createResolver wraps the project's own resolver, with its own cache folder",
        () =>
            withTest("wrapped.jest.tmpl.cjs", "src/wrapped.test.cjs", () => {
                const r = jest(["--config", "jest.wrapped.config.js"]);
                ok(r.ok, `the wrapped run failed:\n${r.output.slice(-3000)}`);
                ok(
                    readdirSync(join(project, ".pen-icons-cache")).some((f) => f.endsWith(".cjs")),
                    "nothing in .pen-icons-cache",
                );
            }),
    ],
    [
        "a seed edit takes effect in a new Jest process",
        () => {
            const config = read(project, "pen-icons.config.ts");
            const results = read(project, "jest-results.json");
            writeConfig(project, { ...shared, seed: "projects-2" });
            // the new seed's calendar, and (asserted by the test) its `?url` asset
            const run = () => {
                rmIn(project, "jest-results.json");
                const r = jest(["cases.test"], { EXPECTED_URL: "expected-url-seed2.svg" });
                ok(
                    exists(project, "jest-results.json"),
                    `jest wrote no results:\n${r.output.slice(-3000)}`,
                );
                const fresh = same(calendar(), expected2.calendar);
                ok(
                    r.ok || !fresh,
                    `the new calendar with a failing test:\n${r.output.slice(-3000)}`,
                );
                return fresh;
            };
            try {
                const fresh = run();
                console.log(
                    `jest: a new process without --clearCache renders the ${fresh ? "new" : "old"} drawing`,
                );
                if (!fresh) {
                    ok(jest(["--clearCache"]).ok, "jest --clearCache failed");
                    ok(run(), "after --clearCache, the old drawing");
                }
            } finally {
                write(project, "pen-icons.config.ts", config);
                write(project, "jest-results.json", results);
            }
        },
    ],
]);
