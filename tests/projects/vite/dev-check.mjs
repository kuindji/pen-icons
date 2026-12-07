// Vite's dev server (and builds that keep their output folder) with pen-icons/vite, in copies of this project under
// dev/: the declaration file, live redraws, failures that recover, mode B, the notice, and `vite build --watch`
// settling. Exits non-zero naming the failed check.
import {
    cpSync,
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    unlinkSync,
    writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createJiti } from "jiti";
import penIcons from "pen-icons/vite";
import { build, createServer, version } from "vite";

const major = Number(version.split(".")[0]);
const project = process.cwd();
const expected = JSON.parse(readFileSync("expected.json", "utf8"));
const expected2 = JSON.parse(readFileSync("expected-seed2.json", "utf8"));
const expectedUrl = readFileSync("expected-url.svg", "utf8");
const shared = await createJiti(import.meta.url).import("./pen-icons.config.ts", { default: true });
const RING = readFileSync("custom/ring.svg", "utf8");
const RING_EDITED = RING.replace(
    "M12 7a5 5 0 1 1 0 10a5 5 0 1 1 0-10Z",
    "M12 8a4 4 0 1 1 0 8a4 4 0 1 1 0-8Z",
);
const STAR =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 2l3 7h7l-6 5 2 8-6-4-6 4 2-8-6-5h7z" fill="none" stroke="#000" stroke-width="2"/></svg>\n';
const TEXT_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><text x="2" y="20">A</text></svg>\n';
// generated components use the automatic JSX runtime
const JSX =
    major >= 8 ? { oxc: { jsx: { runtime: "automatic" } } } : { esbuild: { jsx: "automatic" } };
const OUT = { dir: "./generated", targets: ["react"] };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CheckFailed extends Error {}
const ok = (condition, what) => {
    if (!condition) throw new CheckFailed(what);
};

async function waitFor(what, f, ms = 10000) {
    const start = Date.now();
    for (;;) {
        const v = await f();
        if (v) return v;
        if (Date.now() - start > ms) throw new CheckFailed(`timed out waiting for ${what}`);
        await sleep(50);
    }
}

/** Each distinct `pi…` id (and its references), in order of first appearance, as `id0`, `id1`, … */
function normalizeIds(html) {
    const ids = new Map();
    return html.replace(/(?<=["#])pi[A-Za-z0-9_]+/g, (id) => {
        if (!ids.has(id)) ids.set(id, `id${ids.size}`);
        return ids.get(id);
    });
}
const norm = (v) => (typeof v === "string" ? normalizeIds(v) : v);

let copies = 0;
/** A fresh copy of the project's sources under dev/ (node_modules is found one level up). */
function copy(config, files = {}) {
    const dir = join(project, "dev", `c${++copies}`);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    for (const name of ["index.html", "src", "custom"])
        cpSync(join(project, name), join(dir, name), { recursive: true });
    rmSync(join(dir, "src/cases.test.mjs"), { force: true });
    if (config !== undefined) writeConfig(dir, config);
    for (const [name, content] of Object.entries(files)) write(dir, name, content);
    return dir;
}

function write(dir, name, content) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), content);
}

const configText = (config) => `export default ${JSON.stringify(config, null, 4)};\n`;
const writeConfig = (dir, config, name = "pen-icons.config.ts") =>
    write(dir, name, name.endsWith(".json") ? JSON.stringify(config) : configText(config));

/** Relative paths of every file under `dir`, but those under the `skip` folders. */
function listing(dir, skip = ["dist"], rel = "") {
    const out = [];
    for (const name of readdirSync(join(dir, rel))) {
        const path = rel === "" ? name : `${rel}/${name}`;
        if (skip.includes(path)) continue;
        if (statSync(join(dir, path)).isDirectory()) out.push(...listing(dir, skip, path));
        else out.push(path);
    }
    return out.sort();
}

const read = (dir, name) => readFileSync(join(dir, name), "utf8");

/** A dev server on `dir` (not yet listening), logging into `logs`. */
async function serve(dir, options = {}, extra = {}, plugin = penIcons(options)) {
    const logs = [];
    const push = (msg) => logs.push(String(msg));
    const customLogger = {
        info: push,
        warn: push,
        warnOnce: push,
        error: push,
        clearScreen() {},
        hasErrorLogged: () => false,
        hasWarned: false,
    };
    const server = await createServer({
        root: dir,
        configFile: false,
        customLogger,
        plugins: [plugin],
        server: { port: 0, strictPort: false },
        optimizeDeps: { noDiscovery: true, include: [] },
        appType: "custom",
        ...extra,
    });
    return { server, logs };
}

const port = (server) => server.httpServer.address().port;

/** A WebSocket client of the dev server's HMR channel, collecting its messages. */
async function wsClient(server) {
    const messages = [];
    const ws = new WebSocket(
        `ws://localhost:${port(server)}/?token=${server.config.webSocketToken}`,
        "vite-hmr",
    );
    ws.onmessage = (e) => messages.push(JSON.parse(String(e.data)));
    await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = reject;
    });
    return { messages, close: () => ws.close() };
}

const errors = (messages) => messages.filter((m) => m.type === "error").map((m) => m.err.message);

/** `results()` of `/src/cases.mjs` (or `path`) through ssrLoadModule. */
async function results(server, path = "/src/cases.mjs") {
    return (await server.ssrLoadModule(path)).results();
}

/** The keys of `want` whose values differ in `got`, ids normalized. */
function differing(got, want) {
    return Object.keys(want).filter((k) => norm(got[k]) !== norm(want[k]));
}

/**
 * The results of a server just started, once they equal `want` (else fails naming the keys after 10 s). macOS can
 * deliver the change events of files the check wrote before the start late: Vite then invalidates the modules
 * watching them while the first load is still running, and that load can hold two instances of one icon.
 */
async function startResults(server, want, what) {
    let last = [];
    try {
        return await waitFor(
            what,
            async () => {
                const r = await results(server);
                last = differing(r, want);
                return last.length === 0 ? r : undefined;
            },
            10000,
        );
    } catch {
        throw new CheckFailed(`${what}: ${last.join(", ")}`);
    }
}

async function fetchText(server, path) {
    const r = await fetch(`http://localhost:${port(server)}${path}`);
    return { status: r.status, body: await r.text() };
}

const GEN_ENTRY =
    'import { createElement } from "react";\nimport { renderToStaticMarkup } from "react-dom/server";\nimport Cal from "../generated/react/lucide/calendar";\nexport const html = () => renderToStaticMarkup(createElement(Cal));\n';

async function withServer(s, f) {
    try {
        return await f(s.server, s.logs);
    } finally {
        await s.server.close();
    }
}

const checks = [
    [
        "1: server start writes the declaration; a build leaves it alone and writes nothing outside dist",
        async () => {
            const dir = copy(shared);
            await withServer(await serve(dir), async () => {
                await waitFor("pen-icons.d.ts", () => existsSync(join(dir, "pen-icons.d.ts")));
                ok(
                    read(dir, "pen-icons.d.ts").includes("LucideCalendar"),
                    "no LucideCalendar in pen-icons.d.ts",
                );
            });
            const before = listing(dir);
            const declaration = read(dir, "pen-icons.d.ts");
            await build({
                root: dir,
                configFile: false,
                logLevel: "silent",
                plugins: [penIcons()],
            });
            ok(read(dir, "pen-icons.d.ts") === declaration, "the build changed pen-icons.d.ts");
            const after = listing(dir);
            ok(
                JSON.stringify(after) === JSON.stringify(before),
                `the build wrote outside dist: ${after.filter((f) => !before.includes(f)).join(", ")}`,
            );
        },
    ],
    [
        "2: ssrLoadModule serves the expected results; the url is a data URL of the licensed SVG",
        async () => {
            const dir = copy(shared);
            await withServer(await serve(dir), async (server) => {
                const r = await results(server);
                const diff = differing(r, expected);
                ok(diff.length === 0, `results differ: ${diff.join(", ")}`);
                const prefix = "data:image/svg+xml,";
                ok(
                    String(r.url).startsWith(prefix),
                    `url is not an SVG data URL: ${String(r.url).slice(0, 60)}`,
                );
                ok(
                    decodeURIComponent(r.url.slice(prefix.length)) === expectedUrl,
                    "the data URL's SVG differs",
                );
            });
        },
    ],
    [
        "3: a seed edit reloads and redraws; the declaration follows icons",
        async () => {
            const dir = copy(shared);
            await withServer(await serve(dir), async (server) => {
                await server.listen();
                await waitFor("pen-icons.d.ts", () => existsSync(join(dir, "pen-icons.d.ts")));
                const declaration = read(dir, "pen-icons.d.ts");
                await startResults(server, expected, "results differ before the edit");
                const client = await wsClient(server);
                writeConfig(dir, { ...shared, seed: "projects-2" });
                // the plan's limit: a reload within 5 s
                await waitFor(
                    "a full reload",
                    () => client.messages.some((m) => m.type === "full-reload"),
                    5000,
                );
                const r = await results(server);
                ok(norm(r.calendar) !== norm(expected.calendar), "the calendar did not change");
                const diff = differing(r, expected2);
                ok(diff.length === 0, `results differ from seed 2: ${diff.join(", ")}`);
                ok(
                    read(dir, "pen-icons.d.ts") === declaration,
                    "the seed edit changed the declaration",
                );
                writeConfig(dir, {
                    ...shared,
                    seed: "projects-2",
                    icons: { ...shared.icons, lucide: ["calendar", "bell"] },
                });
                await waitFor("LucideBell in the declaration", () =>
                    read(dir, "pen-icons.d.ts").includes("LucideBell"),
                );
                client.close();
            });
        },
    ],
    [
        "4: a custom SVG edit, a JSON config taken over by TS, custom additions and removals",
        async () => {
            {
                const dir = copy(shared);
                await withServer(await serve(dir), async (server) => {
                    await server.listen();
                    const before = await startResults(server, expected, "results differ at start");
                    const client = await wsClient(server);
                    write(dir, "custom/ring.svg", RING_EDITED);
                    await waitFor("a full reload", () =>
                        client.messages.some((m) => m.type === "full-reload"),
                    );
                    const after = await results(server);
                    const diff = differing(after, before);
                    ok(
                        JSON.stringify(diff) === '["ring"]',
                        `the ring edit changed: ${diff.join(", ")}`,
                    );
                    client.close();
                });
            }
            {
                const dir = copy(undefined);
                writeConfig(dir, { ...shared, out: OUT }, "pen-icons.config.json");
                await withServer(await serve(dir, { generate: true }), async (server) => {
                    await server.listen();
                    const generated = read(dir, "generated/react/lucide/calendar.tsx");
                    await startResults(server, expected, "JSON config results differ");
                    writeConfig(dir, { ...shared, seed: "projects-2", out: OUT });
                    await waitFor("the TS config's calendar", async () => {
                        const r = await results(server);
                        return differing(r, expected2).length === 0;
                    });
                    await waitFor(
                        "the generated file to change",
                        () => read(dir, "generated/react/lucide/calendar.tsx") !== generated,
                    );
                });
            }
            {
                const dir = copy(
                    { ...shared, icons: { ...shared.icons, custom: "*" } },
                    {
                        "src/barrel.mjs":
                            'import * as barrel from "pen-icons/react";\nexport const names = () => Object.keys(barrel);\n',
                    },
                );
                await withServer(await serve(dir), async (server) => {
                    await server.listen();
                    const names = async () =>
                        (await server.ssrLoadModule("/src/barrel.mjs")).names();
                    await waitFor("pen-icons.d.ts", () => existsSync(join(dir, "pen-icons.d.ts")));
                    ok(
                        !(await names()).includes("CustomStar"),
                        "CustomStar before star.svg exists",
                    );
                    write(dir, "custom/star.svg", STAR);
                    await waitFor("CustomStar in the barrel", async () =>
                        (await names()).includes("CustomStar"),
                    );
                    await waitFor("CustomStar in the declaration", () =>
                        read(dir, "pen-icons.d.ts").includes("CustomStar"),
                    );
                    unlinkSync(join(dir, "custom/star.svg"));
                    // until Vite drops the barrel, it may still import the removed icon
                    await waitFor("CustomStar gone from the barrel", async () => {
                        try {
                            return !(await names()).includes("CustomStar");
                        } catch (e) {
                            if (String(e).includes('no icon "star"')) return false;
                            throw e;
                        }
                    });
                    await waitFor(
                        "CustomStar gone from the declaration",
                        () => !read(dir, "pen-icons.d.ts").includes("CustomStar"),
                    );
                });
            }
        },
    ],
    [
        "5: a misspelt icon fails its module only, in SSR and over HTTP, and recovers",
        async () => {
            const dir = copy(shared, {
                "src/typo.mjs":
                    'import C from "pen-icons/react/lucide/calender";\nexport default C;\n',
            });
            const message =
                'pen-icons/react/lucide/calender: the lucide pack has no icon "calender"';
            await withServer(await serve(dir), async (server) => {
                await server.listen();
                let rejected;
                try {
                    await server.ssrLoadModule("/src/typo.mjs");
                } catch (e) {
                    rejected = e;
                }
                ok(rejected !== undefined, "the misspelt import loaded");
                ok(
                    String(rejected.message).includes(message),
                    `ssrLoadModule failed otherwise: ${rejected.message}`,
                );
                ok(
                    differing(await results(server), expected).length === 0,
                    "cases.mjs failed beside the typo",
                );
                const typo = await fetchText(server, "/src/typo.mjs");
                ok(typo.status === 200, `/src/typo.mjs answered ${typo.status}`);
                const url = /from\s*["']([^"']*calender[^"']*)["']/.exec(typo.body)?.[1];
                ok(url !== undefined, `no rewritten import in /src/typo.mjs:\n${typo.body}`);
                const icon = await fetchText(server, url);
                ok(icon.status >= 400, `${url} answered ${icon.status}`);
                // the error page carries the message as JSON
                ok(
                    icon.body.includes(JSON.stringify(message).slice(1, -1)),
                    `${url} answered without the message:\n${icon.body.slice(0, 500)}`,
                );
                write(
                    dir,
                    "src/typo.mjs",
                    'import C from "pen-icons/react/lucide/calendar";\nexport default C;\n',
                );
                await waitFor("the fixed import to load", async () => {
                    try {
                        return (
                            typeof (await server.ssrLoadModule("/src/typo.mjs")).default ===
                            "function"
                        );
                    } catch {
                        return false;
                    }
                });
            });
        },
    ],
    [
        "6: mode B in dev: generated files before serving; failures shown until fixed; edits regenerate",
        async () => {
            {
                const dir = copy({ ...shared, out: OUT }, { "src/gen.mjs": GEN_ENTRY });
                await withServer(await serve(dir, { generate: true }, JSX), async (server) => {
                    await server.listen();
                    const html = (await server.ssrLoadModule("/src/gen.mjs")).html();
                    ok(
                        norm(html) === norm(expected.calendar),
                        "the generated calendar renders otherwise",
                    );
                    // a generated module Vite already transformed fails while a rerun has failed
                    const entry = await fetchText(server, "/src/gen.mjs");
                    const generatedUrl = /from\s*["']([^"']*generated[^"']*)["']/.exec(
                        entry.body,
                    )?.[1];
                    ok(
                        generatedUrl !== undefined,
                        `no generated import in /src/gen.mjs:\n${entry.body}`,
                    );
                    ok(
                        (await fetchText(server, generatedUrl)).status === 200,
                        `${generatedUrl} failed`,
                    );
                    write(dir, "custom/ring.svg", TEXT_SVG);
                    await waitFor(`${generatedUrl} to fail with the generation error`, async () => {
                        const r = await fetchText(server, generatedUrl);
                        return r.status >= 400 && r.body.includes("custom/ring.svg:");
                    });
                    write(dir, "custom/ring.svg", RING);
                    await waitFor(
                        `${generatedUrl} to recover`,
                        async () => (await fetchText(server, generatedUrl)).status === 200,
                    );
                    const calendar = read(dir, "generated/react/lucide/calendar.tsx");
                    const ring = read(dir, "generated/react/custom/ring.tsx");
                    writeConfig(dir, { ...shared, seed: "projects-2", out: OUT });
                    await waitFor(
                        "the seed edit to regenerate",
                        () => read(dir, "generated/react/lucide/calendar.tsx") !== calendar,
                    );
                    write(dir, "custom/ring.svg", RING_EDITED);
                    await waitFor(
                        "the ring edit to regenerate",
                        () => read(dir, "generated/react/custom/ring.tsx") !== ring,
                    );
                });
            }
            {
                const dir = copy(
                    { ...shared, out: OUT },
                    { "src/gen.mjs": GEN_ENTRY, "custom/ring.svg": TEXT_SVG },
                );
                await withServer(await serve(dir, { generate: true }, JSX), async (server) => {
                    await server.listen();
                    const failed = await fetchText(server, "/src/gen.mjs");
                    ok(
                        failed.status >= 400,
                        `/src/gen.mjs answered ${failed.status} with an invalid SVG`,
                    );
                    ok(
                        failed.body.includes("custom/ring.svg:"),
                        `/src/gen.mjs failed without the generation error:\n${failed.body.slice(0, 500)}`,
                    );
                    write(dir, "custom/ring.svg", RING);
                    await waitFor(
                        "/src/gen.mjs to succeed",
                        async () => (await fetchText(server, "/src/gen.mjs")).status === 200,
                    );
                });
            }
            {
                const dir = copy(undefined, { "src/gen.mjs": GEN_ENTRY });
                write(
                    dir,
                    "pen-icons.config.ts",
                    `${configText({ ...shared, out: OUT })}export const = ;\n`,
                );
                await withServer(await serve(dir, { generate: true }, JSX), async (server) => {
                    await server.listen();
                    const client = await wsClient(server);
                    await sleep(200);
                    await fetchText(server, "/src/gen.mjs");
                    await waitFor("an error payload", () => errors(client.messages).length > 0);
                    await sleep(300);
                    const last = errors(client.messages).at(-1) ?? "";
                    ok(
                        last.includes("pen-icons.config.ts"),
                        `the last error is not the config's: ${last}`,
                    );
                    writeConfig(dir, { ...shared, out: OUT });
                    await waitFor(
                        "/src/gen.mjs to succeed",
                        async () => (await fetchText(server, "/src/gen.mjs")).status === 200,
                        10000,
                    );
                    client.close();
                });
            }
            {
                // fixed before any page connects: the first page sees no stale error
                const dir = copy(undefined, { "src/gen.mjs": GEN_ENTRY });
                write(
                    dir,
                    "pen-icons.config.ts",
                    `${configText({ ...shared, out: OUT })}export const = ;\n`,
                );
                await withServer(await serve(dir, { generate: true }, JSX), async (server) => {
                    await server.listen();
                    writeConfig(dir, { ...shared, out: OUT });
                    await waitFor("generated/ after the fix", () =>
                        existsSync(join(dir, "generated/react/lucide/calendar.tsx")),
                    );
                    await sleep(300);
                    const client = await wsClient(server);
                    await sleep(700);
                    const stale = errors(client.messages);
                    ok(
                        stale.length === 0,
                        `a page connecting after the fix got: ${stale.join("; ")}`,
                    );
                    client.close();
                });
            }
            {
                // one plugin instance, two servers: each start generates before serving
                const plugin = penIcons({ generate: true });
                for (let i = 0; i < 2; i++) {
                    const dir = copy({ ...shared, out: OUT }, { "src/gen.mjs": GEN_ENTRY });
                    await withServer(await serve(dir, {}, JSX, plugin), async (server) => {
                        await server.listen();
                        ok(
                            existsSync(join(dir, "generated/react/lucide/calendar.tsx")),
                            `server ${i + 1} of a reused plugin started without generating`,
                        );
                    });
                }
            }
        },
    ],
    [
        '7: generate: "check" reports a stale declaration, writes nothing, sends no reload',
        async () => {
            const dir = copy({ ...shared, out: OUT });
            const cli = spawnSync(
                process.execPath,
                [join(project, "node_modules/pen-icons/dist/cli/bin.js"), "generate"],
                {
                    cwd: dir,
                    encoding: "utf8",
                },
            );
            ok(cli.status === 0, `pen-icons generate failed: ${cli.stderr}`);
            write(dir, "pen-icons.d.ts", `${read(dir, "pen-icons.d.ts")}// edited\n`);
            const declaration = read(dir, "pen-icons.d.ts");
            const files = listing(dir);
            const generated = Object.fromEntries(files.map((f) => [f, read(dir, f)]));
            await withServer(await serve(dir, { generate: "check" }), async (server, logs) => {
                await server.listen();
                const client = await wsClient(server);
                await waitFor("the declaration error", () =>
                    errors(client.messages).some((m) => m.includes("differs: pen-icons.d.ts")),
                );
                ok(
                    logs.some((l) => l.includes("differs: pen-icons.d.ts")),
                    "the difference was not logged",
                );
                const seen = client.messages.length;
                write(
                    dir,
                    "pen-icons.config.ts",
                    `// a comment\n${configText({ ...shared, out: OUT })}`,
                );
                await waitFor("the declaration error again", () =>
                    errors(client.messages.slice(seen)).some((m) =>
                        m.includes("differs: pen-icons.d.ts"),
                    ),
                );
                await sleep(500);
                ok(
                    !client.messages.some((m) => m.type === "full-reload"),
                    "a full reload was sent",
                );
                ok(read(dir, "pen-icons.d.ts") === declaration, "the declaration was touched");
                for (const f of files)
                    if (f !== "pen-icons.config.ts")
                        ok(read(dir, f) === generated[f], `${f} was touched`);
                client.close();
            });
        },
    ],
    [
        "8: a config importing its seed: edits, a broken import, and a server started broken",
        async () => {
            const config = `import { seed } from "./seed.mjs";\nexport default { ...${JSON.stringify({ ...shared, out: OUT })}, seed };\n`;
            {
                const dir = copy(undefined, {
                    "seed.mjs": 'export const seed = "projects";\n',
                    "pen-icons.config.ts": config,
                });
                await withServer(await serve(dir, { generate: true }), async (server) => {
                    await server.listen();
                    await startResults(server, expected, "results differ at start");
                    const generated = read(dir, "generated/react/lucide/calendar.tsx");
                    const client = await wsClient(server);
                    write(dir, "seed.mjs", 'export const seed = "projects-2";\n');
                    await waitFor(
                        "the seed.mjs edit to redraw",
                        async () => differing(await results(server), expected2).length === 0,
                    );
                    await waitFor(
                        "the seed.mjs edit to regenerate",
                        () => read(dir, "generated/react/lucide/calendar.tsx") !== generated,
                    );
                    const regenerated = read(dir, "generated/react/lucide/calendar.tsx");
                    const seen = client.messages.length;
                    write(dir, "seed.mjs", "export const seed = ;\n");
                    await waitFor("the config error", () =>
                        errors(client.messages.slice(seen)).some((m) =>
                            m.includes("pen-icons.config.ts"),
                        ),
                    );
                    write(dir, "seed.mjs", 'export const seed = "projects";\n');
                    await waitFor("the fixed seed.mjs to redraw", async () => {
                        try {
                            return differing(await results(server), expected).length === 0;
                        } catch {
                            return false;
                        }
                    });
                    await waitFor(
                        "the fixed seed.mjs to regenerate",
                        () =>
                            read(dir, "generated/react/lucide/calendar.tsx") === generated &&
                            read(dir, "generated/react/lucide/calendar.tsx") !== regenerated,
                    );
                    client.close();
                });
            }
            {
                const dir = copy(undefined, {
                    "seed.mjs": "export const seed = ;\n",
                    "pen-icons.config.ts": config,
                    "src/gen.mjs": GEN_ENTRY,
                });
                await withServer(await serve(dir, { generate: true }, JSX), async (server) => {
                    await server.listen();
                    ok(
                        !existsSync(join(dir, "generated")),
                        "generated/ exists with a broken seed.mjs",
                    );
                    write(dir, "seed.mjs", 'export const seed = "projects";\n');
                    await waitFor("generated/ after the fix", () =>
                        existsSync(join(dir, "generated/react/lucide/calendar.tsx")),
                    );
                    const html = await waitFor("the generated calendar to render", async () => {
                        try {
                            return (await server.ssrLoadModule("/src/gen.mjs")).html();
                        } catch {
                            return undefined;
                        }
                    });
                    ok(
                        norm(html) === norm(expected.calendar),
                        "the recovered calendar renders otherwise",
                    );
                });
            }
            {
                // a watch build without mode B, importing no icon: fixing only seed.mjs writes the declaration
                const dir = copy(undefined, {
                    "seed.mjs": "export const seed = ;\n",
                    "pen-icons.config.ts": config,
                    "src/main.mjs": 'document.title = "no icons";\n',
                });
                const watcher = await build({
                    root: dir,
                    configFile: false,
                    logLevel: "silent",
                    plugins: [penIcons()],
                    build: { watch: {} },
                });
                watcher.on("event", (e) => e.result?.close?.());
                try {
                    await sleep(1500);
                    ok(
                        !existsSync(join(dir, "pen-icons.d.ts")),
                        "a declaration with a broken seed.mjs",
                    );
                    write(dir, "seed.mjs", 'export const seed = "projects";\n');
                    await waitFor(
                        "the declaration after fixing seed.mjs",
                        () => existsSync(join(dir, "pen-icons.d.ts")),
                        15000,
                    );
                } finally {
                    await watcher.close();
                }
            }
        },
    ],
    [
        "9: builds keeping their output folder: notice collisions, a stale notice removed, watch mode settles",
        async () => {
            const quiet = { configFile: false, logLevel: "silent", plugins: [penIcons()] };
            const keep = (extra = {}) => ({ emptyOutDir: false, ...extra });
            const rejects = async (dir) => {
                try {
                    await build({ root: dir, ...quiet, build: keep() });
                } catch (e) {
                    return e;
                }
                return undefined;
            };
            {
                const dir = copy(shared);
                write(dir, "dist/pen-icons-NOTICE.md", "Hand-written notice.\n");
                const before = listing(dir, []);
                const e = await rejects(dir);
                ok(e !== undefined, "a build over a hand-written dist notice succeeded");
                ok(
                    read(dir, "dist/pen-icons-NOTICE.md") === "Hand-written notice.\n",
                    "the dist notice changed",
                );
                ok(
                    JSON.stringify(listing(dir, [])) === JSON.stringify(before),
                    "the failed build wrote files",
                );
            }
            {
                const dir = copy(shared);
                write(dir, "public/pen-icons-NOTICE.md", "Hand-written notice.\n");
                const e = await rejects(dir);
                ok(e !== undefined, "a build over a hand-written public notice succeeded");
                ok(
                    read(dir, "public/pen-icons-NOTICE.md") === "Hand-written notice.\n",
                    "the public notice changed",
                );
                ok(!existsSync(join(dir, "dist")), "the failed build copied or wrote files");
            }
            {
                const dir = copy(shared);
                await build({ root: dir, ...quiet, build: keep() });
                ok(
                    existsSync(join(dir, "dist/pen-icons-NOTICE.md")),
                    "no notice after a normal build",
                );
                write(dir, "src/main.mjs", 'document.title = "no icons";\n');
                await build({ root: dir, ...quiet, build: keep() });
                ok(
                    !existsSync(join(dir, "dist/pen-icons-NOTICE.md")),
                    "the stale notice is still there",
                );
            }
            const output = major >= 8 ? "rolldownOptions" : "rollupOptions";
            for (const extra of [{}, { [output]: { output: { dir: "out" } } }]) {
                const dir = copy(
                    {
                        ...shared,
                        custom: { dir: "." },
                        icons: { lucide: ["calendar"], custom: "*" },
                    },
                    {
                        "ring.svg": RING,
                        "src/main.mjs":
                            'import * as barrel from "pen-icons/react";\ndocument.title = Object.keys(barrel).join();\n',
                    },
                );
                rmSync(join(dir, "custom"), { recursive: true, force: true });
                const watcher = await build({
                    root: dir,
                    ...quiet,
                    build: keep({ watch: {}, ...extra }),
                });
                let ends = 0;
                const failures = [];
                watcher.on("event", (e) => {
                    if (e.code === "END") ends++;
                    if (e.code === "ERROR") failures.push(e.error?.message ?? String(e.error));
                    if (e.result !== undefined) e.result.close?.();
                });
                try {
                    const settled = async (n, what) => {
                        await waitFor(what, () => ends >= n, 15000);
                        await sleep(2500);
                        ok(failures.length === 0, `watch build failed: ${failures.join("; ")}`);
                        ok(
                            ends === n,
                            `${what}: ${ends} builds instead of ${n} (the watcher did not settle)`,
                        );
                    };
                    await settled(1, `the first build ${JSON.stringify(extra)}`);
                    write(dir, "star.svg", STAR);
                    await settled(2, `adding star.svg ${JSON.stringify(extra)}`);
                    ok(
                        read(dir, "pen-icons.d.ts").includes("CustomStar"),
                        "the declaration lacks CustomStar",
                    );
                    unlinkSync(join(dir, "star.svg"));
                    await settled(3, `removing star.svg ${JSON.stringify(extra)}`);
                } finally {
                    await watcher.close();
                }
            }
        },
    ],
];

const only = process.env.DEV_CHECK;
try {
    for (const [name, run] of checks) {
        if (only !== undefined && !only.split(",").some((o) => name.startsWith(`${o}:`))) continue;
        const started = Date.now();
        try {
            await run();
        } catch (e) {
            console.error(
                `dev-check (Vite ${version}) failed: check ${name}\n  ${e instanceof CheckFailed ? e.message : (e?.stack ?? e)}`,
            );
            process.exit(1);
        }
        console.log(
            `dev-check (Vite ${version}): check ${name} passed in ${Date.now() - started} ms`,
        );
    }
} finally {
    rmSync(join(project, "dev"), { recursive: true, force: true });
}
process.exit(0);
