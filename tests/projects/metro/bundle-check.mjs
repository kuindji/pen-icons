// Expo (`expo export` for iOS, production, minified JavaScript): the licence comment, the React Native calendar bundled
// once with its drawing, the ring; a misspelt icon and `?url` fail the export; a new process after a seed edit.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import {
    checkNativeBundle,
    checkSeedRestart,
    ok,
    project,
    read,
    runChecks,
    write,
} from "./check-common.mjs";

/** `node export.mjs out [--clear]` in a new process; `code` is the iOS bundle. */
function exportApp(out, clear = false) {
    const r = spawnSync("node", ["export.mjs", out, ...(clear ? ["--clear"] : [])], {
        encoding: "utf8",
    });
    const result = { ok: r.status === 0, output: `${r.stdout}\n${r.stderr}`, code: "" };
    if (!result.ok) return result;
    const dir = join(project, out, "_expo/static/js/ios");
    const file = readdirSync(dir).find((f) => f.endsWith(".js"));
    return { ...result, code: read(dir, file) };
}

/** App.js importing `spec` as well fails the export with `message`; App.js is restored. */
function fails(name, spec, message) {
    const app = read(project, "App.js");
    write(project, "App.js", `import x from ${JSON.stringify(spec)};\nglobalThis.x = x;\n${app}`);
    try {
        const r = exportApp(`checks/${name}`);
        ok(!r.ok, `${spec} exported`);
        ok(r.output.includes(message), `${spec}: no "${message}" in:\n${r.output.slice(-3000)}`);
    } finally {
        write(project, "App.js", app);
    }
}

await runChecks("metro", [
    [
        "the production export",
        () => {
            const dir = join(project, "dist/_expo/static/js/ios");
            const file = readdirSync(dir).find((f) => f.endsWith(".js"));
            checkNativeBundle(read(dir, file), JSON.parse(read(project, "modules.json")));
        },
    ],
    [
        "a misspelt icon fails the export",
        () =>
            fails(
                "calender",
                "pen-icons/react-native/lucide/calender",
                'pen-icons/react-native/lucide/calender: the lucide pack has no icon "calender"',
            ),
    ],
    [
        "?url fails the export",
        () =>
            fails(
                "url",
                "pen-icons/svg/lucide/calendar?url",
                "pen-icons/svg/lucide/calendar?url: Metro has no URL for an SVG file",
            ),
    ],
    [
        "a seed edit: a new process, then a cleared cache",
        () =>
            checkSeedRestart("metro", (clear) =>
                exportApp(`checks/${clear ? "clear" : "kept"}`, clear),
            ),
    ],
]);
