import { afterAll, describe, expect, test } from "bun:test";
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    statSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { main } from "../../src/cli/main.js";
import { writeNotice } from "../../src/generate/notice.js";
import { HEADER_TEXT } from "../../src/generate/targets.js";

const repo = resolve(import.meta.dir, "../..");
const temps: string[] = [];
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** A temp project whose node_modules links `packs` from this repo; `config` as pen-icons.config.json. */
function project(packs: string[], config?: Record<string, unknown>): string {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-notice-"));
    temps.push(dir);
    writeFileSync(join(dir, "package.json"), '{ "name": "app", "private": true }\n');
    mkdirSync(join(dir, "node_modules"));
    for (const pkg of packs)
        symlinkSync(join(repo, "node_modules", pkg), join(dir, "node_modules", pkg));
    if (config !== undefined)
        writeFileSync(join(dir, "pen-icons.config.json"), JSON.stringify(config));
    return dir;
}

async function run(
    argv: string[],
    cwd: string,
): Promise<{ code: number; out: string[]; err: string[] }> {
    const out: string[] = [];
    const err: string[] = [];
    const code = await main(argv, { out: (l) => out.push(l), err: (l) => err.push(l) }, { cwd });
    return { code, out, err };
}

describe("pen-icons notice", () => {
    test("no config, only lucide-static: a lucide section and no tabler", async () => {
        const dir = project(["lucide-static"]);
        const r = await run(["notice"], dir);
        expect(r.code).toBe(0);
        const text = readFileSync(join(dir, "pen-icons-NOTICE.md"), "utf8");
        expect(text.split("\n")[0]).toBe(`<!-- ${HEADER_TEXT} -->`);
        expect(text).toContain("## lucide");
        expect(text).toContain("ISC License");
        expect(text).not.toContain("## tabler");
        expect(text).not.toContain("## custom");
    });

    test("with @tabler/icons, both Tabler packs; with custom.dir, the custom line", async () => {
        const dir = project(["lucide-static", "@tabler"], { custom: { dir: "icons-src" } });
        mkdirSync(join(dir, "icons-src"));
        const r = await writeNotice({ cwd: dir });
        expect(r).toEqual({ path: join(dir, "pen-icons-NOTICE.md"), changed: true });
        const text = readFileSync(r.path, "utf8");
        for (const section of ["## lucide", "## tabler", "## tabler-filled", "## custom"])
            expect(text).toContain(section);
        expect(text).toContain("Your own SVGs: your licence.");
        expect(await writeNotice({ cwd: dir })).toEqual({ path: r.path, changed: false });
    });

    test("--out writes there, relative to the working directory; a second run changes nothing", async () => {
        const dir = project(["lucide-static"]);
        expect((await run(["notice", "--out", "legal/icons.md"], dir)).code).toBe(0);
        expect(readFileSync(join(dir, "legal/icons.md"), "utf8")).toContain("## lucide");
        expect(existsSync(join(dir, "pen-icons-NOTICE.md"))).toBe(false);
        // a name without the .md extension keeps its header and stays ours
        expect((await run(["notice", "--out", "NOTICES"], dir)).code).toBe(0);
        const first = readFileSync(join(dir, "NOTICES"), "utf8");
        const mtime = statSync(join(dir, "NOTICES")).mtimeMs;
        await Bun.sleep(20);
        expect((await run(["notice", "--out", "NOTICES"], dir)).code).toBe(0);
        expect(readFileSync(join(dir, "NOTICES"), "utf8")).toBe(first);
        expect(statSync(join(dir, "NOTICES")).mtimeMs).toBe(mtime);
    });

    test("--out outside the working directory is refused", async () => {
        const dir = project(["lucide-static"]);
        const r = await run(["notice", "--out", "../elsewhere.md"], dir);
        expect(r.code).toBe(1);
        expect(existsSync(resolve(dir, "../elsewhere.md"))).toBe(false);
    });

    test("an existing file of the user's at the path: exit 1, untouched", async () => {
        const dir = project(["lucide-static"]);
        writeFileSync(join(dir, "pen-icons-NOTICE.md"), "# My notices\n");
        const r = await run(["notice"], dir);
        expect(r.code).toBe(1);
        expect(r.err.join("\n")).toContain("pen-icons-NOTICE.md");
        expect(readFileSync(join(dir, "pen-icons-NOTICE.md"), "utf8")).toBe("# My notices\n");
    });
});
