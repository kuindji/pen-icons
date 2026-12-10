// The Next project's checks (plan 2, Task 17), run by the harness in the prepared project: Turbopack and webpack
// builds of the shared cases, `next start` without the config, the notice and its records, the failures each bundler
// reports, the `next build ./apps/web` layout, and the dev servers' config-time work. Each build has its own distDir;
// a page template is copied to app/page.jsx before it, so the app tree holds only the imports that build serves.
import { spawn, spawnSync } from "node:child_process";
import {
    cpSync,
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import {
    CheckFailed,
    exists,
    expected,
    expected2,
    firstPath,
    LUCIDE_LICENCE,
    OUT,
    ok,
    project,
    read,
    RING,
    rmIn,
    runChecks,
    same,
    shared,
    TEXT_SVG,
    waitFor,
    write,
    writeConfig,
} from "./check-common.mjs";

const NEXT_BIN = join(project, "node_modules/next/dist/bin/next");
const CLI = join(project, "node_modules/pen-icons/dist/cli/bin.js");
const EXPECTED_URL = read(project, "expected-url.svg");
const LISTED = ["calendar", "calendar16", "calendarAnimated", "ring", "heart", "sameModule", "svg"];
const FULL = [...LISTED, "svg16"];
const QUERY_MESSAGE =
    "under Next with Turbopack, Pen Icons serves the icons listed in the config's icons without queries";
const STUB_MESSAGE =
    'pen-icons: "pen-icons/react/…" imports are drawn at build time by the Pen Icons bundler plugin';
const CONFIG = read(project, "pen-icons.config.ts");
const CALENDAR_PATH = firstPath(expected.calendar);

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const tail = (text, n = 60) => text.split("\n").slice(-n).join("\n");
const isReactCalendar = (id) => /pen-icons:react\/lucide\/calendar(?![\w/?-])/.test(id);

// ---- running Next ----

function nextEnv(env) {
    return { ...process.env, NEXT_TELEMETRY_DISABLED: "1", ...env };
}

/** `next <args>` to completion: `{ ok, output }`. */
function next(args, env = {}, cwd = project) {
    const r = spawnSync(process.execPath, [NEXT_BIN, ...args], {
        cwd,
        encoding: "utf8",
        timeout: 600_000,
        maxBuffer: 64 * 1024 * 1024,
        env: nextEnv(env),
    });
    return { ok: r.status === 0, output: `${r.stdout}\n${r.stderr}` };
}

/** The environment a build or server reads its distDir, Next config and Pen Icons options from. */
function piEnv({ dist, options, nextConfig, env = {} }) {
    return {
        ...(dist === undefined ? {} : { PI_DIST: dist }),
        ...(options === undefined ? {} : { PI_OPTIONS: JSON.stringify(options) }),
        ...(nextConfig === undefined ? {} : { PI_NEXT: JSON.stringify(nextConfig) }),
        ...env,
    };
}

/** `next build` (Turbopack, or webpack with `webpack: true`) into `dist`. */
function build(dist, { webpack = false, args = [], cwd = project, ...rest } = {}) {
    return next(
        ["build", ...(webpack ? ["--webpack"] : []), ...args],
        piEnv({ dist, ...rest }),
        cwd,
    );
}

function mustBuild(what, dist, opts) {
    const r = build(dist, opts);
    if (!r.ok) throw new CheckFailed(`${what} failed:\n${tail(r.output)}`);
    return r.output;
}

function mustFail(what, dist, opts, ...messages) {
    const r = build(dist, opts);
    ok(!r.ok, `${what} succeeded`);
    for (const m of messages)
        ok(r.output.includes(m), `${what} failed without ${JSON.stringify(m)}:\n${tail(r.output)}`);
    return r.output;
}

const freePort = () =>
    new Promise((resolve, reject) => {
        const s = createServer();
        s.on("error", reject);
        s.listen(0, () => {
            const { port } = s.address();
            s.close(() => resolve(port));
        });
    });

/** A long-running `next dev` or `next start`; `get(path)` fetches from it; `close()` stops its process group. */
async function serve(args, opts = {}) {
    const port = await freePort();
    const child = spawn(process.execPath, [NEXT_BIN, ...args, "-p", String(port)], {
        cwd: opts.cwd ?? project,
        env: nextEnv(piEnv(opts)),
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let exited = false;
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("exit", () => (exited = true));
    const server = {
        output: () => output,
        async get(path) {
            try {
                const r = await fetch(`http://localhost:${port}${path}`);
                return { status: r.status, text: await r.text() };
            } catch {
                return undefined;
            }
        },
        async close() {
            try {
                process.kill(-child.pid, "SIGTERM");
            } catch {}
            try {
                await waitFor("the server to stop", () => exited, 10_000);
            } catch {
                try {
                    process.kill(-child.pid, "SIGKILL");
                } catch {}
            }
        },
    };
    return server;
}

/** Runs `f(server)` once the server answers `path`, then stops it. */
async function withServer(args, opts, f, path = "/") {
    const s = await serve(args, opts);
    try {
        await waitFor(
            `next ${args[0]} to answer ${path}`,
            async () => (await s.get(path)) !== undefined,
            180_000,
        );
        return await f(s);
    } catch (e) {
        if (e instanceof CheckFailed) e.message += `\n--- server output ---\n${tail(s.output())}`;
        throw e;
    } finally {
        await s.close();
    }
}

/** The page at `path` once it answers 200 and `test(html)` holds (dev servers compile on request). */
async function pageWhen(s, path, what, test = () => true, ms = 120_000) {
    let last = "no answer";
    try {
        return await waitFor(
            what,
            async () => {
                const r = await s.get(path);
                if (r === undefined) return false;
                last = `${r.status}: ${tail(r.text, 5)}`;
                return r.status === 200 && test(r.text) ? r.text : false;
            },
            ms,
        );
    } catch (e) {
        if (e instanceof CheckFailed) e.message += ` (last answer ${last})`;
        throw e;
    }
}

// ---- the project's files ----

/** Writes page template `name` as app/page.jsx and, with `cases`, src/<cases>.mjs as app/cases.mjs. */
function usePage(name, cases) {
    write(project, "app/page.jsx", read(project, `page.${name}.tmpl.jsx`));
    if (cases !== undefined) write(project, "app/cases.mjs", read(project, `src/${cases}.mjs`));
}
const pageSource = (source) => write(project, "app/page.jsx", source);

const LUCIDE_PAGE = `import Cal from "pen-icons/react/lucide/calendar";
import { LucideCalendar } from "pen-icons/react";
export default function Page() {
    return (
        <main>
            <div data-case="calendar"><Cal /></div>
            <div data-case="barrel"><LucideCalendar /></div>
        </main>
    );
}
`;

/** Runs `f` with `config` (or the shared config) and `files` written; restores the shared config and removes them. */
async function scenario({ config, configName = "pen-icons.config.ts", files = {} }, f) {
    if (config !== undefined) {
        if (configName !== "pen-icons.config.ts") rmIn(project, "pen-icons.config.ts");
        writeConfig(project, config, configName);
    }
    for (const [name, content] of Object.entries(files)) write(project, name, content);
    try {
        return await f();
    } finally {
        for (const name of [
            "pen-icons.config.json",
            "pen-icons.d.ts",
            "generated",
            ...Object.keys(files),
        ])
            rmIn(project, name);
        write(project, "pen-icons.config.ts", CONFIG);
    }
}

function filesUnder(dir, rel = "") {
    const out = [];
    for (const name of readdirSync(join(dir, rel)).sort()) {
        const path = rel === "" ? name : `${rel}/${name}`;
        if (statSync(join(dir, path)).isDirectory()) out.push(...filesUnder(dir, path));
        else out.push(path);
    }
    return out;
}

/** The text of every script under `dir`. */
const scriptsUnder = (dir) =>
    filesUnder(dir)
        .filter((f) => /\.(m|c)?js$/.test(f))
        .map((f) => readFileSync(join(dir, f), "utf8"));

/** A file's or folder's names and bytes ("absent" when missing). */
function snapshot(rel) {
    const path = join(project, rel);
    if (!existsSync(path)) return "absent";
    if (statSync(path).isFile()) return readFileSync(path, "utf8");
    return filesUnder(path)
        .map((f) => `${f}\n${readFileSync(join(path, f), "utf8")}`)
        .join("\n\0");
}

const noticeOf = (dist, base = project) => {
    const path = join(base, dist, "static", "pen-icons-NOTICE.md");
    return existsSync(path) ? readFileSync(path, "utf8") : undefined;
};

function noticeHas(dist, packs, base = project) {
    const text = noticeOf(dist, base);
    ok(text !== undefined, `${dist}/static/pen-icons-NOTICE.md is missing`);
    const sections = text
        .split("\n")
        .filter((l) => l.startsWith("## "))
        .map((l) => l.slice(3));
    ok(
        JSON.stringify(sections) === JSON.stringify(packs),
        `the notice in ${dist} has the sections ${sections.join(", ")}, not ${packs.join(", ")}`,
    );
}

/** The record folders `pen-icons/next` left in a cache folder. */
const recordFolders = (cacheDir) =>
    existsSync(cacheDir) ? readdirSync(cacheDir).filter((n) => n.startsWith("next-notice-")) : [];

// ---- a build's results ----

/** The cases a prerendered page shows: each `data-case` div's inner HTML; the image's `src` as `url`. */
function casesOf(html) {
    const out = {};
    for (const m of html.matchAll(/<div data-case="([^"]+)">(.*?)<\/div>/gs))
        out[m[1]] = m[1] === "sameModule" ? m[2] === "true" : m[2];
    const img = /<img data-case="url" src="([^"]+)"/.exec(html);
    if (img !== null) out.url = img[1];
    return out;
}

function checkCases(html, keys, what, want = expected) {
    const got = casesOf(html);
    for (const key of keys) {
        ok(key in got, `${what}: the page has no ${key} case`);
        ok(same(got[key], want[key]), `${what}: ${key} differs from the icon server's`);
    }
    return got;
}

const htmlOf = (dist, base = project) =>
    readFileSync(join(base, dist, "server/app/index.html"), "utf8");

/** checkOutput's rules for a Next webpack build: the server chunks, the build's module list, the notice. */
function checkWebpackOutput(dist) {
    const server = scriptsUnder(join(project, dist, "server"));
    ok(
        server.some((t) => t.includes(LUCIDE_LICENCE)),
        `${dist}: no lucide licence comment in the server chunks`,
    );
    const property = new RegExp(`\\bd\\s*:\\s*(["'\`])${escapeRegExp(CALENDAR_PATH)}\\1`);
    ok(
        server.some((t) => property.test(t)),
        `${dist}: the calendar's path is not in the server chunks`,
    );
    const modules = JSON.parse(read(project, `pi-modules/${dist}-server.json`));
    const calendars = modules.filter(isReactCalendar);
    ok(
        calendars.length === 1,
        `${dist}: the server compiler lists ${calendars.length} React calendar modules: ${calendars.join(", ")}`,
    );
    noticeHas(dist, ["lucide", "tabler-filled", "custom"]);
}

/** `next start` on a webpack build: the page's image (imported only by the Server Component) is the asset. */
async function checkAsset(dist, nextConfig, base = "", options = undefined) {
    await withServer(
        ["start"],
        { dist, nextConfig, options },
        async (s) => {
            const page = await pageWhen(s, base === "" ? "/" : base, "the page");
            const src = casesOf(page).url;
            ok(src !== undefined, `${dist}: the page has no image`);
            ok(src.startsWith(`${base}/_next/static/media/`), `${dist}: the image is at ${src}`);
            const r = await s.get(src);
            ok(r?.status === 200, `${dist}: ${src} answered ${r?.status}`);
            ok(r.text === EXPECTED_URL, `${dist}: ${src} is not the licensed asset`);
        },
        base === "" ? "/" : base,
    );
}

// ---- the checks ----

const turbopackBuild = async () => {
    usePage("turbopack", "cases-listed-raw");
    mustBuild("next build (Turbopack)", ".next-turbo");
    checkCases(htmlOf(".next-turbo"), LISTED, "Turbopack");
    ok(
        scriptsUnder(join(project, ".next-turbo/server")).some((t) => t.includes(LUCIDE_LICENCE)),
        "no lucide licence comment in Turbopack's server output",
    );
};

const turbopackFailures = async () => {
    usePage("unlisted");
    mustFail("Turbopack with an unlisted icon", ".next-unlisted", {}, STUB_MESSAGE);
    for (const query of ["url", "width=16"]) {
        const spec = `pen-icons/svg/lucide/calendar?${query}`;
        pageSource(
            `import s from "${spec}";\nexport default function Page() {\n    return <p>{String(s)}</p>;\n}\n`,
        );
        mustFail(`Turbopack importing ${spec}`, ".next-query", {}, `${spec}: ${QUERY_MESSAGE}`);
    }
};

const turbopackCacheDir = async () => {
    const options = { cacheDir: ".pen-cache" };
    usePage("turbopack", "cases-listed-raw");
    mustBuild("Turbopack with cacheDir", ".next-cachedir", { options });
    checkCases(htmlOf(".next-cachedir"), LISTED, "Turbopack with cacheDir");
    ok(
        readdirSync(join(project, ".pen-cache")).some((n) => n.endsWith(".mjs")),
        "nothing was written into the cacheDir",
    );
    pageSource(
        'import s from "pen-icons/svg/lucide/calendar?url";\nexport default function Page() {\n    return <p>{s}</p>;\n}\n',
    );
    mustFail(
        "Turbopack with cacheDir importing ?url",
        ".next-cachedir",
        { options },
        QUERY_MESSAGE,
    );
};

const webpackBuild = async () => {
    usePage("webpack", "cases-raw");
    await scenario({ config: { ...shared, out: OUT } }, async () => {
        const dist = ".next-webpack";
        const output = mustBuild("next build --webpack", dist, {
            webpack: true,
            options: { generate: true },
        });
        const runs = output.split("\n").filter((l) => l.includes("Pen Icons: generated")).length;
        ok(runs === 1, `mode B ran ${runs} times in a build with webpack's build worker`);
        checkCases(htmlOf(dist), FULL, "webpack");
        checkWebpackOutput(dist);
        ok(
            read(project, "pi-user-hook.txt") === join(project, dist),
            "the user's own hook did not run",
        );
        ok(
            recordFolders(join(project, "node_modules/.cache/pen-icons")).length === 0,
            "a record folder was left",
        );
        // next start loads the config without Pen Icons: it works without the Pen Icons config and writes nothing
        const generated = snapshot("generated");
        ok(generated !== "absent", "mode B wrote nothing");
        renameSync(join(project, "pen-icons.config.ts"), join(project, "config.away"));
        try {
            // with the build's own options: next start does no Pen Icons work whatever they are
            await checkAsset(dist, undefined, "", { generate: true });
        } finally {
            renameSync(join(project, "config.away"), join(project, "pen-icons.config.ts"));
        }
        ok(snapshot("generated") === generated, "next start changed out.dir");
        ok(snapshot("pen-icons.d.ts") === "absent", "a declaration was written");
    });
};

const basePath = async () => {
    usePage("webpack", "cases-raw");
    const nextConfig = { basePath: "/docs" };
    mustBuild("next build --webpack with basePath", ".next-docs", { webpack: true, nextConfig });
    await checkAsset(".next-docs", nextConfig, "/docs");
};

const noticeRecords = async () => {
    usePage("notice");
    write(project, "app/heart-loader.jsx", read(project, "heart-loader.tmpl.jsx"));
    const cacheDir = join(project, "node_modules/.cache/pen-icons");
    try {
        mustBuild("next build --webpack (notice)", ".next-notice", {
            webpack: true,
            env: { PEN_ICONS_KEEP_RECORDS: "1" },
        });
        noticeHas(".next-notice", ["lucide", "tabler-filled", "custom"]);
        const [folder, ...more] = recordFolders(cacheDir);
        ok(folder !== undefined && more.length === 0, `record folders: ${recordFolders(cacheDir)}`);
        const records = Object.fromEntries(
            readdirSync(join(cacheDir, folder)).map((n) => [
                n,
                JSON.parse(readFileSync(join(cacheDir, folder, n), "utf8")).packs,
            ]),
        );
        ok(
            records["client.json"]?.includes("tabler-filled"),
            `the client's record: ${JSON.stringify(records)}`,
        );
        ok(
            records["server.json"]?.includes("lucide"),
            `the server's record: ${JSON.stringify(records)}`,
        );
        for (const [name, packs] of Object.entries(records))
            if (name !== "client.json")
                ok(
                    !packs.includes("tabler-filled"),
                    `${name} has tabler-filled: ${JSON.stringify(records)}`,
                );
        rmSync(join(cacheDir, folder), { recursive: true });
    } finally {
        rmIn(project, "app/heart-loader.jsx");
    }
};

const noticeLifecycle = async () => {
    const dist = ".next-life";
    const opts = { webpack: true, nextConfig: { cleanDistDir: false } };
    const mine = [
        join("node_modules/.cache/pen-icons", "mine.txt"),
        join(dist, "cache", "mine.txt"),
    ];
    for (const f of mine) write(project, f, "my own file\n");
    pageSource(LUCIDE_PAGE);
    mustBuild("a webpack build", dist, opts);
    noticeHas(dist, ["lucide"]);
    const notice = noticeOf(dist);
    // fails in webpack's compilation, before Next's hook and its type checking
    pageSource(
        'import x from "./missing-module";\nexport default function Page() {\n    return <p>{x}</p>;\n}\n',
    );
    mustFail("a webpack build importing a missing module", dist, opts, "missing-module");
    ok(noticeOf(dist) === notice, "a failed build changed the notice");
    ok(
        recordFolders(join(project, "node_modules/.cache/pen-icons")).length === 0,
        "a failed build left a notice record",
    );
    pageSource("export default function Page() {\n    return <p>no icons</p>;\n}\n");
    mustBuild("a webpack build without icons", dist, opts);
    ok(noticeOf(dist) === undefined, "a build without icons left the notice");
    for (const f of mine) ok(read(project, f) === "my own file\n", `${f} did not survive`);
};

const staticExport = async () => {
    pageSource(LUCIDE_PAGE);
    mustBuild("a static export", "build", { webpack: true, nextConfig: { output: "export" } });
    ok(
        exists(project, "build/_next/static/pen-icons-NOTICE.md"),
        `the export has no notice: ${filesUnder(join(project, "build")).filter((f) => f.includes("NOTICE"))}`,
    );
};

const brokenIcons = async () => {
    const config = { ...shared, icons: { ...shared.icons, custom: ["ring", "bell-broken"] } };
    await scenario({ config, files: { "custom/bell-broken.svg": TEXT_SVG } }, async () => {
        // webpack draws only what is imported: an unlisted icon renders, and a broken listed one imported nowhere
        // (no barrel either) does not fail the build
        usePage("unlisted");
        mustBuild(
            "webpack with an unlisted icon and a broken one listed",
            ".next-unlisted-webpack",
            {
                webpack: true,
            },
        );
        ok(
            casesOf(htmlOf(".next-unlisted-webpack")).bell?.includes("<svg") === true,
            "webpack did not render the unlisted icon",
        );
        mustFail(
            "Turbopack with a broken icon listed",
            ".next-broken",
            {},
            "custom/bell-broken.svg",
        );
        await devStartsDespite(
            "a broken icon",
            "custom/bell-broken.svg",
            pageUsing('import Bell from "pen-icons/react/custom/bell-broken";', "<Bell />"),
        );
    });
};

/** `next dev` (Turbopack) with a problem in the config: it prints `message`, and a Lucide-only page renders. */
async function devStartsDespite(what, message, broken) {
    pageSource(LUCIDE_PAGE);
    await withServer(["dev"], { dist: ".next-dev-broken" }, async (s) => {
        const html = await pageWhen(s, "/", `the page with ${what}`, (h) =>
            h.includes(CALENDAR_PATH),
        );
        const got = casesOf(html);
        ok(same(got.calendar, expected.calendar), `with ${what}: the calendar differs`);
        ok(same(got.barrel, expected.calendar), `with ${what}: the barrel's calendar differs`);
        ok(
            s.output().includes(message),
            `with ${what}: next dev did not print ${JSON.stringify(message)}`,
        );
        // a page using the failing icon fails with its message; the healthy page then renders again
        pageSource(broken);
        await waitFor(
            `with ${what}: a page using the failing icon to fail`,
            async () => {
                const r = await s.get("/");
                return r !== undefined && r.status === 500 && r.text.includes(message);
            },
            60_000,
        );
        pageSource(LUCIDE_PAGE);
        await pageWhen(s, "/", `with ${what}: the healthy page again`, (h) =>
            h.includes(CALENDAR_PATH),
        );
    });
}

/** A page with `importLine` rendering `element`. */
const pageUsing = (importLine, element) =>
    `${importLine}\nexport default function Page() {\n    return <div>${element}</div>;\n}\n`;

const devMissingPack = async () => {
    const config = { ...shared, icons: { ...shared.icons, tabler: ["home"] } };
    const tabler = join(project, "node_modules/@tabler");
    await scenario({ config }, async () => {
        renameSync(tabler, join(project, "node_modules/.tabler-away"));
        try {
            await devStartsDespite(
                "@tabler/icons missing",
                "@tabler/icons",
                pageUsing('import Home from "pen-icons/react/tabler/home";', "<Home />"),
            );
        } finally {
            renameSync(join(project, "node_modules/.tabler-away"), tabler);
        }
    });
};

const devCollision = async () => {
    const config = { ...shared, icons: { ...shared.icons, custom: ["ring", "a-b", "a_b"] } };
    await scenario({ config, files: { "custom/a-b.svg": RING, "custom/a_b.svg": RING } }, () =>
        devStartsDespite(
            "two icons named CustomAB",
            "collides",
            pageUsing('import { CustomAB } from "pen-icons/react";', "<CustomAB />"),
        ),
    );
};

const devTurbopackDeclaration = async () => {
    await scenario({ config: shared }, async () => {
        pageSource(LUCIDE_PAGE);
        const opts = { dist: ".next-dev-decl" };
        await withServer(["dev"], opts, async (s) => {
            await pageWhen(s, "/", "the page", (h) => h.includes(CALENDAR_PATH));
            const declaration = read(project, "pen-icons.d.ts");
            ok(
                declaration.includes("LucideCalendar") && !declaration.includes("LucideBell"),
                `the declaration at start:\n${declaration}`,
            );
            writeConfig(project, {
                ...shared,
                icons: { ...shared.icons, lucide: ["calendar", "bell"] },
            });
            await waitFor("the declaration to list LucideBell", () =>
                read(project, "pen-icons.d.ts").includes("LucideBell"),
            );
            // the running server keeps the aliases it started with
            pageSource(
                'import Bell from "pen-icons/react/lucide/bell";\nexport default function Page() {\n    return <div data-case="bell"><Bell /></div>;\n}\n',
            );
            await waitFor(
                "the new import to fail",
                async () => (await s.get("/"))?.status === 500,
                60_000,
            );
        });
        await withServer(["dev"], opts, async (s) => {
            await pageWhen(
                s,
                "/",
                "the new icon after a restart",
                (h) => casesOf(h).bell?.includes("<svg") === true,
            );
        });
    });
};

/** The number of lines in `text` holding `part`. */
const linesWith = (text, part) => text.split("\n").filter((l) => l.includes(part)).length;

const devWebpackGenerate = async () => {
    const config = { ...shared, out: OUT };
    await scenario({ config, configName: "pen-icons.config.json" }, async () => {
        pageSource(
            'import Cal from "../generated/react/lucide/calendar";\nexport default function Page() {\n    return <div data-case="calendar"><Cal /></div>;\n}\n',
        );
        await withServer(
            ["dev", "--webpack"],
            { dist: ".next-dev-gen", options: { generate: true } },
            async (s) => {
                const shows = (want) => (h) => same(casesOf(h).calendar, want.calendar);
                await pageWhen(s, "/", "the generated calendar", shows(expected));
                ok(
                    linesWith(s.output(), "Pen Icons: generated") === 1,
                    "mode B did not run once at start",
                );
                writeConfig(project, { ...config, seed: "projects-2" }, "pen-icons.config.json");
                await pageWhen(s, "/", "the regenerated calendar", shows(expected2));
                await new Promise((r) => setTimeout(r, 1500));
                const runs = linesWith(s.output(), "Pen Icons: generated");
                ok(runs === 2, `a seed edit ran mode B ${runs - 1} times`);
                // a pen-icons.config.ts takes over from the JSON file
                writeConfig(project, config);
                await pageWhen(s, "/", "the calendar of the new config file", shows(expected));
            },
        );
    });
};

const devWebpackCheck = async () => {
    const config = { ...shared, out: OUT };
    await scenario({ config }, async () => {
        const r = spawnSync(process.execPath, [CLI, "generate"], {
            cwd: project,
            encoding: "utf8",
        });
        ok(r.status === 0, `pen-icons generate failed:\n${r.stdout}${r.stderr}`);
        // out.dir and the declaration go stale
        writeConfig(project, {
            ...config,
            seed: "projects-2",
            icons: { ...config.icons, lucide: ["calendar", "bell"] },
        });
        const before = [snapshot("generated"), snapshot("pen-icons.d.ts")];
        pageSource(LUCIDE_PAGE);
        const drift = "generated files are out of date";
        await withServer(
            ["dev", "--webpack"],
            { dist: ".next-dev-check", options: { generate: "check" } },
            async (s) => {
                await pageWhen(s, "/", "the page", (h) => h.includes("<svg"));
                const atStart = linesWith(s.output(), drift);
                ok(atStart === 1, `the drift message was printed ${atStart} times at start`);
                for (const path of ["pen-icons.d.ts", "generated/react/lucide/calendar.tsx"])
                    ok(s.output().includes(`differs: ${path}`), `the drift message misses ${path}`);
                writeConfig(project, { ...config, seed: "projects-3" });
                await waitFor(
                    "the drift message after an edit",
                    () => linesWith(s.output(), drift) === 2,
                );
                ok((await s.get("/"))?.status === 200, "the page stopped answering");
            },
        );
        ok(snapshot("generated") === before[0], "generate: check changed out.dir");
        ok(snapshot("pen-icons.d.ts") === before[1], "generate: check changed the declaration");
    });
};

const workspaceLayout = async () => {
    // a workspace whose root has its own config; Next builds ./apps/web from the root
    const ws = join(project, "checks/ws");
    const web = join(ws, "apps/web");
    rmSync(ws, { recursive: true, force: true });
    mkdirSync(join(web, "app"), { recursive: true });
    cpSync(join(project, "custom"), join(ws, "custom"), { recursive: true });
    writeConfig(ws, { ...shared, seed: "workspace", out: OUT });
    writeConfig(web, { seed: "web", icons: { lucide: ["calendar"] } });
    cpSync(join(project, "next.config.mjs"), join(web, "next.config.mjs"));
    cpSync(join(project, "app/layout.jsx"), join(web, "app/layout.jsx"));
    write(
        web,
        "app/page.jsx",
        `import Gen from "../../../generated/react/lucide/calendar";
import Cal from "pen-icons/react/lucide/calendar";
import Ring from "pen-icons/react/custom/ring";
export default function Page() {
    return (
        <main>
            <div data-case="generated"><Gen /></div>
            <div data-case="imported"><Cal /></div>
            <div data-case="ring"><Ring /></div>
        </main>
    );
}
`,
    );
    const env = { PEN_ICONS_KEEP_RECORDS: "1" };
    const out = build(undefined, {
        webpack: true,
        args: ["./apps/web"],
        cwd: ws,
        options: { generate: true },
        env,
    });
    ok(out.ok, `next build --webpack ./apps/web failed:\n${tail(out.output)}`);
    const got = casesOf(htmlOf(".next", web));
    ok(
        got.generated !== undefined && same(got.generated, got.imported),
        "the generated and imported calendars differ",
    );
    ok(!same(got.imported, expected.calendar), "the imported calendar has the shared seed");
    noticeHas(".next", ["lucide", "custom"], web);
    ok(
        recordFolders(join(web, "node_modules/.cache/pen-icons")).length === 1,
        "no record folder under apps/web",
    );
    // Turbopack resolves its aliases from apps/web
    const imported = got.imported;
    write(
        web,
        "app/page.jsx",
        'import Cal from "pen-icons/react/lucide/calendar";\nexport default function Page() {\n    return <div data-case="imported"><Cal /></div>;\n}\n',
    );
    const turbo = build(".next-turbo", { args: ["./apps/web"], cwd: ws });
    ok(turbo.ok, `next build ./apps/web (Turbopack) failed:\n${tail(turbo.output)}`);
    ok(
        same(casesOf(htmlOf(".next-turbo", web)).imported, imported),
        "Turbopack's calendar differs from webpack's",
    );
    rmSync(ws, { recursive: true, force: true });
};

await runChecks("next", [
    ["turbopack build", turbopackBuild],
    ["turbopack failures", turbopackFailures],
    ["turbopack cacheDir", turbopackCacheDir],
    ["webpack build", webpackBuild],
    ["basePath", basePath],
    ["notice records", noticeRecords],
    ["notice lifecycle", noticeLifecycle],
    ["static export", staticExport],
    ["broken icons", brokenIcons],
    ["dev missing pack", devMissingPack],
    ["dev collision", devCollision],
    ["dev turbopack declaration", devTurbopackDeclaration],
    ["dev webpack generate", devWebpackGenerate],
    ["dev webpack check", devWebpackCheck],
    ["workspace layout", workspaceLayout],
]);
