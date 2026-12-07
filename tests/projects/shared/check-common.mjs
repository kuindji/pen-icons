// What every bundler's check scripts share (the harness copies this file into each project): the expected results,
// the shared config and icons, copies of the project under checks/ (node_modules is found above), the results a Node
// build prints, waiting for watch rebuilds, and running named checks.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createJiti } from "jiti";

export const project = process.cwd();
export const expected = JSON.parse(readFileSync("expected.json", "utf8"));
export const expected2 = JSON.parse(readFileSync("expected-seed2.json", "utf8"));
export const expected16 = readFileSync("expected-url16.svg", "utf8");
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
export const LUCIDE_LICENCE =
    "/*! lucide icon via lucide-static@1.86.0 (ISC), drawn by Pen Icons https://pen-icons.bearingkind.com.";
/** The first path data (`d="…"`) of rendered markup: a drawing's mark in a bundle that cannot run in Node. */
export const firstPath = (markup) => /\bd="([^"]+)"/.exec(markup)?.[1] ?? "no path in the markup";
/** Whether a module path is (a variant of) the React Native calendar's: `…react-native/lucide/calendar.js`, `….tilde.js`. */
export const isNativeCalendar = (path) => /react-native\/lucide\/calendar(?![\w-])/.test(path);
/** How many times `part` occurs in `text`. */
export const occurrences = (text, part) => text.split(part).length - 1;
export const HAND_WRITTEN = "# my own notes\n";

/** An entry printing the shared cases' results. */
export const PRINT_CASES =
    'import { results } from "./cases.mjs";\nconsole.log(JSON.stringify(results()));\n';
/** An entry printing the calendar of a per-icon import only. */
export const PRINT_ICON =
    'import { createElement } from "react";\nimport { renderToStaticMarkup } from "react-dom/server";\nimport Cal from "pen-icons/react/lucide/calendar";\nconsole.log(JSON.stringify({ calendar: renderToStaticMarkup(createElement(Cal)) }));\n';
/** An entry printing the generated calendar and ring only (no Pen Icons import). */
export const PRINT_GENERATED =
    'import { createElement } from "react";\nimport { renderToStaticMarkup } from "react-dom/server";\nimport Cal from "../generated/react/lucide/calendar";\nimport Ring from "../generated/react/custom/ring";\nconsole.log(JSON.stringify({ calendar: renderToStaticMarkup(createElement(Cal)), ring: renderToStaticMarkup(createElement(Ring)) }));\n';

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
/** A results test: `key` equals `want`'s. */
export const equals = (key, want, what) => (r) =>
    same(r[key], want[key]) ? undefined : `${what}: ${key} differs`;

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
/** Removes `name` under `dir`. */
export const rmIn = (dir, name) => rmSync(join(dir, name), { recursive: true, force: true });

export const configText = (config) => `export default ${JSON.stringify(config, null, 4)};\n`;
export const writeConfig = (dir, config, name = "pen-icons.config.ts") =>
    write(dir, name, name.endsWith(".json") ? JSON.stringify(config) : configText(config));

/** Runs a Node build's output with node and parses the JSON it prints last. */
export function runOutput(dir, file = "dist-node/main.js") {
    // this Node (under Bun: the node on PATH)
    const node = typeof Bun === "undefined" ? process.execPath : "node";
    const r = spawnSync(node, [file], { cwd: dir, encoding: "utf8" });
    if (r.status !== 0) throw new CheckFailed(`running ${file} failed:\n${r.stderr}`);
    return JSON.parse(r.stdout.trim().split("\n").at(-1));
}

/**
 * The builds of a watch session, as its bundler reports them (`push`). `mark()` before an edit; `since()` lists the
 * builds finished after the last mark; `settle()` waits until no build has finished for 1.5 s; `quiet(ms)` fails when
 * a build finishes within `ms`.
 */
export function buildLog() {
    const builds = [];
    let marked = 0;
    let markedAt = 0;
    return {
        push: (b) => builds.push(b),
        count: () => builds.length,
        mark() {
            marked = builds.length;
            markedAt = Date.now();
        },
        /** When `mark()` was last called (ms). */
        markedAt: () => markedAt,
        since: () => builds.slice(marked),
        async settle() {
            let count = builds.length;
            let quietSince = Date.now();
            await waitFor("the watcher to settle", () => {
                if (builds.length !== count) {
                    count = builds.length;
                    quietSince = Date.now();
                }
                return builds.length > 0 && Date.now() - quietSince > 1500;
            });
        },
        async quiet(ms, what) {
            const count = builds.length;
            await sleep(ms);
            ok(
                builds.length === count,
                `${what}: ${builds.length - count} more builds within ${ms} ms`,
            );
        },
    };
}

/**
 * Waits (at most 20 s) for a build since the session's mark for which `check(build)` passes (it throws CheckFailed
 * when not), and returns what `check` returns; on timeout fails with the last build's reason. A build that is
 * `{ error }` (the bundler failed outright) throws it.
 */
export async function expectBuild(session, what, check) {
    let seen = 0;
    let reason = "no build finished";
    const start = Date.now();
    for (;;) {
        const builds = session.since();
        while (seen < builds.length) {
            const b = builds[seen++];
            if (b?.error instanceof Error) throw b.error;
            try {
                return await check(b);
            } catch (e) {
                if (!(e instanceof CheckFailed)) throw e;
                reason = e.message;
            }
        }
        if (Date.now() - start > 20000) throw new CheckFailed(`${what}: ${reason}`);
        await sleep(50);
    }
}

/** Runs `f(session)` (a session or its promise) and closes the session after it. */
export async function withWatch(session, f) {
    const s = await session;
    try {
        return await f(s);
    } finally {
        await s.close();
    }
}

/** Runs the named checks in order (`--only=<prefix>` narrows them); exits 1 naming the first failure. */
export async function runChecks(label, checks) {
    const only = process.argv.find((a) => a.startsWith("--only="))?.slice("--only=".length);
    for (const [name, check] of checks) {
        if (only !== undefined && !name.startsWith(only)) continue;
        try {
            await check();
        } catch (e) {
            console.error(
                `${label} check failed: ${name}\n${e instanceof CheckFailed ? e.message : (e?.stack ?? e)}`,
            );
            process.exit(1);
        }
    }
    rmSync(join(project, "checks"), { recursive: true, force: true });
}

/**
 * A Metro production bundle (plan Review Focus 1): the lucide licence comment, the React Native calendar once in the
 * bundle's module list and its drawing once in the code, the ring's drawing.
 */
export function checkNativeBundle(code, modules) {
    ok(code.includes(LUCIDE_LICENCE), "no lucide licence comment in the bundle");
    const calendars = modules.filter(isNativeCalendar);
    ok(calendars.length === 1, `${calendars.length} calendar modules: ${calendars.join(", ")}`);
    // the 24 px drawing is in the calendar component and the plain svg string, once each: a second calendar module
    // would add its occurrences whatever its path
    const drawing = firstPath(expected.calendar);
    const want = occurrences(expected.calendar, drawing) + occurrences(expected.svg, drawing);
    const got = occurrences(code, drawing);
    ok(got === want, `the calendar's drawing occurs ${got} times, expected ${want}`);
    ok(code.includes(firstPath(expected.ring)), "the ring's drawing is missing");
}

/**
 * Edits the seed, bundles in a new process with Metro's cache kept and reports which drawing it holds, then bundles
 * with the cache cleared and requires the new drawing; restores the config. `bundle(clear)` returns
 * `{ ok, output, code }`.
 */
export function checkSeedRestart(label, bundle) {
    const config = read(project, "pen-icons.config.ts");
    const drawing = firstPath(expected2.calendar);
    writeConfig(project, { ...shared, seed: "projects-2" });
    try {
        const kept = bundle(false);
        ok(kept.ok, kept.output);
        console.log(
            `${label}: a new process with Metro's cache kept bundles the ${kept.code.includes(drawing) ? "new" : "old"} drawing`,
        );
        const cleared = bundle(true);
        ok(cleared.ok, cleared.output);
        ok(
            cleared.code.includes(drawing),
            "with the cache cleared, the bundle has the old drawing",
        );
    } finally {
        write(project, "pen-icons.config.ts", config);
    }
}

/** The message `f` throws, or "". */
export function threw(f) {
    try {
        f();
    } catch (e) {
        return e instanceof Error ? e.message : String(e);
    }
    return "";
}
