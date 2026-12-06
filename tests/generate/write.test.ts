import { afterAll, describe, expect, spyOn, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
    chmodSync,
    existsSync,
    renameSync,
    linkSync,
    lstatSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import * as fsp from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { DrawnIcon } from "../../src/draw.js";
import { buildOutputs, MANIFEST_FILE, type OutputContext } from "../../src/generate/outputs.js";
import { HEADER_TEXT } from "../../src/generate/targets.js";
import { applyOutputs, OutputError } from "../../src/generate/write.js";
import { openPack } from "../../src/packs/index.js";

const repo = resolve(import.meta.dir, "../..");
const temps: string[] = [];
const temp = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-write-"));
    temps.push(dir);
    return dir;
};

// a case-sensitive volume for the case-sensitive branch, when this machine can make one
let volume: { dir: string; detach: () => void } | undefined | null = null;
function caseSensitiveDir(): string | undefined {
    if (volume === null) {
        volume = undefined;
        const probe = temp();
        writeFileSync(join(probe, "a"), "");
        if (!existsSync(join(probe, "A"))) volume = { dir: probe, detach: () => {} };
        else if (process.platform === "darwin") {
            const base = temp();
            const image = join(base, "cs.dmg");
            const mount = join(base, "mnt");
            mkdirSync(mount);
            const made = spawnSync("hdiutil", [
                "create",
                "-size",
                "16m",
                "-fs",
                "Case-sensitive APFS",
                "-volname",
                "pen-icons-cs",
                image,
            ]);
            const attached =
                made.status === 0 &&
                spawnSync("hdiutil", ["attach", "-nobrowse", "-mountpoint", mount, image])
                    .status === 0;
            if (attached)
                volume = {
                    dir: mount,
                    detach: () => void spawnSync("hdiutil", ["detach", "-force", mount]),
                };
        }
    }
    return volume?.dir;
}

afterAll(() => {
    volume?.detach();
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

const icon = (pack: string, name: string, body = '<g fill="none"/>'): DrawnIcon => ({
    pack,
    name,
    drawings: [{ size: undefined, idPrefix: `pi-${pack}-${name}`, body }],
});

const ctx = (over: Partial<OutputContext> = {}): OutputContext => ({
    targets: ["svg"],
    packs: { lucide: { version: "1.86.0", license: { spdx: "ISC", text: "ISC License\n" } } },
    configHash: "h",
    generator: "pen-icons@0.0.0",
    ...over,
});

const outputs = (names: string[], body?: string): Map<string, string> =>
    buildOutputs(
        names.map((n) => icon("lucide", n, body)),
        ctx(),
    );

/** Every entry under `dir` (not following symlinks): relative path → bytes or link target, and mtime. */
function snapshot(dir: string): Map<string, { data: string; mtimeMs: number }> {
    const out = new Map<string, { data: string; mtimeMs: number }>();
    const walk = (rel: string): void => {
        for (const name of readdirSync(join(dir, rel)).sort()) {
            const r = rel === "" ? name : `${rel}/${name}`;
            const s = lstatSync(join(dir, r));
            if (s.isDirectory()) walk(r);
            else
                out.set(r, {
                    data: s.isSymbolicLink() ? "->link" : readFileSync(join(dir, r), "utf8"),
                    mtimeMs: s.mtimeMs,
                });
        }
    };
    walk("");
    return out;
}

async function outputError(p: Promise<unknown>): Promise<OutputError> {
    try {
        await p;
    } catch (e) {
        if (e instanceof OutputError) return e;
        throw e;
    }
    throw new Error("expected an OutputError");
}

const editManifest = (out: string, edit: (files: string[]) => string[]): void => {
    const path = join(out, MANIFEST_FILE);
    const m = JSON.parse(readFileSync(path, "utf8")) as { files: string[] };
    m.files = edit(m.files);
    writeFileSync(path, JSON.stringify(m, null, 2));
};

describe("applyOutputs", () => {
    test("writes everything into an absent directory; an identical run changes nothing", async () => {
        const out = join(temp(), "icons");
        const files = outputs(["calendar", "settings"]);
        const first = await applyOutputs(out, files, { check: false });
        expect(first.changed).toEqual([...files.keys()].sort());
        for (const [path, content] of files)
            expect(readFileSync(join(out, path), "utf8")).toBe(content);
        const before = snapshot(out);
        const second = await applyOutputs(out, files, { check: false });
        expect(second).toEqual({ changed: [], removed: [], skipped: [] });
        expect(snapshot(out)).toEqual(before);
    });

    test("dropping an icon removes its files and only them", async () => {
        const out = join(temp(), "icons");
        mkdirSync(out);
        writeFileSync(join(out, "mine.ts"), "export const mine = 1;\n");
        await applyOutputs(out, outputs(["calendar", "settings"]), { check: false });
        const r = await applyOutputs(out, outputs(["calendar"]), { check: false });
        expect(r.removed).toEqual(["svg/lucide/settings.svg"]);
        expect(existsSync(join(out, "svg/lucide/settings.svg"))).toBe(false);
        expect(existsSync(join(out, "svg/lucide/calendar.svg"))).toBe(true);
        expect(readFileSync(join(out, "mine.ts"), "utf8")).toBe("export const mine = 1;\n");
    });

    test("a user file listed in the manifest survives and is skipped", async () => {
        const out = join(temp(), "icons");
        await applyOutputs(out, outputs(["calendar"]), { check: false });
        writeFileSync(join(out, "mine.ts"), "export const mine = 1;\n");
        editManifest(out, (f) => [...f, "mine.ts"]);
        const r = await applyOutputs(out, outputs(["calendar"]), { check: false });
        expect(r.skipped).toEqual(["mine.ts"]);
        expect(r.removed).toEqual([]);
        expect(existsSync(join(out, "mine.ts"))).toBe(true);
    });

    test("stale entries outside out.dir or under a symlink are never touched", async () => {
        const root = temp();
        const out = join(root, "icons");
        const elsewhere = join(root, "elsewhere");
        mkdirSync(join(elsewhere, "lucide"), { recursive: true });
        const victim = `<!-- ${HEADER_TEXT} -->\n<svg/>\n`;
        writeFileSync(join(elsewhere, "lucide/old.svg"), victim);
        writeFileSync(join(root, "outside.txt"), victim);
        await applyOutputs(out, outputs(["calendar"]), { check: false });
        symlinkSync(elsewhere, join(out, "linked"));
        editManifest(out, (f) => [...f, "../outside.txt", "/etc/hosts", "linked/lucide/old.svg"]);
        const r = await applyOutputs(out, outputs(["calendar"]), { check: false });
        expect(r.removed).toEqual([]);
        expect(r.skipped.sort()).toEqual(["../outside.txt", "/etc/hosts", "linked/lucide/old.svg"]);
        expect(readFileSync(join(elsewhere, "lucide/old.svg"), "utf8")).toBe(victim);
        expect(readFileSync(join(root, "outside.txt"), "utf8")).toBe(victim);
    });

    test("a new file under a symlinked directory is refused and nothing is written", async () => {
        const root = temp();
        const out = join(root, "icons");
        const elsewhere = join(root, "elsewhere");
        mkdirSync(elsewhere);
        mkdirSync(join(out, "svg"), { recursive: true });
        symlinkSync(elsewhere, join(out, "svg/lucide"));
        const before = snapshot(root);
        const e = await outputError(applyOutputs(out, outputs(["calendar"]), { check: false }));
        expect(e.reason).toBe("symlink");
        expect(e.path).toBe("svg/lucide/calendar.svg");
        expect(snapshot(root)).toEqual(before);
        expect(readdirSync(elsewhere)).toEqual([]);
    });

    test("an existing user file at a new path is never overwritten", async () => {
        const out = join(temp(), "icons");
        mkdirSync(join(out, "svg/lucide"), { recursive: true });
        writeFileSync(join(out, "svg/lucide/calendar.svg"), "<svg>mine</svg>\n");
        const before = snapshot(out);
        const e = await outputError(applyOutputs(out, outputs(["calendar"]), { check: false }));
        expect(e.reason).toBe("unmanaged");
        expect(e.path).toBe("svg/lucide/calendar.svg");
        expect(snapshot(out)).toEqual(before);
    });

    test("a user NOTICE.md whose first line merely mentions Pen Icons is the user's", async () => {
        const out = join(temp(), "icons");
        mkdirSync(out);
        const mine = "# Generated by Pen Icons integration notes\n\nOurs.\n";
        writeFileSync(join(out, "NOTICE.md"), mine);
        const e = await outputError(applyOutputs(out, outputs(["calendar"]), { check: false }));
        expect(e.reason).toBe("unmanaged");
        expect(e.path).toBe("NOTICE.md");
        // listed as stale in a manifest: skipped, not removed
        const files = outputs(["calendar"]);
        files.delete("NOTICE.md");
        rmSync(join(out, "NOTICE.md"));
        await applyOutputs(out, files, { check: false });
        writeFileSync(join(out, "NOTICE.md"), mine);
        editManifest(out, (f) => [...f, "NOTICE.md"]);
        const r = await applyOutputs(out, files, { check: false });
        expect(r.skipped).toEqual(["NOTICE.md"]);
        expect(readFileSync(join(out, "NOTICE.md"), "utf8")).toBe(mine);
    });

    const customOutputs = (name: string): Map<string, string> =>
        buildOutputs(
            [icon("custom", name)],
            ctx({ packs: { custom: { version: null, license: null } } }),
        );

    test("a case-only rename keeps one file, spelled the new way", async () => {
        const out = join(temp(), "icons");
        await applyOutputs(out, customOutputs("logo"), { check: false });
        const dir = join(out, "svg/custom");
        if (existsSync(join(dir, "LOGO.svg"))) {
            // case-insensitive volume
            const before = snapshot(out);
            const checked = await applyOutputs(out, customOutputs("Logo"), { check: true });
            expect(checked.changed).toContain("svg/custom/Logo.svg");
            expect(snapshot(out)).toEqual(before);
            const r = await applyOutputs(out, customOutputs("Logo"), { check: false });
            expect(r.changed).toContain("svg/custom/Logo.svg");
            expect(r.removed).toEqual([]);
            expect(readdirSync(dir)).toEqual(["Logo.svg"]);
        }
        const cs = caseSensitiveDir();
        if (cs === undefined) return;
        const csOut = mkdtempSync(join(cs, "icons-"));
        await applyOutputs(csOut, customOutputs("logo"), { check: false });
        const r = await applyOutputs(csOut, customOutputs("Logo"), { check: false });
        expect(r.removed).toEqual(["svg/custom/logo.svg"]);
        expect(readdirSync(join(csOut, "svg/custom"))).toEqual(["Logo.svg"]);
    }, 60_000);

    test("on a case-sensitive volume both spellings exist after writing, then the old one goes", async () => {
        const cs = caseSensitiveDir();
        if (cs === undefined) return;
        const out = mkdtempSync(join(cs, "icons-"));
        const dir = join(out, "svg/custom");
        await applyOutputs(out, customOutputs("logo"), { check: false });
        const checked = await applyOutputs(out, customOutputs("Logo"), { check: true });
        expect(checked.changed).toContain("svg/custom/Logo.svg");
        expect(checked.removed).toEqual(["svg/custom/logo.svg"]);
        expect(readdirSync(dir)).toEqual(["logo.svg"]);
        // what the directory holds just before each unlink
        const beforeUnlink: string[][] = [];
        const realUnlink = fsp.unlink;
        const unlinks = spyOn(fsp, "unlink").mockImplementation(async (path) => {
            beforeUnlink.push(
                readdirSync(dir)
                    .filter((n) => !n.startsWith("."))
                    .sort(),
            );
            await realUnlink(path);
        });
        try {
            await applyOutputs(out, customOutputs("Logo"), { check: false });
        } finally {
            unlinks.mockRestore();
        }
        expect(beforeUnlink).toEqual([["Logo.svg", "logo.svg"]]);
        expect(readdirSync(dir)).toEqual(["Logo.svg"]);
    }, 60_000);

    test("a stale path spelled differently from the kept one removes nothing", async () => {
        const out = join(temp(), "icons");
        await applyOutputs(out, outputs(["calendar"]), { check: false });
        if (!existsSync(join(out, "SVG/Lucide/calendar.svg"))) return; // case-sensitive volume
        editManifest(out, (f) => [...f, "SVG/Lucide/calendar.svg", "SVG/Lucide/Calendar.svg"]);
        const r = await applyOutputs(out, outputs(["calendar"]), { check: false });
        expect(r.removed).toEqual([]);
        expect(readdirSync(join(out, "svg/lucide"))).toEqual(["calendar.svg"]);
    });

    test("hard-linked names: only the dropped name is unlinked", async () => {
        const out = join(temp(), "icons");
        await applyOutputs(out, outputs(["calendar", "settings"]), { check: false });
        const a = join(out, "svg/lucide/calendar.svg");
        const b = join(out, "svg/lucide/settings.svg");
        rmSync(b);
        linkSync(a, b);
        const r = await applyOutputs(out, outputs(["calendar"]), { check: false });
        expect(r.removed).toEqual(["svg/lucide/settings.svg"]);
        expect(existsSync(b)).toBe(false);
        expect(readFileSync(a, "utf8")).toBe(outputs(["calendar"]).get("svg/lucide/calendar.svg")!);
        const manifest = JSON.parse(readFileSync(join(out, MANIFEST_FILE), "utf8")) as {
            files: string[];
        };
        expect(manifest.files).toContain("svg/lucide/calendar.svg");
    });

    test("non-canonical stale paths are skipped", async () => {
        const out = join(temp(), "icons");
        await applyOutputs(out, outputs(["calendar"]), { check: false });
        editManifest(out, (f) => [...f, "./svg/lucide/calendar.svg", "svg/lucide./calendar.svg"]);
        const r = await applyOutputs(out, outputs(["calendar"]), { check: false });
        expect(r.skipped.sort()).toEqual(["./svg/lucide/calendar.svg", "svg/lucide./calendar.svg"]);
        expect(existsSync(join(out, "svg/lucide/calendar.svg"))).toBe(true);
    });

    test("without a manifest nothing is removed", async () => {
        const out = join(temp(), "icons");
        mkdirSync(join(out, "svg/lucide"), { recursive: true });
        writeFileSync(join(out, "svg/lucide/old.svg"), `<!-- ${HEADER_TEXT} -->\n<svg/>\n`);
        const r = await applyOutputs(out, outputs(["calendar"]), { check: false });
        expect(r.removed).toEqual([]);
        expect(existsSync(join(out, "svg/lucide/old.svg"))).toBe(true);
    });

    test("check touches nothing and reports what would change", async () => {
        const root = temp();
        const out = join(root, "icons");
        const absent = await applyOutputs(out, outputs(["calendar"]), { check: true });
        expect(absent.changed.length).toBeGreaterThan(0);
        expect(existsSync(out)).toBe(false);
        await applyOutputs(out, outputs(["calendar", "settings"]), { check: false });
        const before = snapshot(out);
        const r = await applyOutputs(out, outputs(["calendar", "ellipsis"]), { check: true });
        expect(r.changed).toEqual([MANIFEST_FILE, "svg/lucide/ellipsis.svg"]);
        expect(r.removed).toEqual(["svg/lucide/settings.svg"]);
        expect(snapshot(out)).toEqual(before);
    });

    test("out.dir as a symlink is refused and the tree it points at is untouched", async () => {
        const root = temp();
        const other = join(root, "other-project/icons");
        await applyOutputs(other, outputs(["calendar", "settings"]), { check: false });
        const before = snapshot(other);
        const out = join(root, "icons");
        symlinkSync(other, out);
        const e = await outputError(applyOutputs(out, outputs(["ellipsis"]), { check: false }));
        expect(e.reason).toBe("symlink");
        expect(snapshot(other)).toEqual(before);
    });

    test("a hard-linked copy outside out.dir keeps its bytes when the file is regenerated", async () => {
        const root = temp();
        const out = join(root, "icons");
        await applyOutputs(out, outputs(["calendar"]), { check: false });
        const backup = join(root, "backup.svg");
        linkSync(join(out, "svg/lucide/calendar.svg"), backup);
        const old = readFileSync(backup, "utf8");
        const next = outputs(["calendar"], '<g fill="none" stroke="currentColor"/>');
        const r = await applyOutputs(out, next, { check: false });
        expect(r.changed).toContain("svg/lucide/calendar.svg");
        expect(readFileSync(join(out, "svg/lucide/calendar.svg"), "utf8")).toBe(
            next.get("svg/lucide/calendar.svg")!,
        );
        expect(readFileSync(backup, "utf8")).toBe(old);
    });
});

describe("applyOutputs on awkward trees", () => {
    const customOutputs = (...names: string[]): Map<string, string> =>
        buildOutputs(
            names.map((n) => icon("custom", n)),
            ctx({ packs: { custom: { version: null, license: null } } }),
        );

    test("the longest icon file name a volume holds is written (temp names stay short)", async () => {
        const out = join(temp(), "icons");
        const name = "a".repeat(251); // `<name>.svg` is exactly 255 bytes
        const r = await applyOutputs(out, customOutputs(name), { check: false });
        expect(r.changed).toContain(`svg/custom/${name}.svg`);
        expect(readdirSync(join(out, "svg/custom"))).toEqual([`${name}.svg`]);
    });

    test("destinations that cannot coexist are refused before the tree is touched", async () => {
        const out = join(temp(), "icons");
        await expect(
            applyOutputs(out, customOutputs("Logo", "logo"), { check: false }),
        ).rejects.toThrow("differ only in case");
        const nested = new Map([
            ["a.ts", `// ${HEADER_TEXT}\n`],
            ["a.ts/b.ts", `// ${HEADER_TEXT}\n`],
        ]);
        await expect(applyOutputs(out, nested, { check: false })).rejects.toThrow("directory");
        expect(existsSync(out)).toBe(false);
    });

    test("out.dir below a regular file is a not-a-file error, in check mode too", async () => {
        const root = temp();
        writeFileSync(join(root, "package.json"), "{}\n");
        const out = join(root, "package.json/icons");
        for (const check of [true, false]) {
            const e = await outputError(applyOutputs(out, outputs(["calendar"]), { check }));
            expect(e.reason).toBe("not-a-file");
        }
        expect(readFileSync(join(root, "package.json"), "utf8")).toBe("{}\n");
    });

    test("out.dir under a dangling symlink is a not-a-file error, in check mode too", async () => {
        const root = temp();
        symlinkSync(join(root, "gone"), join(root, "link"));
        const out = join(root, "link/icons");
        for (const check of [true, false]) {
            const e = await outputError(applyOutputs(out, outputs(["calendar"]), { check }));
            expect(e.reason).toBe("not-a-file");
        }
        expect(existsSync(join(root, "gone"))).toBe(false);
    });

    test("a name longer than a volume holds is refused before the tree is touched", async () => {
        const out = join(temp(), "icons");
        await expect(
            applyOutputs(out, customOutputs("a".repeat(252)), { check: false }),
        ).rejects.toThrow("255 bytes");
        expect(existsSync(out)).toBe(false);
    });

    // root reads anything, so the fixture cannot be made unreadable there
    const asRoot = process.getuid?.() === 0;
    test.skipIf(asRoot)(
        "an unreadable stale file is skipped, and an unreadable file at a new path is refused",
        async () => {
            const out = join(temp(), "icons");
            await applyOutputs(out, outputs(["calendar", "settings"]), { check: false });
            const stale = join(out, "svg/lucide/settings.svg");
            chmodSync(stale, 0o000);
            try {
                const r = await applyOutputs(out, outputs(["calendar"]), { check: false });
                expect(r.skipped).toEqual(["svg/lucide/settings.svg"]);
                expect(existsSync(stale)).toBe(true);
                const e = await outputError(
                    applyOutputs(out, outputs(["calendar", "settings"]), { check: false }),
                );
                expect(e.path).toBe("svg/lucide/settings.svg");
                expect(e.reason).toBe("unmanaged");
            } finally {
                chmodSync(stale, 0o644);
            }
        },
    );

    test("a directory spelled differently keeps its spelling and the run settles", async () => {
        const out = join(temp(), "icons");
        await applyOutputs(out, customOutputs("logo"), { check: false });
        renameSync(join(out, "svg"), join(out, "SVG"));
        if (!existsSync(join(out, "svg/custom/logo.svg"))) return; // case-sensitive volume
        editManifest(out, (f) => [...f, "SVG/custom/logo.svg"]);
        const r = await applyOutputs(out, customOutputs("logo"), { check: false });
        expect(r.removed).toEqual([]);
        expect(r.changed).toEqual([MANIFEST_FILE]);
        expect(readdirSync(join(out, "SVG/custom"))).toEqual(["logo.svg"]);
        const again = await applyOutputs(out, customOutputs("logo"), { check: true });
        expect(again).toEqual({ changed: [], removed: [], skipped: [] });
    });

    test("a case-only rename never leaves the directory without the file", async () => {
        const out = join(temp(), "icons");
        await applyOutputs(out, customOutputs("logo"), { check: false });
        const dir = join(out, "svg/custom");
        if (!existsSync(join(dir, "LOGO.svg"))) return; // case-sensitive volume
        // the directory after every rename and unlink: the icon is listed throughout, once
        const listings: string[][] = [];
        const look = (): void => {
            listings.push(readdirSync(dir).filter((n) => !n.startsWith(".")));
        };
        const realRename = fsp.rename;
        const realUnlink = fsp.unlink;
        const renames = spyOn(fsp, "rename").mockImplementation(async (from, to) => {
            await realRename(from, to);
            look();
        });
        const unlinks = spyOn(fsp, "unlink").mockImplementation(async (path) => {
            await realUnlink(path);
            look();
        });
        try {
            await applyOutputs(out, customOutputs("Logo"), { check: false });
        } finally {
            renames.mockRestore();
            unlinks.mockRestore();
        }
        expect(listings.length).toBeGreaterThanOrEqual(2);
        for (const l of listings) expect(l.map((n) => n.toLowerCase())).toEqual(["logo.svg"]);
        expect(readdirSync(dir)).toEqual(["Logo.svg"]);
    });
});

describe("buildOutputs", () => {
    test("the manifest and NOTICE.md", async () => {
        const lucide = await openPack("lucide", { baseDir: repo });
        const tabler = await openPack("tabler-filled", { baseDir: repo });
        const files = buildOutputs([icon("lucide", "calendar"), icon("tabler-filled", "heart")], {
            targets: ["svg", "react"],
            packs: {
                lucide: { version: lucide.version, license: lucide.license },
                "tabler-filled": { version: tabler.version, license: tabler.license },
            },
            configHash: "abc",
            generator: "pen-icons@0.0.0",
        });
        const text = files.get(MANIFEST_FILE)!;
        expect(text.endsWith("}\n")).toBe(true);
        const manifest = JSON.parse(text) as Record<string, unknown>;
        expect(Object.keys(manifest)[0]).toBe("generatedBy");
        expect(manifest).toEqual({
            generatedBy: HEADER_TEXT,
            generator: "pen-icons@0.0.0",
            configHash: "abc",
            packs: { lucide: "1.86.0", "tabler-filled": "3.55.0" },
            files: [
                "NOTICE.md",
                "react/index.ts",
                "react/lucide/calendar.tsx",
                "react/tabler-filled/heart.tsx",
                "react/types.ts",
                "svg/lucide/calendar.svg",
                "svg/tabler-filled/heart.svg",
            ],
        });
        const notice = files.get("NOTICE.md")!;
        expect(notice.startsWith(`<!-- ${HEADER_TEXT} -->\n`)).toBe(true);
        expect(notice).toContain("https://pen-icons.bearingkind.com");
        expect(notice).toContain("ISC License");
        expect(notice).toContain("Feather");
        expect(notice).toContain("MIT License");
        expect(notice).toContain("1.86.0");
        expect(notice).toContain("3.55.0");
    });
});
