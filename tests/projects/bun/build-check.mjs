// Bun.build with pen-icons/bun, in copies of this project under checks/: mode B before resolution (an entry importing
// a generated file), a `?size=16&url` asset, the notice (unused imports, owned file, in-memory builds, an output
// named like it) and stable asset names. Run with node, it runs itself again under Bun. Exits non-zero naming the
// failed check.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

if (typeof Bun === "undefined") {
    const r = spawnSync("bun", [import.meta.filename, ...process.argv.slice(2)], {
        stdio: "inherit",
    });
    process.exit(r.status ?? 1);
}

const { default: penIcons } = await import("pen-icons/bun");
const {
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
    write,
} = await import("./check-common.mjs");

/** Bun.build of `entry` in `dir` (its working folder): `{ result }` or `{ error }` (the messages). */
async function build(dir, entry, opts = {}, plugin = {}) {
    const cwd = process.cwd();
    process.chdir(dir);
    try {
        const result = await Bun.build({
            entrypoints: [entry],
            outdir: "dist",
            target: "node",
            plugins: [penIcons(plugin)],
            ...opts,
        });
        if (!result.success) return { error: result.logs.map((l) => l.message).join("\n") };
        return { result };
    } catch (e) {
        return { error: [e?.message, ...(e?.errors ?? []).map((x) => x.message)].join("\n") };
    } finally {
        process.chdir(cwd);
    }
}
const succeeded = (r, what) => {
    ok(r.error === undefined, `${what}: the build failed:\n${r.error}`);
    return r.result;
};

const ICON = 'import Cal from "pen-icons/react/lucide/calendar";\nconsole.log(typeof Cal);\n';

await runChecks("bun", [
    [
        "mode B: an entry importing a generated file builds from a clean out.dir and renders",
        async () => {
            const dir = copy(
                { ...shared, out: OUT },
                {
                    "src/main.jsx":
                        'import { renderToStaticMarkup } from "react-dom/server";\nimport Cal from "../generated/react/lucide/calendar";\nconsole.log(JSON.stringify({ calendar: renderToStaticMarkup(<Cal />) }));\n',
                },
            );
            succeeded(
                await build(
                    dir,
                    "./src/main.jsx",
                    { jsx: { runtime: "automatic" } },
                    { generate: true },
                ),
                "mode B",
            );
            ok(exists(dir, "generated/react/lucide/calendar.tsx"), "generate wrote nothing");
            ok(!exists(dir, "pen-icons.d.ts"), "a production build wrote the declaration");
            const r = runOutput(dir, "dist/main.js");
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
            succeeded(await build(dir, "./src/url.mjs"), "?size=16&url");
            const { url } = runOutput(dir, "dist/url.js");
            ok(
                typeof url === "string" && url.endsWith(".svg"),
                `the url is not an .svg name: ${url}`,
            );
            const file = join(dir, "dist", url);
            ok(existsSync(file), `${url} is not in dist/`);
            ok(readFileSync(file, "utf8") === expected16, "the asset is not the 16 px one");
        },
    ],
    [
        "notice: a Tabler icon imported but never used is not in it; an unused ?url counts when Bun emits its SVG",
        async () => {
            const dir = copy(shared, {
                "src/unused.mjs":
                    'import Cal from "pen-icons/react/lucide/calendar";\nimport Heart from "pen-icons/react/tabler-filled/heart";\nimport ringUrl from "pen-icons/svg/custom/ring?url";\nconsole.log(typeof Cal);\n',
            });
            succeeded(await build(dir, "./src/unused.mjs"), "unused imports");
            const notice = read(dir, "dist/pen-icons-NOTICE.md");
            ok(notice.includes("## lucide"), "no lucide section");
            ok(
                !notice.includes("## tabler-filled"),
                "a tabler-filled section for an unused import",
            );
            const ringEmitted = readdirSync(join(dir, "dist")).some((f) =>
                f.startsWith("custom-ring"),
            );
            ok(
                notice.includes("## custom") === ringEmitted,
                ringEmitted
                    ? "Bun emitted the unused ring SVG, yet the notice has no custom section"
                    : "a custom section without the ring SVG",
            );
        },
    ],
    [
        "notice: a hand-written dist/pen-icons-NOTICE.md fails the build and survives; a build without icons removes ours",
        async () => {
            const dir = copy(shared, {
                "src/icon.mjs": ICON,
                "src/none.mjs": 'console.log("no icons");\n',
            });
            write(dir, "dist/pen-icons-NOTICE.md", HAND_WRITTEN);
            const r = await build(dir, "./src/icon.mjs");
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
            succeeded(await build(dir, "./src/icon.mjs"), "with an icon");
            ok(exists(dir, "dist/pen-icons-NOTICE.md"), "no notice");
            succeeded(await build(dir, "./src/none.mjs"), "without icons");
            ok(
                !exists(dir, "dist/pen-icons-NOTICE.md"),
                "the notice survived a build without icons",
            );
        },
    ],
    [
        "notice: an in-memory build has it among its outputs; names giving it are refused before anything is written",
        async () => {
            const dir = copy(shared, { "src/icon.mjs": ICON });
            const memory = succeeded(
                await build(dir, "./src/icon.mjs", { outdir: undefined }),
                "in memory",
            );
            const notice = memory.outputs.find((o) => o.path.endsWith("pen-icons-NOTICE.md"));
            ok(notice !== undefined, "no notice among the in-memory outputs");
            ok(
                (await notice.text()).includes("## lucide"),
                "the in-memory notice has no lucide section",
            );
            ok(!exists(dir, "dist"), "the in-memory build wrote dist/");
            // names giving the notice's are refused before Bun writes anything: a hand-written file there survives
            write(dir, "dist/pen-icons-NOTICE.md", HAND_WRITTEN);
            for (const naming of ["[dir]/pen-icons-NOTICE.md", { entry: "pen-icons-NOTICE.md" }]) {
                const r = await build(dir, "./src/icon.mjs", { naming });
                const what = JSON.stringify(naming);
                ok(r.error !== undefined, `${what}: an output named pen-icons-NOTICE.md built`);
                ok(r.error.includes("pen-icons-NOTICE.md"), `${what}: ${r.error}`);
                ok(
                    read(dir, "dist/pen-icons-NOTICE.md") === HAND_WRITTEN,
                    `${what}: the file changed`,
                );
            }
        },
    ],
    [
        "mode B: a failed generate fails the build also when another plugin resolves the entry point",
        async () => {
            const dir = copy(shared);
            const entry = {
                name: "virtual-entry",
                setup(b) {
                    b.onResolve({ filter: /^virtual:entry$/ }, () => ({
                        path: "entry",
                        namespace: "v",
                    }));
                    // no icon: nothing but mode B can fail this build
                    b.onLoad({ filter: /.*/, namespace: "v" }, () => ({
                        contents: 'console.log("no icons");\n',
                        loader: "js",
                    }));
                },
            };
            const cwd = process.cwd();
            process.chdir(dir);
            let error;
            try {
                const result = await Bun.build({
                    entrypoints: ["virtual:entry"],
                    outdir: "dist",
                    target: "node",
                    plugins: [entry, penIcons({ generate: true, config: "missing.config.ts" })],
                });
                if (!result.success) error = result.logs.map((l) => l.message).join("\n");
            } catch (e) {
                error = e?.message ?? String(e);
            } finally {
                process.chdir(cwd);
            }
            ok(error !== undefined, "the build succeeded after mode B failed");
            ok(
                error.includes("missing.config.ts"),
                `the error does not name the config:\n${error}`,
            );
        },
    ],
    [
        "notice: a ?url asset named without .svg (naming.asset) still counts",
        async () => {
            const dir = copy(shared, {
                "src/txt.mjs":
                    'import Cal from "pen-icons/react/lucide/calendar";\nimport heart from "pen-icons/svg/tabler-filled/heart?url";\nconsole.log(typeof Cal, heart);\n',
            });
            succeeded(
                await build(dir, "./src/txt.mjs", { naming: { asset: "[hash].txt" } }),
                "[hash].txt",
            );
            const notice = read(dir, "dist/pen-icons-NOTICE.md");
            ok(notice.includes("## lucide"), "no lucide section");
            ok(
                notice.includes("## tabler-filled"),
                "no tabler-filled section for the emitted heart",
            );
        },
    ],
    [
        "asset names without [hash]: a component import builds; a ?url import fails",
        async () => {
            const dir = copy(shared, {
                "src/icon.mjs": ICON,
                "src/url.mjs":
                    'import url from "pen-icons/svg/lucide/calendar?url";\nconsole.log(url);\n',
            });
            const naming = { naming: { asset: "[name].[ext]" } };
            succeeded(await build(dir, "./src/icon.mjs", naming), "stable names, component");
            const r = await build(dir, "./src/url.mjs", naming);
            ok(r.error !== undefined, "a ?url import built with stable asset names");
            ok(r.error.includes("[hash]"), `the error does not ask for [hash]:\n${r.error}`);
        },
    ],
]);
