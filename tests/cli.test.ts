import { afterAll, describe, expect, test } from "bun:test";
import type { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import {
    existsSync,
    lstatSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { BRAND_LINE, main } from "../src/cli/main.js";
import { openerCommand, openUrl } from "../src/cli/open-url.js";
import { loadConfig } from "../src/config/load.js";
import { decodeTuneFragment, tunePayload } from "../src/config/url.js";
import type { TuneServer } from "../src/tune/server.js";

const repo = resolve(import.meta.dir, "..");
const temps: string[] = [];
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

function project(files: Record<string, string>): string {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-cli-"));
    temps.push(dir);
    writeFileSync(join(dir, "package.json"), '{ "name": "app", "private": true }\n');
    symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"));
    for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
    return dir;
}

/** A stand-in for the built page, so tune's tests do not depend on `bun run build` having run. */
const PAGE_DIR = mkdtempSync(join(tmpdir(), "pen-icons-page-"));
writeFileSync(
    join(PAGE_DIR, "index.html"),
    "<!doctype html><title>Pen Icons configurator</title>\n",
);
temps.push(PAGE_DIR);

async function run(
    argv: string[],
    cwd: string,
    open?: (url: string) => Promise<boolean>,
    onTuneServer?: (s: TuneServer) => void,
    configuratorDir: string = PAGE_DIR,
): Promise<{ code: number; out: string[]; err: string[]; first: string }> {
    const out: string[] = [];
    const err: string[] = [];
    const lines: string[] = [];
    const code = await main(
        argv,
        {
            out: (l) => {
                out.push(l);
                lines.push(l);
            },
            err: (l) => {
                err.push(l);
                lines.push(l);
            },
        },
        {
            cwd,
            configuratorDir,
            ...(open === undefined ? {} : { open }),
            ...(onTuneServer === undefined ? {} : { onTuneServer }),
        },
    );
    return { code, out, err, first: lines[0] ?? "" };
}

/** Tells a running tune server the page is done, as the page does: POST /api/done with the token. */
async function postDone(s: TuneServer): Promise<void> {
    const r = await fetch(`http://127.0.0.1:${s.port}/api/done`, {
        method: "POST",
        headers: { "X-Pen-Icons-Token": s.token },
    });
    if (r.status !== 204) throw new Error(`done: ${r.status}`);
}

function snapshot(dir: string): Map<string, { data: string; mtimeMs: number }> {
    const out = new Map<string, { data: string; mtimeMs: number }>();
    const walk = (rel: string): void => {
        for (const name of readdirSync(join(dir, rel)).sort()) {
            const r = rel === "" ? name : `${rel}/${name}`;
            const s = lstatSync(join(dir, r));
            if (s.isDirectory()) walk(r);
            else out.set(r, { data: readFileSync(join(dir, r), "utf8"), mtimeMs: s.mtimeMs });
        }
    };
    walk("");
    return out;
}

const URL_WITH_QUERY = "https://x/?a=1&b=2#v=1&c=abc";

describe("openerCommand", () => {
    test("each platform's opener gets the URL as one untouched last argument", () => {
        expect(openerCommand("darwin", URL_WITH_QUERY)).toEqual({
            command: "open",
            args: [URL_WITH_QUERY],
        });
        expect(openerCommand("linux", URL_WITH_QUERY)).toEqual({
            command: "xdg-open",
            args: [URL_WITH_QUERY],
        });
        expect(openerCommand("win32", URL_WITH_QUERY)).toEqual({
            command: "rundll32",
            args: ["url.dll,FileProtocolHandler", URL_WITH_QUERY],
        });
    });
});

describe("openUrl", () => {
    const fake = () => {
        const calls: unknown[][] = [];
        let unrefs = 0;
        const child = Object.assign(new EventEmitter(), { unref: () => void unrefs++ });
        const impl = ((...args: unknown[]) => {
            calls.push(args);
            return child;
        }) as unknown as typeof spawn;
        return { impl, child, calls, unrefs: () => unrefs };
    };

    test("resolves true on spawn, after unref, with no shell", async () => {
        const f = fake();
        const p = openUrl(URL_WITH_QUERY, f.impl);
        f.child.emit("spawn");
        expect(await p).toBe(true);
        expect(f.unrefs()).toBe(1);
        const expected = openerCommand(process.platform, URL_WITH_QUERY);
        expect(f.calls).toEqual([
            [expected.command, expected.args, { shell: false, detached: true, stdio: "ignore" }],
        ]);
    });

    test("resolves false on error", async () => {
        const f = fake();
        const p = openUrl(URL_WITH_QUERY, f.impl);
        f.child.emit("error", new Error("ENOENT"));
        expect(await p).toBe(false);
    });
});

const GOOD = JSON.stringify({
    icons: { lucide: ["calendar"] },
    out: { dir: "icons", targets: ["svg"] },
});

describe("main", () => {
    test("generate --check on an out-of-date directory exits 1 and writes nothing", async () => {
        const dir = project({ "pen-icons.config.json": GOOD });
        expect((await run(["generate"], dir)).code).toBe(0);
        writeFileSync(
            join(dir, "pen-icons.config.json"),
            JSON.stringify({
                icons: { lucide: ["calendar", "settings"] },
                out: { dir: "icons", targets: ["svg"] },
            }),
        );
        const before = snapshot(join(dir, "icons"));
        const r = await run(["generate", "--check"], dir);
        expect(r.code).toBe(1);
        expect(r.first).toBe(BRAND_LINE);
        expect(snapshot(join(dir, "icons"))).toEqual(before);
        expect(existsSync(join(dir, "icons/svg/lucide/settings.svg"))).toBe(false);
        // up to date after a real run
        expect((await run(["generate"], dir)).code).toBe(0);
        expect((await run(["generate", "--check"], dir)).code).toBe(0);
    });

    test("generate --check after switching the style names every icon file", async () => {
        const config = (style?: string) =>
            JSON.stringify({
                ...(style === undefined ? {} : { style }),
                icons: { lucide: ["calendar", "settings"], "tabler-filled": ["heart"] },
                out: { dir: "icons", targets: ["svg", "react", "react-native"] },
            });
        const dir = project({ "pen-icons.config.json": config() });
        expect((await run(["generate"], dir)).code).toBe(0);
        const files: string[] = [];
        const walk = (rel: string): void => {
            for (const name of readdirSync(join(dir, rel)).sort()) {
                const r = `${rel}/${name}`;
                if (lstatSync(join(dir, r)).isDirectory()) walk(r);
                // icon files sit in a pack's folder; the support files beside them do not change
                else if (r.split("/").length === 4) files.push(r);
            }
        };
        walk("icons");
        expect(files.length).toBe(9);
        writeFileSync(join(dir, "pen-icons.config.json"), config("brush"));
        const r = await run(["generate", "--check"], dir);
        expect(r.code).toBe(1);
        // named relative to out.dir
        for (const f of files) expect(r.out).toContain(`  differs: ${f.slice("icons/".length)}`);
    });

    test("generate --check names a stale declaration file", async () => {
        const dir = project({ "pen-icons.config.json": GOOD });
        const first = await run(["generate"], dir);
        expect(first.code).toBe(0);
        expect(first.out).toContain("pen-icons.d.ts written");
        writeFileSync(
            join(dir, "pen-icons.config.json"),
            JSON.stringify({
                icons: { lucide: ["calendar", "settings"] },
                out: { dir: "icons", targets: ["svg"] },
            }),
        );
        const r = await run(["generate", "--check"], dir);
        expect(r.code).toBe(1);
        expect(r.out).toContain("  differs: pen-icons.d.ts");
    });

    test("types writes the declaration beside the config; --check exits 1 when stale", async () => {
        const dir = project({
            "pen-icons.config.json": JSON.stringify({ icons: { lucide: ["calendar"] } }),
        });
        const stale = await run(["types", "--check"], dir);
        expect(stale.code).toBe(1);
        expect(stale.out).toContain("  differs: pen-icons.d.ts");
        expect(existsSync(join(dir, "pen-icons.d.ts"))).toBe(false);
        const r = await run(["types"], dir);
        expect(r.code).toBe(0);
        expect(r.first).toBe(BRAND_LINE);
        expect(r.out).toContain("pen-icons.d.ts written");
        expect(readFileSync(join(dir, "pen-icons.d.ts"), "utf8")).toContain(
            "export const LucideCalendar: PenIcon;",
        );
        expect(existsSync(join(dir, "icons"))).toBe(false);
        const current = await run(["types", "--check"], dir);
        expect(current.code).toBe(0);
        expect(current.out).toContain("pen-icons.d.ts up to date");
    });

    test("types: without icons exit 2; types false does nothing; a collision exits 1", async () => {
        const none = project({ "pen-icons.config.json": "{}" });
        const r = await run(["types"], none);
        expect(r.code).toBe(2);
        expect(r.err.join("\n")).toContain("icons: is required for types");
        const off = project({
            "pen-icons.config.json": JSON.stringify({
                icons: { lucide: ["calendar"] },
                types: false,
            }),
        });
        const o = await run(["types"], off);
        expect(o.code).toBe(0);
        expect(o.out.join("\n")).toContain("No declaration file is configured");
        expect(existsSync(join(off, "pen-icons.d.ts"))).toBe(false);
        const clash = project({
            "pen-icons.config.json": JSON.stringify({ icons: { lucide: ["a-b", "a_b"] } }),
        });
        const c = await run(["types"], clash);
        expect(c.code).toBe(1);
        expect(c.err.some((l) => l.startsWith("lucide/a-b: "))).toBe(true);
        expect(existsSync(join(clash, "pen-icons.d.ts"))).toBe(false);
    });

    test("generate prints each failure and exits 1", async () => {
        const dir = project({
            "pen-icons.config.json": JSON.stringify({
                icons: { lucide: ["calender"] },
                out: { dir: "icons", targets: ["svg"] },
            }),
        });
        const r = await run(["generate"], dir);
        expect(r.code).toBe(1);
        expect(r.err.some((l) => l.startsWith("lucide/calender: "))).toBe(true);
        expect(r.out).toContain("0 files changed, 0 removed, 0 skipped");
    });

    test("tune --no-open --port 0 serves on 127.0.0.1 until the page says done", async () => {
        const dir = project({ "pen-icons.config.json": GOOD });
        let server: TuneServer | undefined;
        const r = await run(["tune", "--no-open", "--port", "0"], dir, undefined, (s) => {
            server = s;
            void postDone(s);
        });
        expect(r.code).toBe(0);
        expect(r.first).toBe(BRAND_LINE);
        const urls = r.out.filter((l) => l.startsWith("http"));
        expect(urls).toHaveLength(1);
        const url = new URL(urls[0]!);
        expect(url.hostname).toBe("127.0.0.1");
        expect(url.searchParams.get("t")).toBe(server!.token);
        const loaded = await loadConfig(dir);
        expect(decodeTuneFragment(url.hash)).toEqual(tunePayload(loaded.config));
        expect(new URLSearchParams(url.hash.slice(1)).get("r")).toMatch(/^[0-9a-f]{64}$/);
        await expect(fetch(`http://127.0.0.1:${server!.port}/`)).rejects.toThrow();
    });

    test("tune without the built page exits 1 before serving, saying how to get it", async () => {
        const dir = project({ "pen-icons.config.json": GOOD });
        const empty = mkdtempSync(join(tmpdir(), "pen-icons-no-page-"));
        temps.push(empty);
        let served = false;
        const r = await run(["tune", "--no-open"], dir, undefined, () => (served = true), empty);
        expect(r.code).toBe(1);
        expect(served).toBe(false);
        expect(r.out.filter((l) => l.startsWith("http"))).toEqual([]);
        expect(r.err.join("\n")).toContain("configurator page is missing");
    });

    test("tune opens its URL; an opener that cannot start still serves, with a note", async () => {
        const dir = project({ "pen-icons.config.json": GOOD });
        const opened: string[] = [];
        const ok = await run(
            ["tune"],
            dir,
            async (u) => {
                opened.push(u);
                return true;
            },
            (s) => void postDone(s),
        );
        expect(ok.code).toBe(0);
        expect(opened).toHaveLength(1);
        expect(ok.out).toContain(opened[0]!);
        const failed = await run(
            ["tune"],
            dir,
            async () => false,
            (s) => void postDone(s),
        );
        expect(failed.code).toBe(0);
        expect(failed.err.join("\n")).toContain("open the URL above yourself");
    });

    test("tune without a config file serves the defaults with an empty revision", async () => {
        const dir = project({});
        const r = await run(["tune", "--no-open"], dir, undefined, (s) => void postDone(s));
        expect(r.code).toBe(0);
        const url = new URL(r.out.find((l) => l.startsWith("http"))!);
        expect(decodeTuneFragment(url.hash).style).toBe("pen");
        expect(url.hash.endsWith("&r=")).toBe(true);
    });

    test("tune --url is a usage error; --config missing.ts exits 1 without serving", async () => {
        const dir = project({ "pen-icons.config.json": GOOD });
        const u = await run(["tune", "--no-open", "--url", "http://x/"], dir);
        expect(u.code).toBe(2);
        let served = false;
        const m = await run(["tune", "--no-open", "--config", "missing.ts"], dir, undefined, () => {
            served = true;
        });
        expect(m.code).toBe(1);
        expect(m.err.join("\n")).toContain("missing.ts");
        expect(served).toBe(false);
        const p = await run(["tune", "--no-open", "--port", "x"], dir);
        expect(p.code).toBe(2);
    });

    test("generate without out, preview without icons: exit 2 naming the key", async () => {
        const noOut = project({
            "pen-icons.config.json": JSON.stringify({ icons: { lucide: ["calendar"] } }),
        });
        const g = await run(["generate"], noOut);
        expect(g.code).toBe(2);
        expect(g.err.join("\n")).toContain("out.dir: is required for generate");
        expect(g.err.join("\n")).toContain(join(noOut, "pen-icons.config.json"));
        const noIcons = project({ "pen-icons.config.json": JSON.stringify({ seed: "s" }) });
        const p = await run(["preview"], noIcons);
        expect(p.code).toBe(2);
        expect(p.err.join("\n")).toContain("icons: is required for preview");
        expect(existsSync(join(noIcons, "pen-icons-preview.html"))).toBe(false);
    });

    test("preview with icons and no out draws the sheet", async () => {
        const dir = project({
            "pen-icons.config.json": JSON.stringify({ icons: { lucide: ["calendar"] } }),
        });
        const r = await run(["preview"], dir);
        expect(r.code).toBe(0);
        expect(r.out).toContain("1 icon drawn");
        expect(existsSync(join(dir, "pen-icons-preview.html"))).toBe(true);
    });

    test("a plan 1 config with out.dir . still generates and previews", async () => {
        const dir = project({
            "pen-icons.config.json": JSON.stringify({
                icons: { lucide: ["calendar"] },
                out: { dir: ".", targets: ["svg"] },
            }),
        });
        const g = await run(["generate"], dir);
        expect(g.code).toBe(0);
        expect(
            g.out.filter(
                (l) =>
                    l ===
                    "no declaration: the default pen-icons.d.ts is inside out.dir; set types to write one",
            ),
        ).toHaveLength(1);
        expect(existsSync(join(dir, "svg/lucide/calendar.svg"))).toBe(true);
        expect((await run(["preview"], dir)).code).toBe(0);
    });

    test("an invalid config exits 2 and prints the key path", async () => {
        const dir = project({
            "pen-icons.config.json": JSON.stringify({
                settings: { wobbel: 1 },
                icons: { lucide: ["calendar"] },
                out: { dir: "icons", targets: ["svg"] },
            }),
        });
        const r = await run(["generate"], dir);
        expect(r.code).toBe(2);
        expect(r.err.join("\n")).toContain("settings.wobbel");
        expect(r.first).toBe(BRAND_LINE);
    });

    test("a malformed JSON config exits 2 and names the file", async () => {
        const dir = project({ "pen-icons.config.json": "{ icons: " });
        const r = await run(["generate"], dir);
        expect(r.code).toBe(2);
        expect(r.err.join("\n")).toContain("pen-icons.config.json");
    });

    test("a .ts config that throws: tune exits 1 without serving and names the file", async () => {
        const dir = project({
            "pen-icons.config.ts": 'throw new Error("boom");\nexport default {};\n',
        });
        const r = await run(["tune", "--no-open"], dir);
        expect(r.code).toBe(1);
        expect(r.err.join("\n")).toContain("pen-icons.config.ts");
    }, 30_000);

    test("usage: no command, an unknown command or option, an option of another command", async () => {
        const dir = project({ "pen-icons.config.json": GOOD });
        for (const argv of [
            [],
            ["draw"],
            ["generate", "--wat"],
            ["generate", "--url", "http://x/"],
            ["tune", "--check"],
        ]) {
            const r = await run(argv, dir);
            expect(r.code).toBe(2);
            expect(r.first).toBe(BRAND_LINE);
        }
    });

    test("--help and --version", async () => {
        const dir = project({});
        const help = await run(["--help"], dir);
        expect(help.code).toBe(0);
        expect(help.first).toBe(BRAND_LINE);
        expect(help.out.join("\n")).toContain("pen-icons generate");
        const version = await run(["--version"], dir);
        expect(version.code).toBe(0);
        const pkg = JSON.parse(readFileSync(join(repo, "package.json"), "utf8")) as {
            version: string;
        };
        expect(version.out).toEqual([BRAND_LINE, pkg.version]);
    });
});
