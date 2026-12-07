// Builds with pen-icons/webpack or /rspack, in copies of this project under checks/: mode B before resolution, the
// notice and `?url` assets as owned files (a hand-written one survives a failed build, also in development; a build
// without icons removes our notice), asset names from a function, and unused imports' packs (left out of the notice
// unless their SVG is emitted). Exits non-zero naming the failed check.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import {
    buildNode,
    copy,
    errorsOf,
    exists,
    expected,
    make,
    compile,
    ok,
    OUT,
    PRINT_GENERATED,
    read,
    runChecks,
    runOutput,
    same,
    shared,
    write,
    HAND_WRITTEN,
} from "./check-lib.mjs";

const ICON_ONLY = 'import Cal from "pen-icons/react/lucide/calendar";\nconsole.log(typeof Cal);\n';
const NO_ICON = 'console.log("no icons");\n';

await runChecks([
    [
        "mode B: an entry importing a generated file builds from a clean out.dir and renders",
        async () => {
            const dir = copy({ ...shared, out: OUT }, { "src/gen.js": PRINT_GENERATED });
            const stats = await buildNode(dir, "./src/gen.js", { plugin: { generate: true } });
            ok(!stats.hasErrors(), `the build failed:\n${errorsOf(stats)}`);
            ok(exists(dir, "generated/react/lucide/calendar.tsx"), "generate wrote nothing");
            ok(!exists(dir, "pen-icons.d.ts"), "a production build wrote the declaration");
            const r = runOutput(dir);
            ok(same(r.calendar, expected.calendar), "the generated calendar renders other markup");
        },
    ],
    [
        "notice: a hand-written dist/pen-icons-NOTICE.md fails the build and survives",
        async () => {
            const dir = copy(shared, { "src/icon.js": ICON_ONLY });
            write(dir, "dist/pen-icons-NOTICE.md", HAND_WRITTEN);
            const stats = await compile(make({ root: dir, entry: "./src/icon.js", cache: false }));
            ok(stats.hasErrors(), "the build succeeded over a hand-written notice");
            ok(
                errorsOf(stats).includes("pen-icons-NOTICE.md"),
                `the error does not name the notice:\n${errorsOf(stats)}`,
            );
            ok(
                read(dir, "dist/pen-icons-NOTICE.md") === HAND_WRITTEN,
                "the hand-written notice changed",
            );
        },
    ],
    [
        "?url: a hand-written file at the asset's name fails the build and survives (production and development)",
        async () => {
            for (const mode of ["production", "development"]) {
                const dir = copy(shared, {
                    "src/url.js":
                        'import url from "pen-icons/svg/lucide/calendar?url";\nconsole.log(url);\n',
                });
                write(dir, "dist/lucide-calendar.svg", HAND_WRITTEN);
                const config = { root: dir, entry: "./src/url.js", cache: false, mode };
                const stats = await compile(
                    make({ ...config, assetModuleFilename: "[name][ext]" }),
                );
                ok(stats.hasErrors(), `${mode}: the build succeeded over a hand-written asset`);
                ok(
                    errorsOf(stats).includes("lucide-calendar.svg"),
                    `${mode}: the error does not name the asset:\n${errorsOf(stats)}`,
                );
                ok(
                    read(dir, "dist/lucide-calendar.svg") === HAND_WRITTEN,
                    `${mode}: the hand-written asset changed`,
                );
            }
        },
    ],
    [
        "?url: assetModuleFilename as a function names the asset; the url finds it",
        async () => {
            const dir = copy(shared, {
                "src/url.js":
                    'import url from "pen-icons/svg/lucide/calendar?url";\nconsole.log(JSON.stringify({ url }));\n',
            });
            const stats = await buildNode(dir, "./src/url.js", {
                assetModuleFilename: () => "svg/[hash][ext]",
            });
            ok(!stats.hasErrors(), `the build failed:\n${errorsOf(stats)}`);
            const { url } = runOutput(dir);
            ok(/^svg\/[0-9a-f]+\.svg$/.test(url), `the url is ${url}`);
            ok(exists(dir, `dist-node/${url}`), `${url} was not emitted`);
        },
    ],
    [
        "notice: an unused ?url import counts exactly when its SVG is emitted",
        async () => {
            const dir = copy(shared, {
                "src/unused-url.js":
                    'import Cal from "pen-icons/react/lucide/calendar";\nimport heart from "pen-icons/svg/tabler-filled/heart?url";\nconsole.log(typeof Cal);\n',
            });
            const stats = await compile(
                make({ root: dir, entry: "./src/unused-url.js", cache: false }),
            );
            ok(!stats.hasErrors(), `the build failed:\n${errorsOf(stats)}`);
            const svgs = readdirSync(join(dir, "dist"), { recursive: true }).filter((f) =>
                String(f).endsWith(".svg"),
            );
            const notice = read(dir, "dist/pen-icons-NOTICE.md");
            ok(
                notice.includes("## tabler-filled") === svgs.length > 0,
                svgs.length > 0
                    ? `the heart SVG was emitted (${svgs.join(", ")}) without a tabler-filled section`
                    : "a tabler-filled section without the heart SVG",
            );
        },
    ],
    [
        "notice: removing the last icon import and building into the same dist/ removes the notice",
        async () => {
            const dir = copy(shared, { "src/icon.js": ICON_ONLY });
            const config = { root: dir, entry: "./src/icon.js", cache: false };
            let stats = await compile(make(config));
            ok(!stats.hasErrors(), `the build failed:\n${errorsOf(stats)}`);
            ok(exists(dir, "dist/pen-icons-NOTICE.md"), "no notice after a build with an icon");
            write(dir, "src/icon.js", NO_ICON);
            stats = await compile(make(config));
            ok(!stats.hasErrors(), `the build without icons failed:\n${errorsOf(stats)}`);
            ok(
                !exists(dir, "dist/pen-icons-NOTICE.md"),
                "the notice survived a build without icons",
            );
        },
    ],
    [
        "notice: a Tabler icon imported but never used is not in it",
        async () => {
            const dir = copy(shared, {
                "src/unused.js":
                    'import Cal from "pen-icons/react/lucide/calendar";\nimport Heart from "pen-icons/react/tabler-filled/heart";\nconsole.log(typeof Cal);\n',
            });
            // with optimization.sideEffects off the module stays in the chunk, its drawing dropped as unused
            for (const optimization of [undefined, { sideEffects: false }]) {
                const what = optimization === undefined ? "default" : "sideEffects: false";
                const stats = await compile(
                    make({ root: dir, entry: "./src/unused.js", cache: false, optimization }),
                );
                ok(!stats.hasErrors(), `${what}: the build failed:\n${errorsOf(stats)}`);
                const notice = read(dir, "dist/pen-icons-NOTICE.md");
                ok(notice.includes("## lucide"), `${what}: no lucide section`);
                ok(
                    !notice.includes("## tabler-filled"),
                    `${what}: a tabler-filled section for an unused import`,
                );
            }
        },
    ],
]);
