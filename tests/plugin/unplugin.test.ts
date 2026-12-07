// The bundler plugin through Vite's JavaScript API: virtual modules, one module per icon, `?url` assets, the licence
// notice, mode B and the declaration file in production builds.

import { afterAll, describe, expect, test } from "bun:test";
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    realpathSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build, createServer, type Plugin, type Rollup } from "vite";
import { generate } from "../../src/generate/run.js";
import { createIconServer } from "../../src/plugin/server.js";
import { parseSpecifier } from "../../src/plugin/specifier.js";
import { penIcons as vitePlugin } from "../../src/vite.js";

const repo = resolve(import.meta.dir, "../..");
const temps: string[] = [];
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

const LICENCE = "/*! lucide icon via lucide-static@1.86.0 (ISC), drawn by Pen Icons";
const PREFIX = "\0pen-icons:";

/** A project with the packs and React linked, `files` written and, unless undefined, a JSON config. */
function project(
    config: Record<string, unknown> | undefined,
    files: Record<string, string>,
): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "pen-icons-unplugin-")));
    temps.push(dir);
    mkdirSync(join(dir, "node_modules"));
    for (const pkg of ["lucide-static", "@tabler", "react", "@types"])
        symlinkSync(join(repo, "node_modules", pkg), join(dir, "node_modules", pkg));
    writeFileSync(
        join(dir, "package.json"),
        '{ "name": "app", "private": true, "type": "module" }\n',
    );
    if (config !== undefined)
        writeFileSync(join(dir, "pen-icons.config.json"), JSON.stringify(config));
    for (const [name, content] of Object.entries(files)) {
        mkdirSync(join(dir, name, ".."), { recursive: true });
        writeFileSync(join(dir, name), content);
    }
    return dir;
}

const CONFIG = { seed: "unplugin", icons: { lucide: ["calendar"], "tabler-filled": ["heart"] } };

const quiet = { logLevel: "silent" as const, configFile: false as const };

/** A production SSR build of `entry` (an ES module bundle for Node); `write` false keeps it in memory. */
async function ssrBuild(
    dir: string,
    entry: string,
    opts: { plugin?: Plugin; write?: boolean; outDir?: string } = {},
): Promise<Rollup.RollupOutput> {
    const out = await build({
        ...quiet,
        root: dir,
        plugins: [opts.plugin ?? vitePlugin()],
        build: {
            ssr: entry,
            write: opts.write ?? false,
            outDir: opts.outDir ?? "dist",
            emptyOutDir: true,
            minify: false,
            // Vite drops every asset of an SSR build without it, the notice included
            ssrEmitAssets: true,
        },
    });
    if (Array.isArray(out) || !("output" in out)) throw new Error("expected one build output");
    return out;
}

const chunks = (out: Rollup.RollupOutput): Rollup.OutputChunk[] =>
    out.output.filter((o): o is Rollup.OutputChunk => o.type === "chunk");
const assets = (out: Rollup.RollupOutput): Rollup.OutputAsset[] =>
    out.output.filter((o): o is Rollup.OutputAsset => o.type === "asset");

/** The ids of the bundle's Pen Icons modules for `key` (Task 9's count rule). */
function penModules(out: Rollup.RollupOutput, key: string): string[] {
    const ids = chunks(out).flatMap((c) => Object.keys(c.modules));
    return ids.filter((id) => {
        if (!id.startsWith(PREFIX)) return false;
        const p = parseSpecifier(`pen-icons/${id.slice(PREFIX.length)}`);
        return p !== undefined && p.kind === "icon" && `react/${p.pack}/${p.name}` === key;
    });
}

const code = (out: Rollup.RollupOutput): string =>
    chunks(out)
        .map((c) => c.code)
        .join("\n");

/** The rejection of `p`, as an Error. */
async function rejection(p: Promise<unknown>): Promise<Error> {
    try {
        await p;
    } catch (e) {
        if (e instanceof Error) return e;
        throw e;
    }
    throw new Error("resolved");
}

/** The messages of a build error: each error of an aggregate (Rolldown), or the error's own. */
function messages(e: Error): string[] {
    const errors: unknown = "errors" in e ? e.errors : undefined;
    if (!Array.isArray(errors)) return [e.message];
    return errors.map((x: unknown) => (x instanceof Error ? x.message : String(x)));
}

/** The calendar's first path value, as served. */
async function calendarPath(dir: string): Promise<string> {
    const s = createIconServer({ root: dir, log: () => undefined });
    const spec = "pen-icons/svg/lucide/calendar";
    const parsed = parseSpecifier(spec);
    if (parsed === undefined) throw new Error("not ours");
    const served = await s.load(spec, parsed, "esm");
    if (!("code" in served)) throw new Error("not code");
    const m = /\bd=\\"([^\\]+)\\"/.exec(served.code);
    if (m?.[1] === undefined) throw new Error("no path");
    return m[1];
}

describe("the Pen Icons Vite plugin, in builds", () => {
    test("both prefixes give one module, with its licence comment and drawing", async () => {
        const dir = project(CONFIG, {
            "entry.mjs":
                'import A from "pen-icons/react/lucide/calendar";\nimport B from "~pen-icons/react/lucide/calendar";\nexport const same = A === B;\nexport { A };\n',
        });
        const out = await ssrBuild(dir, "entry.mjs", { write: true });
        expect(penModules(out, "react/lucide/calendar")).toHaveLength(1);
        const js = code(out);
        expect(js).toContain(LICENCE);
        const path = await calendarPath(dir);
        expect(js).toContain(`d: "${path}"`);
        const built = (await import(pathToFileURL(join(dir, "dist/entry.js")).href)) as {
            same: boolean;
        };
        expect(built.same).toBe(true);
    }, 60_000);

    test("the barrel's exports are the per-icon modules", async () => {
        const dir = project(CONFIG, {
            "entry.mjs":
                'import A from "pen-icons/react/lucide/calendar";\nimport { LucideCalendar } from "pen-icons/react";\nimport { LucideCalendar as T } from "~pen-icons/react";\nexport const same = A === LucideCalendar && A === T;\n',
        });
        const out = await ssrBuild(dir, "entry.mjs", { write: true });
        expect(penModules(out, "react/lucide/calendar")).toHaveLength(1);
        const built = (await import(pathToFileURL(join(dir, "dist/entry.js")).href)) as {
            same: boolean;
        };
        expect(built.same).toBe(true);
    }, 60_000);

    test("?url in a client build emits the licensed SVG asset and names it", async () => {
        const dir = project(CONFIG, {
            "index.html": '<script type="module" src="/main.mjs"></script>\n',
            "main.mjs":
                'import url from "pen-icons/svg/lucide/calendar?url";\ndocument.body.dataset.url = url;\n',
        });
        const out = await build({
            ...quiet,
            root: dir,
            plugins: [vitePlugin()],
            build: { write: false, minify: false },
        });
        if (Array.isArray(out) || !("output" in out)) throw new Error("expected one output");
        const svgs = assets(out).filter((a) => a.fileName.endsWith(".svg"));
        expect(svgs).toHaveLength(1);
        const [svg] = svgs;
        const s = createIconServer({ root: dir, log: () => undefined });
        const spec = "pen-icons/svg/lucide/calendar?url";
        const parsed = parseSpecifier(spec);
        if (parsed === undefined || svg === undefined) throw new Error("unreachable");
        const served = await s.load(spec, parsed, "esm");
        if (!("asset" in served)) throw new Error("not an asset");
        expect(String(svg.source)).toBe(served.asset.source);
        expect(code(out)).toMatch(
            new RegExp(`["'\`][^"'\`]*${svg.fileName.replace(/[.]/g, "\\.")}["'\`]`),
        );
    }, 60_000);

    test("the notice names the packs this bundle renders, per build", async () => {
        const dir = project(CONFIG, {
            "both.mjs":
                'import A from "pen-icons/react/lucide/calendar";\nimport H from "pen-icons/react/tabler-filled/heart";\nexport { A, H };\n',
            "lucide.mjs": 'import A from "pen-icons/react/lucide/calendar";\nexport { A };\n',
            "unused.mjs":
                'import A from "pen-icons/react/lucide/calendar";\nimport H from "pen-icons/react/tabler-filled/heart";\nexport { A };\n',
        });
        const notice = (out: Rollup.RollupOutput): string => {
            const a = assets(out).find((x) => x.fileName === "pen-icons-NOTICE.md");
            if (a === undefined) throw new Error("no notice");
            return String(a.source);
        };
        const plugin = vitePlugin();
        const both = notice(await ssrBuild(dir, "both.mjs", { plugin }));
        expect(both).toContain("## lucide");
        expect(both).toContain("## tabler-filled");
        const second = notice(await ssrBuild(dir, "lucide.mjs", { plugin }));
        expect(second).toContain("## lucide");
        expect(second).not.toContain("## tabler-filled");
        const unused = notice(await ssrBuild(dir, "unused.mjs"));
        expect(unused).toContain("## lucide");
        expect(unused).not.toContain("## tabler-filled");
    }, 60_000);

    test("a misspelt icon and a malformed query fail the build with their messages", async () => {
        const dir = project(CONFIG, {
            "typo.mjs": 'import A from "pen-icons/react/lucide/calender";\nexport { A };\n',
            "query.mjs": 'import u from "pen-icons/svg/lucide/x?url=1";\nexport { u };\n',
        });
        const typo = await rejection(ssrBuild(dir, "typo.mjs"));
        expect(messages(typo)).toEqual([
            'pen-icons/react/lucide/calender: the lucide pack has no icon "calender"',
        ]);
        const query = await rejection(ssrBuild(dir, "query.mjs"));
        expect(messages(query)).toEqual(["pen-icons/svg/lucide/x?url=1: url takes no value"]);
    }, 60_000);

    test("a production build writes no declaration file", async () => {
        const dir = project(CONFIG, {
            "entry.mjs":
                'import { LucideCalendar } from "pen-icons/react";\nexport { LucideCalendar };\n',
        });
        await ssrBuild(dir, "entry.mjs", { write: true });
        expect(existsSync(join(dir, "pen-icons.d.ts"))).toBe(false);
    }, 60_000);
});

describe("mode B in production builds", () => {
    const MODE_B = { ...CONFIG, out: { dir: "./generated", targets: ["react"] } };
    const ENTRY = { "entry.mjs": "export const x = 1;\n" };

    test("generate: true writes out.dir and no declaration, whatever CI says", async () => {
        for (const ci of [undefined, "1"]) {
            const dir = project(MODE_B, ENTRY);
            const before = process.env.CI;
            if (ci === undefined) delete process.env.CI;
            else process.env.CI = ci;
            try {
                await ssrBuild(dir, "entry.mjs", { plugin: vitePlugin({ generate: true }) });
            } finally {
                if (before === undefined) delete process.env.CI;
                else process.env.CI = before;
            }
            expect(existsSync(join(dir, "generated/react/lucide/calendar.tsx"))).toBe(true);
            expect(existsSync(join(dir, "pen-icons.d.ts"))).toBe(false);
            const check = await generate({ cwd: dir, check: true, declaration: "skip" });
            expect(check.changed).toEqual([]);
        }
    }, 60_000);

    test('generate: "check" fails on a stale out.dir naming the path, and writes nothing', async () => {
        for (const ci of [undefined, "1"]) {
            const dir = project(MODE_B, ENTRY);
            await generate({ cwd: dir, check: false });
            const file = join(dir, "generated/react/lucide/calendar.tsx");
            const stale = `${readFileSync(file, "utf8")}// edited\n`;
            writeFileSync(file, stale);
            const listing = readdirSync(dir).sort();
            const before = process.env.CI;
            if (ci === undefined) delete process.env.CI;
            else process.env.CI = ci;
            let error: Error;
            try {
                error = await rejection(
                    ssrBuild(dir, "entry.mjs", { plugin: vitePlugin({ generate: "check" }) }),
                );
            } finally {
                if (before === undefined) delete process.env.CI;
                else process.env.CI = before;
            }
            expect(error.message).toContain("differs: generated/react/lucide/calendar.tsx");
            expect(readFileSync(file, "utf8")).toBe(stale);
            expect(readdirSync(dir).sort()).toEqual(listing);
        }
    }, 60_000);

    test('generate: "check" fails on a stale declaration, naming it', async () => {
        const dir = project(MODE_B, ENTRY);
        await generate({ cwd: dir, check: false });
        const declaration = join(dir, "pen-icons.d.ts");
        const stale = `${readFileSync(declaration, "utf8")}// edited\n`;
        writeFileSync(declaration, stale);
        const error = await rejection(
            ssrBuild(dir, "entry.mjs", { plugin: vitePlugin({ generate: "check" }) }),
        );
        expect(error.message).toContain("differs: pen-icons.d.ts");
        expect(readFileSync(declaration, "utf8")).toBe(stale);
    }, 60_000);

    test("generate: true with an absent declaration writes the outputs, not the declaration", async () => {
        const dir = project(MODE_B, ENTRY);
        await ssrBuild(dir, "entry.mjs", {
            plugin: vitePlugin({ generate: true }),
            write: true,
        });
        expect(existsSync(join(dir, "generated/pen-icons.manifest.json"))).toBe(true);
        expect(existsSync(join(dir, "pen-icons.d.ts"))).toBe(false);
    }, 60_000);
});

describe("files Pen Icons emits into an output folder", () => {
    const HAND = "Hand-written.\n";

    test("a ?url asset never replaces a file at its stable name, which is kept byte for byte", async () => {
        const dir = project(CONFIG, {
            "index.html": '<script type="module" src="/main.mjs"></script>\n',
            "main.mjs":
                'import url from "pen-icons/svg/lucide/calendar?url";\ndocument.body.dataset.url = url;\n',
            "dist/lucide-calendar.svg": HAND,
        });
        const error = await rejection(
            build({
                ...quiet,
                root: dir,
                plugins: [vitePlugin()],
                build: {
                    emptyOutDir: false,
                    rolldownOptions: { output: { assetFileNames: "[name][extname]" } },
                },
            }),
        );
        expect(messages(error).join("\n")).toContain(
            "lucide-calendar.svg exists with other content",
        );
        expect(readFileSync(join(dir, "dist/lucide-calendar.svg"), "utf8")).toBe(HAND);
    }, 60_000);

    test("a write: false build leaves an earlier disk build's notice alone", async () => {
        const dir = project(CONFIG, {
            "icons.mjs": 'import A from "pen-icons/react/lucide/calendar";\nexport { A };\n',
            "plain.mjs": "export const x = 1;\n",
        });
        await ssrBuild(dir, "icons.mjs", { write: true });
        const notice = readFileSync(join(dir, "dist/pen-icons-NOTICE.md"), "utf8");
        await ssrBuild(dir, "plain.mjs", { write: false });
        expect(readFileSync(join(dir, "dist/pen-icons-NOTICE.md"), "utf8")).toBe(notice);
    }, 60_000);

    test("a stale notice reached through a symlinked output folder is not removed", async () => {
        const dir = project(CONFIG, {
            "icons.mjs": 'import A from "pen-icons/react/lucide/calendar";\nexport { A };\n',
            "plain.mjs": "export const x = 1;\n",
        });
        await ssrBuild(dir, "icons.mjs", { write: true, outDir: "real" });
        symlinkSync(join(dir, "real"), join(dir, "dist"));
        const notice = readFileSync(join(dir, "real/pen-icons-NOTICE.md"), "utf8");
        const out = await build({
            ...quiet,
            root: dir,
            plugins: [vitePlugin()],
            build: { ssr: "plain.mjs", outDir: "dist", emptyOutDir: false, ssrEmitAssets: true },
        });
        expect(out).toBeDefined();
        expect(readFileSync(join(dir, "real/pen-icons-NOTICE.md"), "utf8")).toBe(notice);
    }, 60_000);

    test("an output dir relative to the working directory is the one checked", async () => {
        const dir = project(CONFIG, {
            "app/icons.mjs": 'import A from "pen-icons/react/lucide/calendar";\nexport { A };\n',
            "out/pen-icons-NOTICE.md": HAND,
        });
        const cwd = process.cwd();
        process.chdir(dir);
        let error: Error;
        try {
            error = await rejection(
                build({
                    ...quiet,
                    root: join(dir, "app"),
                    plugins: [vitePlugin()],
                    build: {
                        ssr: "icons.mjs",
                        ssrEmitAssets: true,
                        emptyOutDir: false,
                        rolldownOptions: { output: { dir: "out" } },
                    },
                }),
            );
        } finally {
            process.chdir(cwd);
        }
        expect(messages(error).join("\n")).toContain(join(dir, "out/pen-icons-NOTICE.md"));
        expect(readFileSync(join(dir, "out/pen-icons-NOTICE.md"), "utf8")).toBe(HAND);
    }, 60_000);

    test("a notice another plugin emits in generateBundle fails an in-memory build", async () => {
        const dir = project(CONFIG, {
            "icons.mjs": 'import A from "pen-icons/react/lucide/calendar";\nexport { A };\n',
        });
        const other: Plugin = {
            name: "other-notice",
            generateBundle() {
                this.emitFile({ type: "asset", fileName: "pen-icons-NOTICE.md", source: HAND });
            },
        };
        const error = await rejection(
            build({
                ...quiet,
                root: dir,
                plugins: [vitePlugin(), other],
                build: { ssr: "icons.mjs", write: false, ssrEmitAssets: true },
            }),
        );
        expect(messages(error).join("\n")).toContain(
            "pen-icons-NOTICE.md is already an output of this build",
        );
    }, 60_000);

    test("a load failure names the specifier as written", async () => {
        const dir = project(CONFIG, {
            "typo.mjs": 'import A from "~pen-icons/react/lucide/calender";\nexport { A };\n',
        });
        const error = await rejection(ssrBuild(dir, "typo.mjs"));
        expect(messages(error)).toEqual([
            '~pen-icons/react/lucide/calender: the lucide pack has no icon "calender"',
        ]);
    }, 60_000);
});

describe("mode B in Vite's dev server (plan 2 review)", () => {
    test("a failed run fails what generate wrote and missing outputs, not the app's own files beside them", async () => {
        const good = {
            seed: "unplugin",
            icons: { lucide: ["calendar"] },
            out: { dir: ".", targets: ["react"] },
        };
        const dir = project(good, {
            "src/main.mjs": 'export const ok = "app";\n',
            // the app's own file in a target folder
            "react/app.mjs": 'export const own = "mine";\n',
        });
        await generate({ cwd: dir, check: false });
        expect(existsSync(join(dir, "react/lucide/calendar.tsx"))).toBe(true);
        writeFileSync(
            join(dir, "pen-icons.config.json"),
            JSON.stringify({ ...good, icons: { lucide: ["calendar", "calender"] } }),
        );
        const server = await createServer({
            ...quiet,
            root: dir,
            plugins: [vitePlugin({ generate: true })],
            server: { middlewareMode: true, watch: null, hmr: false },
            appType: "custom",
        });
        try {
            expect((await server.ssrLoadModule("/src/main.mjs")).ok).toBe("app");
            expect((await server.ssrLoadModule("/react/app.mjs")).own).toBe("mine");
            for (const id of ["/react/lucide/calendar.tsx", "/react/lucide/bell"]) {
                const e = await rejection(server.ssrLoadModule(id));
                expect({ id, named: e.message.includes("calender") }).toEqual({ id, named: true });
            }
        } finally {
            await server.close();
        }
    }, 60_000);
});
