// Builds with pen-icons/rollup, in copies of this project under checks/: mode B before resolution (an entry importing
// a generated file, automatic JSX), a `?size=16&url` asset, and the notice (unused imports, a hand-written file, a
// build without icons). Exits non-zero naming the failed check.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
    buildIn,
    copy,
    exists,
    expected,
    expected16,
    HAND_WRITTEN,
    ok,
    OUT,
    read,
    rmIn,
    runChecks,
    runOutput,
    same,
    shared,
    succeeded,
    write,
} from "./check-lib.mjs";

const ICON = 'import Cal from "pen-icons/react/lucide/calendar";\nconsole.log(typeof Cal);\n';

await runChecks([
    [
        "mode B: an entry importing a generated file builds from a clean out.dir and renders",
        async () => {
            const dir = copy(
                { ...shared, out: OUT },
                {
                    "src/gen.jsx":
                        'import { renderToStaticMarkup } from "react-dom/server";\nimport Cal from "../generated/react/lucide/calendar";\nconsole.log(JSON.stringify({ calendar: renderToStaticMarkup(<Cal />) }));\n',
                },
            );
            succeeded(
                await buildIn(dir, {
                    target: "node",
                    input: "src/gen.jsx",
                    plugin: { generate: true },
                }),
                "mode B",
            );
            ok(exists(dir, "generated/react/lucide/calendar.tsx"), "generate wrote nothing");
            ok(!exists(dir, "pen-icons.d.ts"), "a build wrote the declaration");
            const r = runOutput(dir, "dist-node/gen.js");
            ok(same(r.calendar, expected.calendar), "the generated calendar differs");
        },
    ],
    [
        "?size=16&url: an .svg file with the 16 px asset's bytes",
        async () => {
            const dir = copy(shared, {
                "src/url.mjs":
                    'import url from "pen-icons/svg/lucide/calendar?size=16&url";\nconsole.log(JSON.stringify({ url }));\n',
            });
            succeeded(await buildIn(dir, { target: "node", input: "src/url.mjs" }), "?size=16&url");
            const { url } = runOutput(dir, "dist-node/url.js");
            ok(
                typeof url === "string" && url.endsWith(".svg"),
                `the url is not an .svg name: ${url}`,
            );
            const file = fileURLToPath(url);
            ok(existsSync(file), `${url} does not exist`);
            ok(readFileSync(file, "utf8") === expected16, "the asset is not the 16 px one");
        },
    ],
    [
        "notice: a Tabler icon imported but never used is not in it",
        async () => {
            const dir = copy(shared, {
                "src/unused.mjs":
                    'import Cal from "pen-icons/react/lucide/calendar";\nimport Heart from "pen-icons/react/tabler-filled/heart";\nconsole.log(typeof Cal);\n',
            });
            succeeded(await buildIn(dir, { input: "src/unused.mjs" }), "unused import");
            const notice = read(dir, "dist/pen-icons-NOTICE.md");
            ok(notice.includes("## lucide"), "no lucide section");
            ok(
                !notice.includes("## tabler-filled"),
                "a tabler-filled section for an unused import",
            );
        },
    ],
    [
        "notice: a hand-written dist/pen-icons-NOTICE.md fails the build and survives; a build without icons removes ours",
        async () => {
            const dir = copy(shared, {
                "src/icon.mjs": ICON,
                "src/none.mjs": 'console.log("none");\n',
            });
            write(dir, "dist/pen-icons-NOTICE.md", HAND_WRITTEN);
            const r = await buildIn(dir, { input: "src/icon.mjs" });
            ok(r.error !== undefined, "the build succeeded over a hand-written notice");
            ok(
                r.error.includes("pen-icons-NOTICE.md"),
                `the error does not name the notice:\n${r.error}`,
            );
            ok(
                read(dir, "dist/pen-icons-NOTICE.md") === HAND_WRITTEN,
                "the hand-written notice changed",
            );
            rmIn(dir, "dist");
            succeeded(await buildIn(dir, { input: "src/icon.mjs" }), "with an icon");
            ok(exists(dir, "dist/pen-icons-NOTICE.md"), "no notice");
            succeeded(await buildIn(dir, { input: "src/none.mjs" }), "without icons");
            ok(
                !exists(dir, "dist/pen-icons-NOTICE.md"),
                "the notice survived a build without icons",
            );
        },
    ],
]);
