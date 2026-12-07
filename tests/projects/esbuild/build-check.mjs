// Builds with pen-icons/esbuild, in copies of this project under checks/: mode B before resolution (an entry
// importing a generated file), a `?size=16&url` asset, the notice (unused imports, owned file, in-memory builds,
// names refused before anything is written) and stable asset names. Exits non-zero naming the failed check.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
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
const URL_ENTRY = 'import url from "pen-icons/svg/lucide/calendar?url";\nconsole.log(url);\n';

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
                    entryPoints: ["src/gen.jsx"],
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
            succeeded(
                await buildIn(dir, { target: "node", entryPoints: ["src/url.mjs"] }),
                "?size=16&url",
            );
            const { url } = runOutput(dir, "dist-node/url.js");
            ok(
                typeof url === "string" && url.endsWith(".svg"),
                `the url is not an .svg name: ${url}`,
            );
            const file = join(dir, "dist-node", url);
            ok(existsSync(file), `${url} is not in dist-node/`);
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
            succeeded(await buildIn(dir, { entryPoints: ["src/unused.mjs"] }), "unused import");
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
            const r = await buildIn(dir, { entryPoints: ["src/icon.mjs"] });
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
            succeeded(await buildIn(dir, { entryPoints: ["src/icon.mjs"] }), "with an icon");
            ok(exists(dir, "dist/pen-icons-NOTICE.md"), "no notice");
            succeeded(await buildIn(dir, { entryPoints: ["src/none.mjs"] }), "without icons");
            ok(
                !exists(dir, "dist/pen-icons-NOTICE.md"),
                "the notice survived a build without icons",
            );
        },
    ],
    [
        "write: false with outfile and format cjs: the ?url asset and the notice are output files; nothing is written",
        async () => {
            const dir = copy(shared, { "src/url.mjs": URL_ENTRY });
            const result = succeeded(
                await buildIn(dir, {
                    entryPoints: ["src/url.mjs"],
                    outdir: undefined,
                    outfile: "out/bundle.js",
                    format: "cjs",
                    write: false,
                }),
                "write: false",
            );
            const names = result.outputFiles.map((f) => f.path.slice(dir.length + 1));
            ok(
                names.some((n) => n.startsWith("out/") && n.endsWith(".svg")),
                `no SVG among ${names.join(", ")}`,
            );
            const notice = result.outputFiles.find(
                (f) => f.path === join(dir, "out/pen-icons-NOTICE.md"),
            );
            ok(notice !== undefined, `no notice among ${names.join(", ")}`);
            ok(notice.text.includes("## lucide"), "the notice has no lucide section");
            ok(!exists(dir, "out"), "the in-memory build wrote out/");
            // without an output path (esbuild's <stdout>): the notice is at the working folder
            const bare = succeeded(
                await buildIn(dir, {
                    entryPoints: ["src/url.mjs"],
                    outdir: undefined,
                    write: false,
                }),
                "write: false without an output path",
            );
            const bareNotice = bare.outputFiles.find(
                (f) => f.path === join(dir, "pen-icons-NOTICE.md"),
            );
            ok(bareNotice?.text.includes("## lucide") === true, "no notice without an output path");
            ok(!exists(dir, "pen-icons-NOTICE.md"), "the in-memory build wrote the notice");
        },
    ],
    [
        "names: an outfile, an entry, entry/chunk/asset names or an outExtension giving pen-icons-NOTICE.md are refused before anything is written",
        async () => {
            const dir = copy(shared, { "src/icon.mjs": ICON, "src/pen-icons-NOTICE.mjs": ICON });
            write(dir, "out/pen-icons-NOTICE.md", HAND_WRITTEN);
            const tries = [
                {
                    entryPoints: ["src/icon.mjs"],
                    outdir: undefined,
                    outfile: "out/pen-icons-NOTICE.md",
                },
                { entryPoints: ["src/pen-icons-NOTICE.mjs"], outdir: "out" },
                { entryPoints: { "pen-icons-NOTICE": "src/icon.mjs" }, outdir: "out" },
                { entryPoints: ["src/icon.mjs"], outdir: "out", entryNames: "pen-icons-NOTICE" },
                { entryPoints: ["src/icon.mjs"], outdir: "out", outExtension: { ".js": ".md" } },
                { entryPoints: ["src/icon.mjs"], outdir: "out", chunkNames: "pen-icons-NOTICE" },
                { entryPoints: ["src/icon.mjs"], outdir: "out", assetNames: "pen-icons-NOTICE" },
            ];
            for (const t of tries) {
                const r = await buildIn(dir, t);
                ok(r.error !== undefined, `${JSON.stringify(t)} built`);
                ok(r.error.includes("pen-icons-NOTICE.md"), `${JSON.stringify(t)}: ${r.error}`);
                ok(
                    read(dir, "out/pen-icons-NOTICE.md") === HAND_WRITTEN,
                    `${JSON.stringify(t)} replaced the file`,
                );
                ok(
                    readdirSync(join(dir, "out")).length === 1,
                    `${JSON.stringify(t)} wrote into out/`,
                );
            }
        },
    ],
    [
        "asset names without [hash]: a component import builds; a ?url import fails",
        async () => {
            const dir = copy(shared, { "src/icon.mjs": ICON, "src/url.mjs": URL_ENTRY });
            succeeded(
                await buildIn(dir, { entryPoints: ["src/icon.mjs"], assetNames: "[name]" }),
                "stable names, component",
            );
            const r = await buildIn(dir, { entryPoints: ["src/url.mjs"], assetNames: "[name]" });
            ok(r.error !== undefined, "a ?url import built with stable asset names");
            ok(r.error.includes("[hash]"), `the error does not ask for [hash]:\n${r.error}`);
        },
    ],
]);
