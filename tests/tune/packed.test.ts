// `pen-icons tune` from the packed package under Node: it serves the built page and its workers, answers the API with
// the token, saves the config (a .ts config in an ES module project, a .js config in a CommonJS one), and exits 0
// when the page says it is done.

import { afterAll, describe, expect, test } from "bun:test";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ConfigText, SaveResult, TuneInitial } from "../../src/index.js";
import { installPacked } from "../packed.js";

const repo = resolve(import.meta.dir, "../..");
const temps: string[] = [];
const children: ChildProcess[] = [];
afterAll(() => {
    for (const c of children) if (c.exitCode === null) c.kill();
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** A project with the packed package installed, its runtime dependencies and lucide-static linked, and `files`. */
function project(files: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-tune-packed-"));
    temps.push(dir);
    installPacked(dir);
    for (const dep of ["clipper-lib", "fast-xml-parser", "jiti", "lucide-static"])
        symlinkSync(join(repo, "node_modules", dep), join(dir, "node_modules", dep));
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    return dir;
}

interface Running {
    origin: string;
    token: string;
    /** The exit code once the process ends. */
    exited: Promise<number | null>;
}

/** Starts `node <pkg>/dist/cli/bin.js tune --no-open --port 0` in `dir` and reads the URL it prints. */
function startTune(dir: string): Promise<Running> {
    const child = spawn(
        "node",
        [join(dir, "node_modules/pen-icons/dist/cli/bin.js"), "tune", "--no-open", "--port", "0"],
        { cwd: dir, stdio: ["ignore", "pipe", "pipe"] },
    );
    children.push(child);
    const kill = setTimeout(() => child.kill(), 30_000);
    const exited = new Promise<number | null>((done) =>
        child.on("exit", (code) => {
            clearTimeout(kill);
            done(code);
        }),
    );
    let out = "";
    let err = "";
    child.stderr.on("data", (b: Buffer) => {
        err += b.toString();
    });
    return new Promise((done, fail) => {
        child.stdout.on("data", (b: Buffer) => {
            out += b.toString();
            const line = out.split("\n").find((l) => l.startsWith("http://"));
            if (line === undefined) return;
            const url = new URL(line);
            done({ origin: url.origin, token: url.searchParams.get("t") ?? "", exited });
        });
        void exited.then((code) => fail(new Error(`tune exited ${code}:\n${out}\n${err}`)));
    });
}

const api = async (t: Running, path: string, body?: unknown): Promise<Response> =>
    fetch(`${t.origin}${path}`, {
        method: body === undefined ? "GET" : "POST",
        headers: { "X-Pen-Icons-Token": t.token, "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

/** Loads `dir`'s config with the packed package's loadConfig under Node: its seed and icons. */
function loadBack(dir: string): { seed: string; icons: unknown } {
    writeFileSync(
        join(dir, "load.mjs"),
        `import { loadConfig } from "pen-icons/node";
const { config } = await loadConfig(${JSON.stringify(dir)});
process.stdout.write(JSON.stringify({ seed: config.seed, icons: config.icons }));
`,
    );
    const r = spawnSync("node", ["load.mjs"], { cwd: dir, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`loading the saved config failed:\n${r.stderr}`);
    return JSON.parse(r.stdout) as { seed: string; icons: unknown };
}

/** Serves the page and workers, saves a new seed over `config`, and ends with Done. */
async function tuneAndSave(dir: string, config: string): Promise<void> {
    const t = await startTune(dir);
    const page = await fetch(`${t.origin}/`);
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toStartWith("text/html");
    const html = await page.text();
    expect(html).toContain("Pen Icons");
    // every script and stylesheet the page names is served (a wrong bundle URL would leave a blank page)
    const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map((m) => m[1] ?? "");
    expect(assets.length).toBeGreaterThanOrEqual(2);
    for (const asset of assets) {
        const r = await fetch(new URL(asset, `${t.origin}/`));
        expect({ asset, status: r.status }).toEqual({ asset, status: 200 });
    }
    for (const worker of ["worker.js", "bundle-worker.js"]) {
        const r = await fetch(`${t.origin}/${worker}`);
        expect({ worker, status: r.status }).toEqual({ worker, status: 200 });
        expect(r.headers.get("content-type")).toContain("javascript");
    }
    expect((await fetch(`${t.origin}/api/initial`)).status).toBe(403);
    const initial = (await (await api(t, "/api/initial")).json()) as TuneInitial;
    expect(initial.payload.seed).toBe("one");
    expect(initial.canSave).toBe(true);
    const revision = initial.file?.revision ?? "";
    const request = {
        payload: { ...initial.payload, seed: "two" },
        custom: [],
        revision,
    };
    const text = (await (await api(t, "/api/config-text", request)).json()) as ConfigText;
    const saved = (await (
        await api(t, "/api/save", { ...request, text: text.text })
    ).json()) as SaveResult;
    expect(saved.ok).toBe(true);
    expect(readFileSync(join(dir, config), "utf8")).toBe(text.text);
    expect(existsSync(join(dir, `${config}.bak`))).toBe(true);
    expect(loadBack(dir)).toEqual({ seed: "two", icons: { lucide: ["calendar"] } });
    expect((await api(t, "/api/done", {})).status).toBe(204);
    expect(await t.exited).toBe(0);
}

describe("pen-icons tune from the packed package under Node", () => {
    test("a .ts config importing defineConfig from pen-icons", async () => {
        const dir = project({
            "package.json": '{ "name": "app", "private": true, "type": "module" }\n',
            "pen-icons.config.ts": `import { defineConfig } from "pen-icons";

export default defineConfig({ seed: "one", icons: { lucide: ["calendar"] } });
`,
        });
        await tuneAndSave(dir, "pen-icons.config.ts");
    }, 240_000);

    test('a .js config in a "type": "commonjs" project', async () => {
        const dir = project({
            "package.json": '{ "name": "app", "private": true, "type": "commonjs" }\n',
            "pen-icons.config.js": `module.exports = { seed: "one", icons: { lucide: ["calendar"] } };\n`,
        });
        await tuneAndSave(dir, "pen-icons.config.js");
    }, 120_000);
});
