import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
    chmodSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { loadConfig } from "../../src/config/load.js";
import type {
    ConfigText,
    PackInfo,
    SaveResult,
    TuneInitial,
    TunePayload,
} from "../../src/index.js";
import { type ApiResponse, handleApi, type TuneContext } from "../../src/tune/api.js";
import { type ProjectHooks, projectContext } from "../../src/tune/project.js";
import { stubPenIcons } from "../stub-package.js";

const repo = resolve(import.meta.dir, "../..");
const temps: string[] = [];
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

let umask = 0;
beforeEach(() => {
    umask = process.umask(0o022);
});
afterEach(() => {
    process.umask(umask);
});

/**
 * A temp project: the packs from this repo's node_modules (each package linked), a stub `pen-icons` so written `.ts`
 * configs load, and `files` (paths relative to the project).
 */
function project(files: Record<string, string> = {}): string {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-tune-"));
    temps.push(dir);
    writeFileSync(join(dir, "package.json"), '{ "name": "app", "private": true }\n');
    mkdirSync(join(dir, "node_modules", "@tabler"), { recursive: true });
    symlinkSync(
        join(repo, "node_modules", "lucide-static"),
        join(dir, "node_modules", "lucide-static"),
    );
    symlinkSync(
        join(repo, "node_modules", "@tabler", "icons"),
        join(dir, "node_modules", "@tabler", "icons"),
    );
    stubPenIcons(dir);
    for (const [name, text] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, name)), { recursive: true });
        writeFileSync(join(dir, name), text);
    }
    return dir;
}

const JSON_CONFIG = `${JSON.stringify({ seed: "s1", icons: { lucide: ["calendar"] } }, null, 4)}\n`;

const TS_WITH_SEED = `import { defineConfig } from "pen-icons";
import { seed } from "./seed.ts";

export default defineConfig({ seed, icons: { lucide: ["calendar"] } });
`;

const call = (ctx: TuneContext, method: string, path: string, body = ""): Promise<ApiResponse> =>
    handleApi(ctx, method, path, body);

async function getInitial(ctx: TuneContext): Promise<TuneInitial> {
    const r = await call(ctx, "GET", "/api/initial");
    expect(r.status).toBe(200);
    return JSON.parse(r.body) as TuneInitial;
}

const revisionOf = (i: TuneInitial): string => i.file?.revision ?? "";

const reseeded = (i: TuneInitial, seed: string): TunePayload => ({ ...i.payload, seed });

async function configText(
    ctx: TuneContext,
    payload: TunePayload,
    revision: string,
    custom: string[] | "*" = [],
): Promise<ApiResponse> {
    return call(ctx, "POST", "/api/config-text", JSON.stringify({ payload, custom, revision }));
}

async function save(
    ctx: TuneContext,
    payload: TunePayload,
    revision: string,
    text: string,
    custom: string[] | "*" = [],
): Promise<SaveResult> {
    const r = await call(
        ctx,
        "POST",
        "/api/save",
        JSON.stringify({ payload, custom, revision, text }),
    );
    return JSON.parse(r.body) as SaveResult;
}

/** The text config-text gives for `payload`, asserting it answered 200. */
async function textFor(ctx: TuneContext, payload: TunePayload, revision: string): Promise<string> {
    const r = await configText(ctx, payload, revision);
    expect(r.status).toBe(200);
    return (JSON.parse(r.body) as ConfigText).text;
}

const names = (dir: string): string[] => readdirSync(dir).sort();

const mode = (path: string): number => statSync(path).mode & 0o777;

describe("handleApi over a project", () => {
    test("initial of a .json config: its payload, the json format and a 64-hex revision", async () => {
        const dir = project({ "pen-icons.config.json": JSON_CONFIG });
        const ctx = await projectContext(dir);
        const i = await getInitial(ctx);
        expect(i.payload.seed).toBe("s1");
        expect(i.payload.icons).toEqual({ lucide: ["calendar"] });
        expect(i.file?.format).toBe("json");
        expect(i.file?.name).toBe("pen-icons.config.json");
        expect(i.file?.revision).toMatch(/^[0-9a-f]{64}$/);
        expect(i.custom).toEqual([]);
        expect(i.customDir).toBeNull();
        expect(i.targets).toEqual(["svg"]);
        expect(i.canSave).toBe(true);
        expect(i.generator).toMatch(/^pen-icons@/);
    });

    test("packs, svg, unknown routes, wrong methods and bad icon paths", async () => {
        const dir = project({ "pen-icons.config.json": JSON_CONFIG });
        const ctx = await projectContext(dir);
        const packs = JSON.parse((await call(ctx, "GET", "/api/packs")).body) as PackInfo[];
        const lucide = packs.find((p) => p.id === "lucide");
        expect(lucide?.names).toContain("calendar");
        expect(lucide?.error).toBeNull();
        expect(packs.map((p) => p.id)).toEqual(["lucide", "tabler", "tabler-filled"]);
        const svg = await call(ctx, "GET", "/api/svg/lucide/calendar");
        expect(svg.status).toBe(200);
        expect(svg.type).toStartWith("image/svg+xml");
        expect(svg.body).toBe(
            readFileSync(join(repo, "node_modules/lucide-static/icons/calendar.svg"), "utf8"),
        );
        expect((await call(ctx, "GET", "/api/svg/lucide/..%2Fx")).status).toBe(404);
        expect((await call(ctx, "GET", "/api/svg/nope/x")).status).toBe(404);
        expect((await call(ctx, "GET", "/api/svg/lucide/no-such-icon")).status).toBe(404);
        expect((await call(ctx, "GET", "/api/nothing")).status).toBe(404);
        expect((await call(ctx, "PUT", "/api/save")).status).toBe(405);
        expect((await call(ctx, "POST", "/api/initial")).status).toBe(405);
        const bad = await call(ctx, "POST", "/api/config-text", "{}");
        expect(bad.status).toBe(400);
        expect(bad.body).toContain("payload");
        expect((await call(ctx, "POST", "/api/save", "not json")).status).toBe(400);
    });

    test("a save writes the confirmed text, backs up the old file, and changes the revision", async () => {
        const dir = project({ "pen-icons.config.json": JSON_CONFIG });
        const ctx = await projectContext(dir);
        const i = await getInitial(ctx);
        const payload = reseeded(i, "s2");
        const text = await textFor(ctx, payload, revisionOf(i));
        const r = await save(ctx, payload, revisionOf(i), text);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(r.path).toBe(join(dir, "pen-icons.config.json"));
        expect(r.backup).toBe(join(dir, "pen-icons.config.json.bak"));
        expect(readFileSync(join(dir, "pen-icons.config.json"), "utf8")).toBe(text);
        expect(readFileSync(join(dir, "pen-icons.config.json.bak"), "utf8")).toBe(JSON_CONFIG);
        const after = await getInitial(ctx);
        expect(after.payload.seed).toBe("s2");
        expect(revisionOf(after)).not.toBe(revisionOf(i));
        expect(r.revision).toBe(revisionOf(after));
    });

    test("an existing .bak stays as it is; the backup goes to .bak-2", async () => {
        const dir = project({
            "pen-icons.config.json": JSON_CONFIG,
            "pen-icons.config.json.bak": "older",
        });
        const ctx = await projectContext(dir);
        const i = await getInitial(ctx);
        const payload = reseeded(i, "s2");
        const r = await save(
            ctx,
            payload,
            revisionOf(i),
            await textFor(ctx, payload, revisionOf(i)),
        );
        expect(r.ok && r.backup).toBe(join(dir, "pen-icons.config.json.bak-2"));
        expect(readFileSync(join(dir, "pen-icons.config.json.bak"), "utf8")).toBe("older");
        expect(readFileSync(join(dir, "pen-icons.config.json.bak-2"), "utf8")).toBe(JSON_CONFIG);
    });

    test("a stale revision, or a text config-text would not give, is changed and writes nothing", async () => {
        const dir = project({ "pen-icons.config.json": JSON_CONFIG });
        const ctx = await projectContext(dir);
        const i = await getInitial(ctx);
        const payload = reseeded(i, "s2");
        const text = await textFor(ctx, payload, revisionOf(i));
        const before = names(dir);
        const stale = await save(ctx, payload, "0".repeat(64), text);
        expect(stale).toMatchObject({ ok: false, reason: "changed" });
        const other = await save(ctx, payload, revisionOf(i), `${text} `);
        expect(other).toMatchObject({ ok: false, reason: "changed" });
        expect(names(dir)).toEqual(before);
        expect(readFileSync(join(dir, "pen-icons.config.json"), "utf8")).toBe(JSON_CONFIG);
        const conflict = await configText(ctx, payload, "0".repeat(64));
        expect(conflict.status).toBe(409);
    });

    test("an imported file that changes before config-text is 409; between it and save, changed", async () => {
        const dir = project({
            "pen-icons.config.ts": TS_WITH_SEED,
            "seed.ts": 'export const seed = "one";\n',
        });
        const ctx = await projectContext(dir);
        const i = await getInitial(ctx);
        expect(i.payload.seed).toBe("one");
        writeFileSync(join(dir, "seed.ts"), 'export const seed = "two";\n');
        expect((await configText(ctx, reseeded(i, "x"), revisionOf(i))).status).toBe(409);
        const j = await getInitial(ctx);
        expect(j.payload.seed).toBe("two");
        const payload = reseeded(j, "x");
        const text = await textFor(ctx, payload, revisionOf(j));
        writeFileSync(join(dir, "seed.ts"), 'export const seed = "three";\n');
        const before = names(dir);
        expect(await save(ctx, payload, revisionOf(j), text)).toMatchObject({
            ok: false,
            reason: "changed",
        });
        expect(names(dir)).toEqual(before);
        expect(readFileSync(join(dir, "pen-icons.config.ts"), "utf8")).toBe(TS_WITH_SEED);
    }, 60_000);

    test("an edit just before the commit: changed, the edit survives, no temp file or backup is left", async () => {
        const dir = project({ "pen-icons.config.json": JSON_CONFIG });
        const edited = JSON.stringify({ seed: "theirs" });
        const ctx = await projectContext(dir, undefined, {
            beforeCommit: async () => writeFileSync(join(dir, "pen-icons.config.json"), edited),
        });
        const i = await getInitial(ctx);
        const payload = reseeded(i, "s2");
        const text = await textFor(ctx, payload, revisionOf(i));
        const before = names(dir);
        expect(await save(ctx, payload, revisionOf(i), text)).toMatchObject({
            ok: false,
            reason: "changed",
        });
        expect(readFileSync(join(dir, "pen-icons.config.json"), "utf8")).toBe(edited);
        expect(names(dir)).toEqual(before);
    });

    test("a beforeCommit hook that throws on a project without a config leaves no file behind", async () => {
        const dir = project();
        const ctx = await projectContext(dir, undefined, {
            beforeCommit: async () => {
                throw new Error("boom");
            },
        });
        const i = await getInitial(ctx);
        const text = await textFor(ctx, i.payload, "");
        const before = names(dir);
        const r = await call(
            ctx,
            "POST",
            "/api/save",
            JSON.stringify({ payload: i.payload, custom: [], revision: "", text }),
        );
        expect(r.status).toBe(500);
        expect(r.body).toContain("boom");
        expect(names(dir)).toEqual(before);
        expect(existsSync(join(dir, "pen-icons.config.ts"))).toBe(false);
    });

    test("two saves started together with the same revision: one ok, one changed", async () => {
        const dir = project({ "pen-icons.config.json": JSON_CONFIG });
        const ctx = await projectContext(dir);
        const i = await getInitial(ctx);
        const a = reseeded(i, "a");
        const b = reseeded(i, "b");
        const [ta, tb] = [
            await textFor(ctx, a, revisionOf(i)),
            await textFor(ctx, b, revisionOf(i)),
        ];
        const results = await Promise.all([
            save(ctx, a, revisionOf(i), ta),
            save(ctx, b, revisionOf(i), tb),
        ]);
        expect(results.filter((r) => r.ok)).toHaveLength(1);
        expect(results.filter((r) => !r.ok && r.reason === "changed")).toHaveLength(1);
    });

    test("a config that is a symlink is invalid and nothing is written", async () => {
        const dir = project({ "real.json": JSON_CONFIG });
        symlinkSync(join(dir, "real.json"), join(dir, "pen-icons.config.json"));
        const ctx = await projectContext(dir);
        const i = await getInitial(ctx);
        const payload = reseeded(i, "s2");
        const text = await textFor(ctx, payload, revisionOf(i));
        const before = names(dir);
        expect(await save(ctx, payload, revisionOf(i), text)).toMatchObject({
            ok: false,
            reason: "invalid",
        });
        expect(names(dir)).toEqual(before);
        expect(readFileSync(join(dir, "real.json"), "utf8")).toBe(JSON_CONFIG);
    });

    test("a 0o600 config stays 0o600 and its backup is 0o600", async () => {
        const dir = project({ "pen-icons.config.json": JSON_CONFIG });
        chmodSync(join(dir, "pen-icons.config.json"), 0o600);
        const ctx = await projectContext(dir);
        const i = await getInitial(ctx);
        const payload = reseeded(i, "s2");
        const r = await save(
            ctx,
            payload,
            revisionOf(i),
            await textFor(ctx, payload, revisionOf(i)),
        );
        expect(r.ok).toBe(true);
        expect(mode(join(dir, "pen-icons.config.json"))).toBe(0o600);
        expect(mode(join(dir, "pen-icons.config.json.bak"))).toBe(0o600);
    });

    test("a mode change just before the commit is what the published file gets", async () => {
        const dir = project({ "pen-icons.config.json": JSON_CONFIG });
        chmodSync(join(dir, "pen-icons.config.json"), 0o644);
        const ctx = await projectContext(dir, undefined, {
            beforeCommit: async () => chmodSync(join(dir, "pen-icons.config.json"), 0o600),
        });
        const i = await getInitial(ctx);
        const payload = reseeded(i, "s2");
        const r = await save(
            ctx,
            payload,
            revisionOf(i),
            await textFor(ctx, payload, revisionOf(i)),
        );
        expect(r.ok).toBe(true);
        expect(mode(join(dir, "pen-icons.config.json"))).toBe(0o600);
    });

    test("a config file that takes precedence appears during the last check: changed", async () => {
        const dir = project({ "pen-icons.config.json": JSON_CONFIG });
        let armed = false;
        const ctx = await projectContext(dir, undefined, {
            beforeCommit: async () => {
                armed = true;
            },
            checkedPass: async () => {
                if (!armed) return;
                armed = false;
                writeFileSync(
                    join(dir, "pen-icons.config.ts"),
                    'export default { seed: "other" };\n',
                );
            },
        });
        const i = await getInitial(ctx);
        const payload = reseeded(i, "s2");
        const text = await textFor(ctx, payload, revisionOf(i));
        expect(await save(ctx, payload, revisionOf(i), text)).toMatchObject({
            ok: false,
            reason: "changed",
        });
        expect(readFileSync(join(dir, "pen-icons.config.json"), "utf8")).toBe(JSON_CONFIG);
    }, 60_000);

    test("an edit right after the commit: ok, but no revision for the other writer's text", async () => {
        const dir = project({ "pen-icons.config.json": JSON_CONFIG });
        const theirs = `${JSON.stringify({ seed: "theirs" })}\n`;
        const ctx = await projectContext(dir, undefined, {
            afterCommit: async () => writeFileSync(join(dir, "pen-icons.config.json"), theirs),
        });
        const i = await getInitial(ctx);
        const payload = reseeded(i, "s2");
        const text = await textFor(ctx, payload, revisionOf(i));
        const r = await save(ctx, payload, revisionOf(i), text);
        expect(r).toMatchObject({ ok: true, revision: null });
    });

    test("an afterCommit failure is ok with revision null; the text and backup are in place", async () => {
        const dir = project({ "pen-icons.config.json": JSON_CONFIG });
        const ctx = await projectContext(dir, undefined, {
            afterCommit: async () => {
                throw new Error("cannot read back");
            },
        });
        const i = await getInitial(ctx);
        const payload = reseeded(i, "s2");
        const text = await textFor(ctx, payload, revisionOf(i));
        const r = await save(ctx, payload, revisionOf(i), text);
        expect(r).toEqual({
            ok: true,
            path: join(dir, "pen-icons.config.json"),
            backup: join(dir, "pen-icons.config.json.bak"),
            revision: null,
        });
        expect(readFileSync(join(dir, "pen-icons.config.json"), "utf8")).toBe(text);
        expect(readFileSync(join(dir, "pen-icons.config.json.bak"), "utf8")).toBe(JSON_CONFIG);
    });

    test("an imported file edited during the checked pass: initial repeats and returns the new seed", async () => {
        const dir = project({
            "pen-icons.config.ts": TS_WITH_SEED,
            "seed.ts": 'export const seed = "one";\n',
        });
        let armed = false;
        const hooks: ProjectHooks = {
            checkedPass: async () => {
                if (!armed) return;
                armed = false;
                writeFileSync(join(dir, "seed.ts"), 'export const seed = "two";\n');
            },
        };
        const ctx = await projectContext(dir, undefined, hooks);
        const first = await getInitial(ctx);
        armed = true;
        const i = await getInitial(ctx);
        expect(i.payload.seed).toBe("two");
        expect(revisionOf(i)).not.toBe(revisionOf(first));
        // the revision covers the new seed: it is what a fresh load reports
        expect(revisionOf(await getInitial(ctx))).toBe(revisionOf(i));
    }, 60_000);

    test("a seed from a package under node_modules changes the revision through the values", async () => {
        const dir = project({
            "pen-icons.config.ts": `import { defineConfig } from "pen-icons";
import { seed } from "seedpkg";

export default defineConfig({ seed });
`,
            "node_modules/seedpkg/package.json": JSON.stringify({
                name: "seedpkg",
                type: "module",
                exports: "./index.js",
            }),
            "node_modules/seedpkg/index.js": 'export const seed = "pkg-1";\n',
        });
        const loaded = await loadConfig(dir);
        expect(loaded.dependencies.some((d) => d.includes("seedpkg"))).toBe(false);
        const ctx = await projectContext(dir);
        const i = await getInitial(ctx);
        expect(i.payload.seed).toBe("pkg-1");
        writeFileSync(join(dir, "node_modules/seedpkg/index.js"), 'export const seed = "pkg-2";\n');
        const j = await getInitial(ctx);
        expect(j.payload.seed).toBe("pkg-2");
        expect(revisionOf(j)).not.toBe(revisionOf(i));
    }, 60_000);

    test("custom: a missing folder and a bad file name are listed with an error; no custom.dir is 400", async () => {
        const missing = project({
            "pen-icons.config.json": JSON.stringify({
                icons: { lucide: ["bell"], custom: "*" },
                custom: { dir: "svg" },
            }),
        });
        const ctx = await projectContext(missing);
        const packs = JSON.parse((await call(ctx, "GET", "/api/packs")).body) as PackInfo[];
        const custom = packs.find((p) => p.id === "custom");
        expect(custom?.names).toEqual([]);
        expect(custom?.error).toContain("does not exist");
        const sets = await call(ctx, "GET", "/api/sets");
        expect(sets.status).toBe(200);
        expect(JSON.parse(sets.body)).toEqual([
            { id: "config", label: "This config", icons: [{ pack: "lucide", name: "bell" }] },
        ]);
        const i = await getInitial(ctx);
        expect(i.custom).toBe("*");
        expect(i.customDir).toBe("svg");

        const badName = project({
            "pen-icons.config.json": JSON.stringify({ custom: { dir: "svg" } }),
            "svg/my logo.svg": "<svg/>",
            "svg/ok.svg": "<svg/>",
        });
        const bad = JSON.parse(
            (await call(await projectContext(badName), "GET", "/api/packs")).body,
        ) as PackInfo[];
        expect(bad.find((p) => p.id === "custom")?.error).toContain("my logo");
        expect(bad.find((p) => p.id === "lucide")?.error).toBeNull();
        expect(bad.find((p) => p.id === "lucide")?.names.length).toBeGreaterThan(100);

        const noDir = project({ "pen-icons.config.json": JSON_CONFIG });
        const plain = await projectContext(noDir);
        const pi = await getInitial(plain);
        const r = await configText(plain, pi.payload, revisionOf(pi), ["logo"]);
        expect(r.status).toBe(400);
        const s = await call(
            plain,
            "POST",
            "/api/save",
            JSON.stringify({
                payload: pi.payload,
                custom: ["logo"],
                revision: revisionOf(pi),
                text: "",
            }),
        );
        expect(s.status).toBe(400);
        expect(JSON.parse(s.body)).toMatchObject({ ok: false, reason: "invalid" });
    });

    test("svg with the page's revision: 409 once another load moved the project's view on", async () => {
        const dir = project({ "pen-icons.config.json": JSON_CONFIG });
        const ctx = await projectContext(dir);
        const first = revisionOf(await getInitial(ctx));
        const at = (r: string) => call(ctx, "GET", `/api/svg/lucide/calendar?r=${r}`);
        expect((await at(first)).status).toBe(200);
        // another tab loads after the file changed: the server's view is now the new config's
        writeFileSync(
            join(dir, "pen-icons.config.json"),
            `${JSON.stringify({ seed: "s2", icons: { lucide: ["calendar"] } })}\n`,
        );
        const second = revisionOf(await getInitial(ctx));
        expect(second).not.toBe(first);
        const stale = await at(first);
        expect(stale.status).toBe(409);
        expect(stale.body).toContain("reload");
        expect((await at(second)).status).toBe(200);
        // the packs and the sets the same way: a page must not mix one load's revision with another's lists
        for (const path of ["/api/packs", "/api/sets"]) {
            expect((await call(ctx, "GET", `${path}?r=${first}`)).status).toBe(409);
            expect((await call(ctx, "GET", `${path}?r=${second}`)).status).toBe(200);
            expect((await call(ctx, "GET", path)).status).toBe(200);
        }
        // without r (the dev bench, older pages) the icon is served as before
        expect((await call(ctx, "GET", "/api/svg/lucide/calendar")).status).toBe(200);
        expect((await call(ctx, "GET", "/api/svg/lucide/calendar?r=XYZ")).status).toBe(400);
    });

    test("custom icons are listed, read and part of the config's set", async () => {
        const dir = project({
            "pen-icons.config.json": JSON.stringify({
                icons: { custom: ["ring"] },
                custom: { dir: "svg" },
            }),
            "svg/ring.svg": readFileSync(join(repo, "tests/fixtures/custom/ring.svg"), "utf8"),
        });
        const ctx = await projectContext(dir);
        const packs = JSON.parse((await call(ctx, "GET", "/api/packs")).body) as PackInfo[];
        expect(packs.find((p) => p.id === "custom")?.names).toEqual(["ring"]);
        expect((await call(ctx, "GET", "/api/svg/custom/ring")).body).toBe(
            readFileSync(join(dir, "svg/ring.svg"), "utf8"),
        );
        expect(JSON.parse((await call(ctx, "GET", "/api/sets")).body)).toEqual([
            { id: "config", label: "This config", icons: [{ pack: "custom", name: "ring" }] },
        ]);
    });

    test("no config: the defaults, a save creates pen-icons.config.ts that loads, a second is changed", async () => {
        const dir = project();
        const ctx = await projectContext(dir);
        const i = await getInitial(ctx);
        expect(i.file).toBeNull();
        expect(i.payload.style).toBe("pen");
        const payload: TunePayload = { ...i.payload, seed: "new", icons: { lucide: ["bell"] } };
        const ct = JSON.parse((await configText(ctx, payload, "")).body) as ConfigText;
        expect(ct.old).toBeNull();
        expect(ct.replaces).toBe(false);
        const r = await save(ctx, payload, "", ct.text);
        expect(r).toMatchObject({ ok: true, path: join(dir, "pen-icons.config.ts"), backup: null });
        expect(readFileSync(join(dir, "pen-icons.config.ts"), "utf8")).toBe(ct.text);
        const loaded = await loadConfig(dir);
        expect(loaded.config.seed).toBe("new");
        expect(loaded.config.icons).toEqual({ lucide: ["bell"] });
        expect(mode(join(dir, "pen-icons.config.ts"))).toBe(0o644);
        expect(await save(ctx, payload, "", ct.text)).toMatchObject({
            ok: false,
            reason: "changed",
        });
        expect(names(dir).filter((n) => n.includes(".tmp"))).toEqual([]);
    }, 60_000);

    test("a named config file that is missing rejects", async () => {
        const dir = project();
        await expect(projectContext(dir, "missing.ts")).rejects.toThrow("missing.ts");
    });

    test("replaces: true for a .ts config with a comment, false right after a save", async () => {
        const dir = project({
            "pen-icons.config.ts": `// my icons
import { defineConfig } from "pen-icons";

export default defineConfig({ seed: "c" });
`,
        });
        const ctx = await projectContext(dir);
        const i = await getInitial(ctx);
        const ct = JSON.parse((await configText(ctx, i.payload, revisionOf(i))).body) as ConfigText;
        expect(ct.replaces).toBe(true);
        expect(ct.old).toContain("// my icons");
        const r = await save(ctx, i.payload, revisionOf(i), ct.text);
        expect(r.ok).toBe(true);
        const j = await getInitial(ctx);
        const again = JSON.parse(
            (await configText(ctx, j.payload, revisionOf(j))).body,
        ) as ConfigText;
        expect(again.replaces).toBe(false);
    }, 60_000);

    test("POST /api/done is 204 with no body and calls done", async () => {
        const dir = project({ "pen-icons.config.json": JSON_CONFIG });
        const ctx = await projectContext(dir);
        let called = 0;
        const withDone: TuneContext = { ...ctx, done: () => called++ };
        const r = await call(withDone, "POST", "/api/done");
        expect(r.status).toBe(204);
        expect(r.body).toBe("");
        expect(called).toBe(1);
        expect((await call(ctx, "POST", "/api/done")).status).toBe(204);
    });
});
