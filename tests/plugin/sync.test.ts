import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { generate } from "../../src/generate/run.js";
import type { ModuleFormat } from "../../src/plugin/modules.js";
import { createIconServer, type Served } from "../../src/plugin/server.js";
import { type ParsedImport, parseSpecifier } from "../../src/plugin/specifier.js";
import { generateSync, loadSync, SYNC_TIMEOUT_MS, type SyncResult } from "../../src/plugin/sync.js";
import { must, packedPackage } from "../packed.js";
import { edit, repo, workspace, writeConfig } from "./workspace.js";

const parsed = (spec: string): ParsedImport => {
    const p = parseSpecifier(spec);
    if (p === undefined) throw new Error(`${spec} is not ours`);
    return p;
};

const sync = (root: string, spec: string, format: ModuleFormat = "cjs"): SyncResult =>
    loadSync({ root }, spec, parsed(spec), format);

async function served(root: string, spec: string, format: ModuleFormat): Promise<Served> {
    const server = createIconServer({ root, log: () => undefined });
    return server.load(spec, parsed(spec), format);
}

const codeOf = (r: SyncResult): string => {
    if (!r.ok || !("code" in r)) throw new Error(`expected code, got ${JSON.stringify(r)}`);
    return r.code;
};

const CONFIG = {
    seed: "sync",
    icons: { lucide: ["calendar"] },
    custom: { dir: "icons-src" },
    out: { dir: "out", targets: ["svg"] },
};

/** Runs `PEN_ICONS_SYNC_TEST=<hook>` once, then the same call without it, in this process. */
function withHook<T>(hook: string, run: () => T): T {
    process.env.PEN_ICONS_SYNC_TEST = hook;
    try {
        return run();
    } finally {
        delete process.env.PEN_ICONS_SYNC_TEST;
    }
}

describe("loadSync", () => {
    test("serves the icon server's module for the same config", async () => {
        const app = workspace(CONFIG);
        for (const format of ["cjs", "esm"] as const) {
            const spec = "pen-icons/react/lucide/calendar";
            const expected = await served(app, spec, format);
            expect("code" in expected).toBe(true);
            if ("code" in expected) expect(codeOf(sync(app, spec, format))).toBe(expected.code);
        }
        const custom = "~pen-icons/react-native/custom/ring";
        const expected = await served(app, custom, "cjs");
        if (!("code" in expected)) throw new Error("expected code");
        expect(codeOf(sync(app, custom))).toBe(expected.code);
    });

    test("40 icons in a row load the config once and take under 3 s", () => {
        const app = workspace(CONFIG);
        const names = readdirSync(join(repo, "node_modules/lucide-static/icons"))
            .filter((f) => f.endsWith(".svg"))
            .slice(0, 40)
            .map((f) => f.slice(0, -4));
        expect(names.length).toBe(40);
        const started = performance.now();
        for (const name of names) expect(sync(app, `pen-icons/react/lucide/${name}`).ok).toBe(true);
        expect(performance.now() - started).toBeLessThan(3000);
    });

    test("a misspelt icon fails with the server's message and keeps the worker", async () => {
        const app = workspace(CONFIG);
        const spec = "pen-icons/react/lucide/calender";
        let message = "";
        try {
            await served(app, spec, "cjs");
        } catch (e) {
            message = e instanceof Error ? e.message : String(e);
        }
        expect(message).toStartWith(`${spec}: `);
        expect(sync(app, spec)).toEqual({ ok: false, error: message });
        expect(sync(app, "pen-icons/react/lucide/calendar").ok).toBe(true);
    });

    test("svg ?url gives the asset as the server carries it", async () => {
        const app = workspace(CONFIG);
        const spec = "pen-icons/svg/lucide/calendar?url&size=16";
        const expected = await served(app, spec, "cjs");
        if (!("asset" in expected)) throw new Error("expected an asset");
        expect(sync(app, spec)).toEqual({ ok: true, asset: expected.asset });
    });

    test("an implementation that fails to load, or a worker that exits, is reported; the next call starts afresh", () => {
        const spec = "pen-icons/react/lucide/calendar";
        for (const [hook, words] of [
            ["load", "could not load"],
            ["exit", "exit code 1"],
        ] as const) {
            // the hook is read when a worker starts: a new root gets a new worker
            const app = workspace(CONFIG);
            const started = performance.now();
            const failed = withHook(hook, () => sync(app, spec));
            expect(performance.now() - started).toBeLessThan(SYNC_TIMEOUT_MS / 4);
            expect(failed.ok).toBe(false);
            if (!failed.ok) {
                expect(failed.error).toStartWith(`${spec}: `);
                expect(failed.error).toContain(words);
            }
            expect(sync(app, spec).ok).toBe(true);
        }
        const app = workspace(CONFIG);
        expect(() => withHook("exit", () => generateSync({ root: app }, true, "skip"))).toThrow(
            "exit code 1",
        );
        expect(generateSync({ root: app }, true, "skip").failures).toEqual([]);
    });

    test("is a snapshot: an edit takes effect in a new process only", () => {
        const app = workspace(CONFIG);
        const calendar = codeOf(sync(app, "pen-icons/react/lucide/calendar"));
        const ring = codeOf(sync(app, "pen-icons/react/custom/ring"));
        writeConfig(app, { ...CONFIG, seed: "sync-2" });
        edit(
            join(app, "icons-src/ring.svg"),
            readFileSync(join(app, "icons-src/boundary.svg"), "utf8"),
        );
        expect(codeOf(sync(app, "pen-icons/react/lucide/calendar"))).toBe(calendar);
        expect(codeOf(sync(app, "pen-icons/react/custom/ring"))).toBe(ring);
        // a new icon in the same process is drawn with the old seed too
        const star = codeOf(sync(app, "pen-icons/react/lucide/star"));
        const script = join(app, "fresh.ts");
        writeFileSync(
            script,
            `import { loadSync } from ${JSON.stringify(join(repo, "src/plugin/sync.ts"))};
import { parseSpecifier } from ${JSON.stringify(join(repo, "src/plugin/specifier.ts"))};
const out = {};
for (const spec of ["pen-icons/react/lucide/calendar", "pen-icons/react/custom/ring", "pen-icons/react/lucide/star"]) {
    const r = loadSync({ root: ${JSON.stringify(app)} }, spec, parseSpecifier(spec), "cjs");
    out[spec] = r.ok && "code" in r ? r.code : r;
}
console.log(JSON.stringify(out));
`,
        );
        const r = spawnSync("bun", [script], { encoding: "utf8", cwd: app });
        must(r, "the fresh process");
        const fresh = JSON.parse(r.stdout) as Record<string, string>;
        expect(fresh["pen-icons/react/lucide/calendar"]).toStartWith("/*!");
        expect(fresh["pen-icons/react/lucide/calendar"]).not.toBe(calendar);
        expect(fresh["pen-icons/react/custom/ring"]).not.toBe(ring);
        expect(fresh["pen-icons/react/lucide/star"]).not.toBe(star);
    });
});

describe("generateSync", () => {
    test("check mode reports the differing paths and writes nothing", async () => {
        const app = workspace(CONFIG);
        expect((await generate({ cwd: app, check: false })).failures).toEqual([]);
        writeConfig(app, { ...CONFIG, icons: { lucide: ["calendar", "star"] } });
        const before = readdirSync(join(app, "out/svg/lucide"));
        const report = generateSync({ root: app }, true, "check");
        expect(report.failures).toEqual([]);
        expect(report.changed).toContain("svg/lucide/star.svg");
        expect(readdirSync(join(app, "out/svg/lucide"))).toEqual(before);
        expect(existsSync(join(app, "out/svg/lucide/star.svg"))).toBe(false);
    });

    test("a config error is thrown", () => {
        const app = workspace(undefined);
        writeFileSync(join(app, "pen-icons.config.json"), "{ nope");
        expect(() => generateSync({ root: app }, false, "skip")).toThrow();
    });
});

describe("under Node", () => {
    test("the built module serves icons, reports a failed load and an exit, then recovers", () => {
        // built by packedPackage; run from the repo, where the package's dependencies are installed
        packedPackage();
        const dist = join(repo, "dist/plugin");
        const apps = [workspace(CONFIG), workspace(CONFIG)];
        const script = join(apps[0] ?? "", "node-sync.mjs");
        writeFileSync(
            script,
            `import { loadSync } from ${JSON.stringify(join(dist, "sync.js"))};
import { parseSpecifier } from ${JSON.stringify(join(dist, "specifier.js"))};
const spec = "pen-icons/react/lucide/calendar";
const roots = ${JSON.stringify(apps)};
const out = [];
for (const [i, hook] of ["load", "exit"].entries()) {
    const call = () => loadSync({ root: roots[i] }, spec, parseSpecifier(spec), "cjs");
    process.env.PEN_ICONS_SYNC_TEST = hook;
    const started = Date.now();
    const failed = call();
    delete process.env.PEN_ICONS_SYNC_TEST;
    out.push({ hook, failed, ms: Date.now() - started, after: call() });
}
console.log(JSON.stringify(out));
`,
        );
        const r = spawnSync("node", [script], { encoding: "utf8" });
        must(r, "node");
        const runs = JSON.parse(r.stdout) as {
            hook: string;
            failed: SyncResult;
            ms: number;
            after: SyncResult;
        }[];
        expect(runs.map((x) => x.hook)).toEqual(["load", "exit"]);
        for (const run of runs) {
            expect(run.failed.ok).toBe(false);
            if (!run.failed.ok)
                expect(run.failed.error).toContain(
                    run.hook === "load" ? "could not load" : "exit code 1",
                );
            expect(run.ms).toBeLessThan(SYNC_TIMEOUT_MS / 4);
            expect(run.after.ok).toBe(true);
            if (run.after.ok && "code" in run.after) expect(run.after.code).toStartWith("/*!");
        }
    });
    test(
        "starts its worker from `node --input-type=module -e` (an option a file worker rejects)",
        () => {
            packedPackage();
            const dist = join(repo, "dist/plugin");
            const app = workspace(CONFIG);
            const script = `import { loadSync } from ${JSON.stringify(join(dist, "sync.js"))};
import { parseSpecifier } from ${JSON.stringify(join(dist, "specifier.js"))};
const spec = "pen-icons/svg/lucide/calendar";
console.log(JSON.stringify(loadSync({ root: ${JSON.stringify(app)} }, spec, parseSpecifier(spec), "cjs")));
`;
            const started = performance.now();
            const r = spawnSync("node", ["--input-type=module", "-e", script], {
                encoding: "utf8",
                timeout: SYNC_TIMEOUT_MS / 2,
            });
            must(r, "node --input-type=module");
            expect(performance.now() - started).toBeLessThan(SYNC_TIMEOUT_MS / 4);
            const result = JSON.parse(r.stdout) as SyncResult;
            expect(result.ok).toBe(true);
        },
        SYNC_TIMEOUT_MS,
    );
});
