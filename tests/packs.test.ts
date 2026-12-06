import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ICON_NAME, PACK_IDS } from "../src/packs/ids.js";
import { openPack, PackError } from "../src/packs/index.js";

const repo = resolve(import.meta.dir, "..");
const temps: string[] = [];
const temp = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-packs-"));
    temps.push(dir);
    return dir;
};
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

async function packError(p: Promise<unknown>): Promise<PackError> {
    try {
        await p;
    } catch (e) {
        if (e instanceof PackError) return e;
        throw e;
    }
    throw new Error("expected a PackError");
}

describe("ids", () => {
    test("pack ids and the icon name rule", () => {
        expect(PACK_IDS).toEqual(["lucide", "tabler", "tabler-filled", "custom"]);
        expect(ICON_NAME.test("chevron-right")).toBe(true);
        expect(ICON_NAME.test("a_b2")).toBe(true);
        for (const bad of ["", "-a", "../x", "a b", "a.svg", "a/b"])
            expect(ICON_NAME.test(bad)).toBe(false);
    });
});

describe("lucide", () => {
    test("version, licence, list and read", async () => {
        const pack = await openPack("lucide", { baseDir: repo });
        expect(pack.id).toBe("lucide");
        expect(pack.version).toBe("1.86.0");
        expect(pack.license?.spdx).toBe("ISC");
        expect(pack.license?.text).toContain("Feather");
        const names = await pack.list();
        expect(names).toContain("calendar");
        expect([...names].sort()).toEqual(names);
        expect(names.every((n) => ICON_NAME.test(n))).toBe(true);
        expect(await pack.read("calendar")).toStartWith("<!-- @license lucide-static");
    });

    test("an absent icon is missing-icon naming it", async () => {
        const pack = await openPack("lucide", { baseDir: repo });
        const e = await packError(pack.read("calender"));
        expect(e.code).toBe("missing-icon");
        expect(e.pack).toBe("lucide");
        expect(e.icon).toBe("calender");
    });

    test("a name of another case is missing-icon on every file system", async () => {
        const pack = await openPack("lucide", { baseDir: repo });
        expect((await packError(pack.read("Calendar"))).code).toBe("missing-icon");
    });

    test("a bad name is refused before reading", async () => {
        const pack = await openPack("lucide", { baseDir: repo });
        const e = await packError(pack.read("../package"));
        expect(e.code).toBe("bad-name");
        expect(e.icon).toBe("../package");
    });

    test("a project without the package is missing-package with the install command", async () => {
        const dir = temp();
        writeFileSync(join(dir, "package.json"), "{}");
        const e = await packError(openPack("lucide", { baseDir: dir }));
        expect(e.code).toBe("missing-package");
        expect(e.pack).toBe("lucide");
        expect(e.message).toContain("npm i -D lucide-static");
    });
});

describe("tabler", () => {
    test("outline and filled read their own directories", async () => {
        const outline = await openPack("tabler", { baseDir: repo });
        const filled = await openPack("tabler-filled", { baseDir: repo });
        expect(outline.version).toBe("3.55.0");
        expect(outline.license?.spdx).toBe("MIT");
        expect(filled.license?.spdx).toBe("MIT");
        expect(await filled.read("heart")).toContain('fill="currentColor"');
        expect(await outline.read("heart")).not.toContain('fill="currentColor"');
    });
});

describe("custom", () => {
    test("lists the folder's SVGs and refuses a bad file name", async () => {
        const dir = temp();
        writeFileSync(join(dir, "b.svg"), "<svg/>");
        writeFileSync(join(dir, "a.svg"), "<svg id='a'/>");
        writeFileSync(join(dir, "notes.txt"), "");
        const pack = await openPack("custom", { baseDir: repo, customDir: dir });
        expect(pack.version).toBeNull();
        expect(pack.license).toBeNull();
        expect(await pack.list()).toEqual(["a", "b"]);
        expect(await pack.read("a")).toBe("<svg id='a'/>");
        writeFileSync(join(dir, "a b.svg"), "<svg/>");
        const e = await packError(pack.list());
        expect(e.code).toBe("bad-name");
        expect(e.icon).toBe("a b");
        // a valid icon still reads beside a badly named file
        expect(await pack.read("b")).toBe("<svg/>");
    });

    test("a missing folder is missing-dir", async () => {
        const dir = join(temp(), "nope");
        expect((await packError(openPack("custom", { baseDir: repo, customDir: dir }))).code).toBe(
            "missing-dir",
        );
        expect((await packError(openPack("custom", { baseDir: repo }))).code).toBe("missing-dir");
    });

    test("a relative folder is taken from baseDir", async () => {
        const base = temp();
        const dir = join(base, "icons");
        await Bun.write(join(dir, "logo.svg"), "<svg/>");
        const pack = await openPack("custom", { baseDir: base, customDir: "icons" });
        expect(await pack.list()).toEqual(["logo"]);
    });
});

describe("review repros", () => {
    test("list and read agree after a case-only rename", async () => {
        const dir = temp();
        writeFileSync(join(dir, "logo.svg"), "<svg/>");
        const pack = await openPack("custom", { baseDir: repo, customDir: dir });
        expect(await pack.read("logo")).toBe("<svg/>");
        rmSync(join(dir, "logo.svg"));
        writeFileSync(join(dir, "Logo.svg"), "<svg id='L'/>");
        expect(await pack.list()).toEqual(["Logo"]);
        expect(await pack.read("Logo")).toBe("<svg id='L'/>");
        expect((await packError(pack.read("logo"))).code).toBe("missing-icon");
    });
});

describe("review repros, round 2", () => {
    test("custom reads follow a case-only rename without a list() between", async () => {
        const dir = temp();
        writeFileSync(join(dir, "logo.svg"), "<svg/>");
        const pack = await openPack("custom", { baseDir: repo, customDir: dir });
        expect(await pack.read("logo")).toBe("<svg/>");
        rmSync(join(dir, "logo.svg"));
        writeFileSync(join(dir, "Logo.svg"), "<svg id='L'/>");
        expect(await pack.read("Logo")).toBe("<svg id='L'/>");
        expect((await packError(pack.read("logo"))).code).toBe("missing-icon");
    });
});

describe("review repros, round 4", () => {
    test("a custom.dir symlink switched to a folder with the same mtime is listed again", async () => {
        const root = temp();
        const a = join(root, "a");
        const b = join(root, "b");
        mkdirSync(a);
        mkdirSync(b);
        writeFileSync(join(a, "logo.svg"), "<svg id='a'/>");
        writeFileSync(join(b, "Logo.svg"), "<svg id='b'/>");
        const when = new Date("2026-01-01T00:00:00Z");
        utimesSync(a, when, when);
        utimesSync(b, when, when);
        const link = join(root, "current");
        symlinkSync(a, link);
        const pack = await openPack("custom", { baseDir: root, customDir: "current" });
        expect(await pack.list()).toEqual(["logo"]);
        rmSync(link);
        symlinkSync(b, link);
        expect(await pack.read("Logo")).toBe("<svg id='b'/>");
        expect((await packError(pack.read("logo"))).code).toBe("missing-icon");
    });
});
