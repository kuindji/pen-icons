// Bare Metro (Metro.runBuild, production, minified): the licence comment, the React Native calendar bundled once with
// its drawing, the ring; a misspelt icon and `?url` fail the bundle; mode B; a new process after a seed edit.
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import {
    checkNativeBundle,
    checkSeedRestart,
    copy,
    exists,
    OUT,
    ok,
    project,
    read,
    runChecks,
    shared,
    threw,
    write,
} from "./check-common.mjs";

const withPenIcons = createRequire(import.meta.url)("pen-icons/metro");

/** `node bundle.mjs entry out [--reset]` in a new process. */
function bundle(entry, out, ...flags) {
    const r = spawnSync("node", ["bundle.mjs", entry, out, ...flags], { encoding: "utf8" });
    return { ok: r.status === 0, output: `${r.stdout}\n${r.stderr}` };
}

/** An entry importing `spec` fails the bundle with `message`. */
function fails(name, spec, message) {
    write(
        project,
        `checks/${name}.js`,
        `import x from ${JSON.stringify(spec)};\nglobalThis.x = x;\n`,
    );
    const r = bundle(`checks/${name}.js`, `checks/out/${name}.js`);
    ok(!r.ok, `${spec} bundled`);
    ok(r.output.includes(message), `${spec}: no "${message}" in:\n${r.output.slice(-3000)}`);
}

await runChecks("metro-bare", [
    [
        "the production bundle",
        () =>
            checkNativeBundle(
                read(project, "dist/main.js"),
                JSON.parse(read(project, "modules.json")),
            ),
    ],
    [
        "a misspelt icon fails the bundle",
        () =>
            fails(
                "calender",
                "pen-icons/react-native/lucide/calender",
                'pen-icons/react-native/lucide/calender: the lucide pack has no icon "calender"',
            ),
    ],
    [
        "?url fails the bundle",
        () =>
            fails(
                "url",
                "pen-icons/svg/lucide/calendar?url",
                "pen-icons/svg/lucide/calendar?url: Metro has no URL for an SVG file",
            ),
    ],
    [
        "mode B: generate writes out.dir and no declaration; check names a stale declaration",
        () => {
            const dir = copy({ ...shared, out: OUT });
            withPenIcons({ projectRoot: dir }, { generate: true });
            ok(exists(dir, "generated/react/lucide/calendar.tsx"), "generate wrote no calendar");
            ok(!exists(dir, "pen-icons.d.ts"), "generate wrote the declaration");
            const types = spawnSync(
                "node",
                [join(project, "node_modules/pen-icons/dist/cli/bin.js"), "types"],
                { cwd: dir, encoding: "utf8" },
            );
            ok(types.status === 0, `pen-icons types failed:\n${types.stderr}`);
            const current = threw(() => withPenIcons({ projectRoot: dir }, { generate: "check" }));
            ok(current === "", `check failed on current files: ${current}`);
            appendFileSync(join(dir, "pen-icons.d.ts"), "// stale\n");
            const stale = threw(() => withPenIcons({ projectRoot: dir }, { generate: "check" }));
            ok(stale.includes("differs: pen-icons.d.ts"), `check: ${stale || "no error"}`);
        },
    ],
    [
        "a seed edit: a new process, then a reset cache",
        () =>
            checkSeedRestart("metro-bare", (clear) => {
                const out = `checks/out/${clear ? "reset" : "kept"}.js`;
                const r = bundle("index.js", out, ...(clear ? ["--reset"] : []));
                return { ...r, code: r.ok ? read(project, out) : "" };
            }),
    ],
]);
