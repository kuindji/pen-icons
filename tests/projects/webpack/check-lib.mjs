// What the webpack/Rspack check scripts share: copies of the project under checks/ (node_modules is found above),
// builds in this process or in a new one, watch sessions, and the results a Node build prints.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { createJiti } from "jiti";

const require = createRequire(import.meta.url);
export const { make, compile, watch, moduleList, errorsOf } = require("./lib.cjs");
export const bundlerName = require("./bundler.cjs").bundler.name;

export const project = process.cwd();
export const expected = JSON.parse(readFileSync("expected.json", "utf8"));
export const expected2 = JSON.parse(readFileSync("expected-seed2.json", "utf8"));
export const shared = await createJiti(import.meta.url).import("./pen-icons.config.ts", {
    default: true,
});
export const RING = readFileSync("custom/ring.svg", "utf8");
export const RING_EDITED = RING.replace(
    "M12 7a5 5 0 1 1 0 10a5 5 0 1 1 0-10Z",
    "M12 8a4 4 0 1 1 0 8a4 4 0 1 1 0-8Z",
);
export const STAR =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 2l3 7h7l-6 5 2 8-6-4-6 4 2-8-6-5h7z" fill="none" stroke="#000" stroke-width="2"/></svg>\n';
export const TEXT_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><text x="2" y="20">A</text></svg>\n';
export const OUT = { dir: "./generated", targets: ["react"] };

/** An entry printing the shared cases' results. */
export const PRINT_CASES =
    'import { results } from "./cases.mjs";\nconsole.log(JSON.stringify(results()));\n';
/** An entry printing the calendar of a per-icon import only. */
export const PRINT_ICON =
    'import { createElement } from "react";\nimport { renderToStaticMarkup } from "react-dom/server";\nimport Cal from "pen-icons/react/lucide/calendar";\nconsole.log(JSON.stringify({ calendar: renderToStaticMarkup(createElement(Cal)) }));\n';
/** An entry printing the calendar of the generated file only (no Pen Icons import). */
export const PRINT_GENERATED =
    'import { createElement } from "react";\nimport { renderToStaticMarkup } from "react-dom/server";\nimport Cal from "../generated/react/lucide/calendar";\nconsole.log(JSON.stringify({ calendar: renderToStaticMarkup(createElement(Cal)) }));\n';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class CheckFailed extends Error {}
export const ok = (condition, what) => {
    if (!condition) throw new CheckFailed(what);
};

export async function waitFor(what, f, ms = 20000) {
    const start = Date.now();
    for (;;) {
        const v = await f();
        if (v) return v;
        if (Date.now() - start > ms) throw new CheckFailed(`timed out waiting for ${what}`);
        await sleep(50);
    }
}

/** Each distinct `pi…` id (and its references), in order of first appearance, as `id0`, `id1`, … */
export function normalizeIds(html) {
    const ids = new Map();
    return html.replace(/(?<=["#])pi[A-Za-z0-9_]+/g, (id) => {
        if (!ids.has(id)) ids.set(id, `id${ids.size}`);
        return ids.get(id);
    });
}
export const norm = (v) => (typeof v === "string" ? normalizeIds(v) : v);
export const same = (a, b) => norm(a) === norm(b);

let copies = 0;
/** A fresh copy of the project's sources (src/, custom/) under checks/, with `files` written. */
export function copy(config, files = {}, configName = "pen-icons.config.ts") {
    const dir = join(project, "checks", `${process.pid}-${++copies}`);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    for (const name of ["src", "custom"])
        cpSync(join(project, name), join(dir, name), { recursive: true });
    if (config !== undefined) writeConfig(dir, config, configName);
    for (const [name, content] of Object.entries(files)) write(dir, name, content);
    return dir;
}

export function write(dir, name, content) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), content);
}
export const read = (dir, name) => readFileSync(join(dir, name), "utf8");
export const exists = (dir, name) => existsSync(join(dir, name));

export const configText = (config) => `export default ${JSON.stringify(config, null, 4)};\n`;
export const writeConfig = (dir, config, name = "pen-icons.config.ts") =>
    write(dir, name, name.endsWith(".json") ? JSON.stringify(config) : configText(config));

/** Runs the Node build's output and parses the JSON it prints last. */
export function runOutput(dir, outDir = "dist-node") {
    const r = spawnSync(process.execPath, [join(outDir, "main.js")], {
        cwd: dir,
        encoding: "utf8",
    });
    if (r.status !== 0) throw new CheckFailed(`running ${outDir}/main.js failed:\n${r.stderr}`);
    return JSON.parse(r.stdout.trim().split("\n").at(-1));
}

/** One Node build of `entry` in `dir` in this process (no persistent cache unless asked); its stats. */
export function buildNode(dir, entry, opts = {}) {
    return compile(make({ target: "node", root: dir, entry, cache: false, ...opts }));
}

/**
 * One build in a new process (the persistent cache's case): `make(opts)` with `root`. Returns `{ status, out }`
 * (out: the build's errors).
 */
export function buildInNewProcess(opts) {
    const code = `const { compile, make, errorsOf } = require(${JSON.stringify(join(project, "lib.cjs"))});
compile(make(${JSON.stringify(opts)})).then((s) => { if (s.hasErrors()) { console.error(errorsOf(s)); process.exit(1); } }, (e) => { console.error(e); process.exit(1); });`;
    const r = spawnSync(process.execPath, ["-e", code], { cwd: project, encoding: "utf8" });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

/**
 * A watch session of a Node build of `entry` in `dir`. `mark()` before an edit; `since()` lists the builds finished
 * after the last mark; `settle()` waits until no build has finished for 1.5 s (webpack rebuilds once right after the
 * start when the copy's files are newer than its time accuracy).
 */
export function watchNode(dir, entry, opts = {}) {
    const builds = [];
    let marked = 0;
    let markedAt = 0;
    const session = watch(
        make({ target: "node", root: dir, entry, cache: false, ...opts }),
        (stats, err) => builds.push(err === undefined ? stats : { error: err }),
    );
    return {
        builds: () => builds.length,
        mark() {
            marked = builds.length;
            markedAt = Date.now();
        },
        /** When `mark()` was last called (ms). */
        markedAt: () => markedAt,
        since: () => builds.slice(marked),
        async settle() {
            let count = builds.length;
            let quiet = Date.now();
            await waitFor("the watcher to settle", () => {
                if (builds.length !== count) {
                    count = builds.length;
                    quiet = Date.now();
                }
                return builds.length > 0 && Date.now() - quiet > 1500;
            });
        },
        close: () => session.close(),
    };
}

/**
 * Waits (at most 20 s) for a build since the session's mark for which `check(stats)` passes (it throws CheckFailed
 * when not), and returns what `check` returns; on timeout fails with the last build's reason.
 */
export async function expectBuild(session, what, check) {
    let seen = 0;
    let reason = "no build finished";
    let result;
    const start = Date.now();
    for (;;) {
        const builds = session.since();
        while (seen < builds.length) {
            const b = builds[seen++];
            if (b.error !== undefined) throw b.error;
            try {
                result = await check(b);
                return result;
            } catch (e) {
                if (!(e instanceof CheckFailed)) throw e;
                reason = e.message;
            }
        }
        if (Date.now() - start > 20000) throw new CheckFailed(`${what}: ${reason}`);
        await sleep(50);
    }
}

/** Runs `f(session)` and closes the session after it. */
export async function withWatch(session, f) {
    try {
        return await f(session);
    } finally {
        await session.close();
    }
}

/** Runs the named checks in order (`--only=<prefix>` narrows them); exits 1 naming the first failure. */
export async function runChecks(checks) {
    const only = process.argv.find((a) => a.startsWith("--only="))?.slice("--only=".length);
    for (const [name, check] of checks) {
        if (only !== undefined && !name.startsWith(only)) continue;
        try {
            await check();
        } catch (e) {
            console.error(
                `${bundlerName} check failed: ${name}\n${e instanceof CheckFailed ? e.message : (e?.stack ?? e)}`,
            );
            process.exit(1);
        }
    }
    rmSync(join(project, "checks"), { recursive: true, force: true });
}
