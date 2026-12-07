import { afterAll, describe, expect, test } from "bun:test";
import {
    chmodSync,
    existsSync,
    lstatSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { base64ToUtf8 } from "../src/base64.js";
import { main } from "../src/cli/main.js";
import { type DrawRequest, pickDrawing, reprefixIds } from "../src/draw.js";
import {
    PREVIEW_SIZES,
    PREVIEW_TAIL,
    previewHead,
    type PreviewItem,
    previewHtml,
    previewItem,
    previewRow,
} from "../src/preview/sheet.js";
import { bindStyle } from "../src/styles/index.js";

const repo = resolve(import.meta.dir, "..");
const temps: string[] = [];
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

const lucide = (name: string): string =>
    readFileSync(join(repo, "node_modules/lucide-static/icons", `${name}.svg`), "utf8");

const SQUARE_AND_LINE =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2">' +
    '<rect x="4" y="4" width="16" height="16"/><path d="M2 22 L22 22"/></svg>';

function request(name: string, svg: string, sizes?: number[]): DrawRequest {
    const req: DrawRequest = {
        svg,
        pack: "custom",
        name,
        style: bindStyle("pen", {}),
        seed: "preview",
        idPrefix: `pi-custom-${name}`,
    };
    if (sizes !== undefined) req.sizes = sizes;
    return req;
}

/** The document's rows, in order: the markup from each row's opening tag to the next. */
const rows = (html: string): string[] => html.split('<section class="row"').slice(1);
const count = (s: string, re: RegExp): number => s.match(re)?.length ?? 0;

/** Each `<svg …>…</svg>` in the document (they never nest). */
const svgs = (html: string): string[] => html.match(/<svg[\s>][\s\S]*?<\/svg>/g) ?? [];

describe("previewHtml", () => {
    test("one row per item, 4 base drawings per band, 4 more per band when sized is set", () => {
        const a = previewItem(request("a", lucide("calendar")));
        const b = previewItem(request("b", lucide("settings"), [16, 24]));
        expect(a.sized).toBeNull();
        expect(b.sized).not.toBeNull();
        expect(b.base?.drawings.map((d) => d.size)).toEqual([undefined]);
        const html = previewHtml([a, b], { title: "t", indices: false });
        const [ra, rb] = rows(html);
        expect(rows(html)).toHaveLength(2);
        for (const band of ["light", "dark"]) {
            expect(count(ra!, new RegExp(`data-drawing="${band}-base-\\d+"`, "g"))).toBe(4);
            expect(count(ra!, new RegExp(`data-drawing="${band}-sized-\\d+"`, "g"))).toBe(0);
            expect(count(rb!, new RegExp(`data-drawing="${band}-base-\\d+"`, "g"))).toBe(4);
            expect(count(rb!, new RegExp(`data-drawing="${band}-sized-\\d+"`, "g"))).toBe(4);
            for (const size of PREVIEW_SIZES)
                expect(ra!).toContain(`data-drawing="${band}-base-${size}" width="${size}"`);
        }
    });

    test("a bad hatch index fails the row but still shows the indices to pick from", () => {
        const req = { ...request("sq", SQUARE_AND_LINE), hatch: [7] };
        const item = previewItem(req);
        expect(item.error).toContain("hatch index 7");
        expect(item.base).toBeNull();
        expect(item.subpaths.map((s) => [s.index, s.role])).toEqual([
            [0, "body"],
            [1, "line"],
        ]);
        expect(rows(previewHtml([item], { title: "t", indices: true }))[0]).toContain("<polyline");
    });

    describe("indices: labels of shapes sharing a centroid", () => {
        const labelsOf = (shapes: string): { label: string; x: number; y: number }[] => {
            const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black" stroke-width="2">${shapes}</svg>`;
            const row = rows(
                previewHtml([previewItem(request("t", svg))], { title: "t", indices: true }),
            )[0]!;
            return [...row.matchAll(/<text x="([^"]*)" y="([^"]*)"[^>]*>([^<]*)<\/text>/g)].map(
                (m) => ({ label: m[3]!, x: Number(m[1]), y: Number(m[2]) }),
            );
        };
        const circles = (cx: number, cy: number, radii: number[]): string =>
            radii.map((r) => `<circle cx="${cx}" cy="${cy}" r="${r}"/>`).join("");
        // a label is 12 × 10 px; each must sit whole inside the 96 px panel and clear of every other
        const expectApart = (labels: { x: number; y: number }[]): void => {
            for (const [i, a] of labels.entries()) {
                expect(a.x).toBeGreaterThanOrEqual(6);
                expect(a.x).toBeLessThanOrEqual(90);
                expect(a.y).toBeGreaterThanOrEqual(5);
                expect(a.y).toBeLessThanOrEqual(91);
                for (const b of labels.slice(i + 1))
                    // written in hundredths: a hair of slack for the subtraction, none for a 0.01 px shortfall
                    expect(
                        Math.abs(a.x - b.x) >= 12 - 1e-9 || Math.abs(a.y - b.y) >= 10 - 1e-9,
                    ).toBe(true);
            }
        };

        test("three: the first at the centroid, the others on the free lines just above and below", () => {
            const labels = labelsOf(circles(12, 12, [10, 6, 2]));
            expect(labels.map((l) => l.label)).toEqual(["0", "1", "2"]);
            expect(labels[0]).toMatchObject({ x: 48, y: 48 });
            expectApart(labels);
            for (const l of labels) expect(Math.abs(l.y - 48)).toBeLessThanOrEqual(10.5);
        });

        test("nine: every label has a place of its own", () => {
            const labels = labelsOf(circles(12, 10.75, [9, 8, 7, 6, 5, 4, 3, 2, 1]));
            expect(labels).toHaveLength(9);
            expectApart(labels);
        });

        test("a place exactly one label away counts as clear, written as it was placed", () => {
            // centroids that make the clearance come out a hair short in floating point
            for (const shapes of [
                '<path d="M.6 1.6H2.6 M1.1 1.6H2.1"/>',
                '<path d="M10 1.29625H14 M11 1.29625H13"/>',
            ]) {
                const labels = labelsOf(shapes);
                expect(labels).toHaveLength(2);
                expectApart(labels);
            }
        });

        test("at the panel's edge: labels stay inside it", () => {
            const labels = labelsOf(
                '<circle cx="0.3" cy="12" r="0.3" fill="black"/><circle cx="0.3" cy="12" r="0.15" fill="black"/>',
            );
            expect(labels).toHaveLength(2);
            expectApart(labels);
        });
    });

    test("indices: a label per subpath at its centroid ×4, closed rings closed, open lines open", () => {
        const item = previewItem(request("sq", SQUARE_AND_LINE));
        expect(item.subpaths.map((s) => s.closed)).toEqual([true, false]);
        const html = previewHtml([item], { title: "t", indices: true });
        const row = rows(html)[0]!;
        // each label at its own subpath's centroid: the square's (12, 12) and the line's (12, 22), ×4
        const labels = [...row.matchAll(/<text x="([^"]*)" y="([^"]*)"[^>]*>([^<]*)<\/text>/g)].map(
            (m) => [m[3], m[1], m[2]],
        );
        expect(labels).toEqual([
            ["0", "48", "48"],
            ["1", "48", "88"],
        ]);
        const lines = [...row.matchAll(/<polyline [^>]*points="([^"]*)"/g)].map((m) =>
            m[1]!.split(" "),
        );
        expect(lines).toHaveLength(2);
        const [square, open] = lines as [string[], string[]];
        expect(square[0]).toBe(square[square.length - 1]!);
        expect(square).toHaveLength(5);
        expect(open[0]).not.toBe(open[open.length - 1]!);
        // without indices, no panel
        expect(previewHtml([item], { title: "t", indices: false })).not.toContain("<polyline");
    });

    test("each distinct drawing is defined once per row and shown by reference", () => {
        // with sizes [16, 24]: the unsized drawing, the 16 px one, and the 24 px one (the same body as the unsized)
        const item = previewItem(request("cal", lucide("calendar"), [16, 24]));
        const row = rows(previewHtml([item], { title: "t", indices: false }))[0]!;
        const defined = [...row.matchAll(/<g id="(r0-d\d+)">/g)].map((m) => m[1]!);
        expect(defined).toEqual(["r0-d0", "r0-d1"]);
        const used = (drawing: string) =>
            row.match(
                new RegExp(`data-drawing="${drawing}"[^>]*><use href="#([^"]+)"/></svg>`),
            )?.[1];
        for (const band of ["light", "dark"]) {
            for (const size of PREVIEW_SIZES) expect(used(`${band}-base-${size}`)).toBe("r0-d0");
            expect(used(`${band}-sized-16`)).toBe("r0-d1");
            for (const size of [20, 24, 32]) expect(used(`${band}-sized-${size}`)).toBe("r0-d0");
        }
        // every shown drawing is the one pickDrawing gives, its ids moved under its group's prefix
        const definition = (id: string) =>
            row.match(
                new RegExp(
                    `<g id="${id}">([\\s\\S]*?)</g><g id=|<g id="${id}">([\\s\\S]*?)</g></defs>`,
                ),
            );
        const body = (id: string) => {
            const m = definition(id);
            return m?.[1] ?? m?.[2];
        };
        for (const [kind, icon] of [
            ["base", item.base!],
            ["sized", item.sized!],
        ] as const)
            for (const size of PREVIEW_SIZES) {
                const id = used(`light-${kind}-${size}`)!;
                const d = pickDrawing(icon, size);
                expect(body(id)).toBe(reprefixIds(d.body, d.idPrefix, id));
            }
        expect(body("r0-d0")).toContain("<clipPath");
        expect(body("r0-d1")).toContain("<clipPath");
    });

    test("ids are unique and every url(#…) resolves inside its own svg", () => {
        const item = previewItem(request("cal", lucide("calendar"), [16, 24]));
        const html = previewHtml([item, previewItem(request("ring", lucide("lock"), [16]))], {
            title: "t",
            indices: true,
        });
        expect(html).toContain("<clipPath");
        const ids = [...html.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]);
        expect(ids.length).toBeGreaterThan(0);
        expect(new Set(ids).size).toBe(ids.length);
        let refs = 0;
        for (const svg of svgs(html)) {
            const own = new Set([...svg.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]));
            for (const m of svg.matchAll(/url\(#([^)]*)\)/g)) {
                refs++;
                expect(own.has(m[1])).toBe(true);
            }
        }
        expect(refs).toBe(count(html, /url\(#/g));
        expect(refs).toBeGreaterThan(0);
    });

    test("the source is only a base64 data image of its UTF-8 bytes; scripts never become markup", () => {
        const source =
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" onload="x()"><title>星 é</title>' +
            '<script>alert(1)</script><path d="M4 4 L20 20" stroke="black" fill="none"/></svg>';
        const item: PreviewItem = {
            pack: "custom",
            name: "star",
            source,
            base: null,
            sized: null,
            subpaths: [],
            error: "refused",
        };
        const html = previewHtml([item], { title: "t", indices: true });
        const m = html.match(/src="data:image\/svg\+xml;base64,([A-Za-z0-9+/=]*)"/);
        expect(m).not.toBeNull();
        expect(base64ToUtf8(m![1]!)).toBe(source);
        expect(html).not.toContain("<script");
        expect(html).not.toContain("onload=");
        expect(html).not.toContain("星");
    });

    test("names, titles and errors are escaped", () => {
        const item: PreviewItem = {
            pack: "custom",
            name: "<b>",
            source: null,
            base: null,
            sized: null,
            subpaths: [],
            error: "a & b",
            baseError: "c < d",
        };
        const html = previewHtml([item], { title: "<i>x</i>", indices: false });
        expect(html).not.toContain("<b>");
        expect(html).not.toContain("<i>");
        expect(html).toContain("&lt;b&gt;");
        expect(html).toContain("a &amp; b");
        expect(html).toContain("c &lt; d");
        expect(html).toContain("&lt;i&gt;x&lt;/i&gt;");
    });

    test("loads nothing: only data: sources, the website link, and # references", () => {
        const html = previewHtml(
            [
                previewItem(request("cal", lucide("calendar"), [16])),
                previewItem(request("sq", SQUARE_AND_LINE)),
            ],
            { title: "t", indices: true },
        );
        expect(html).toContain("https://pen-icons.bearingkind.com");
        expect(html).toContain("Pen Icons");
        // any quoting: every src or href attribute, and none in a form the scan cannot read
        const urls = [...html.matchAll(/\s(?:src|href)\s*=\s*("[^"]*"|'[^']*'|[^\s>]*)/gi)].map(
            (m) => m[1]!,
        );
        expect(urls.length).toBe(count(html, /\s(?:src|href)\s*=/gi));
        expect(urls.length).toBeGreaterThan(0);
        const ids = new Set([...html.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]));
        for (const quoted of urls) {
            expect(quoted.startsWith('"')).toBe(true);
            const url = quoted.slice(1, -1);
            // a reference within the page must name an element of it
            if (url.startsWith("#")) expect(ids.has(url.slice(1))).toBe(true);
            else
                expect(url.startsWith("data:") || url === "https://pen-icons.bearingkind.com").toBe(
                    true,
                );
        }
        expect(html.match(/url\((?!#)/g)).toBeNull();
        expect(html).not.toMatch(/@import|<script|<link|<iframe|<object|<embed/i);
    });

    test("an unsized drawing over a budget does not hide the configured sizes' drawings", () => {
        // 8 overlapping hatched squares: about 273 000 characters of markup without sizes (and at 24 px), over the
        // markup budget, and 207 000 at 16 px
        const squares = Array.from(
            { length: 8 },
            (_, i) =>
                `<rect x="${(i % 16) * 0.05}" y="${Math.floor(i / 16) * 0.05}" width="23" height="23" fill="#000"/>`,
        ).join("");
        const req = request("big", `<svg viewBox="0 0 24 24">${squares}</svg>`, [16]);
        const item = previewItem(req);
        expect(item.error).toBeNull();
        expect(item.base).toBeNull();
        expect(item.baseError).toContain("budget");
        expect(item.sized?.drawings.map((d) => d.size)).toEqual([16]);
        const row = rows(previewHtml([item], { title: "t", indices: false }))[0]!;
        expect(count(row, /data-drawing="light-sized-\d+"/g)).toBe(4);
        expect(row).toContain('class="note"');
        // without sizes the same failure is the icon's error
        const { sizes: _, ...unsized } = req;
        const plain = previewItem(unsized);
        expect(plain.error).toContain("budget");
        expect(plain.baseError).toBeNull();
        // when the configured size fails too, that is the error and there is no note
        const both = previewItem({ ...req, sizes: [24] });
        expect(both.error).toContain("budget");
        expect(both.baseError).toBeNull();
        expect(rows(previewHtml([both], { title: "t", indices: false }))[0]).not.toContain(
            'class="note"',
        );
    });

    test("head, rows and tail written in turn are the whole document", () => {
        const items = [
            previewItem(request("cal", lucide("calendar"), [16])),
            previewItem(request("sq", SQUARE_AND_LINE, [16])),
        ];
        const opts = { title: "t", indices: true };
        expect(
            previewHead({ ...opts, sized: true }) +
                items.map((item, i) => previewRow(i, item, true)).join("") +
                PREVIEW_TAIL,
        ).toBe(previewHtml(items, opts));
    });
});

function project(files: Record<string, string>, packages: string[] | "all" = "all"): string {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-preview-"));
    temps.push(dir);
    writeFileSync(join(dir, "package.json"), '{ "name": "app", "private": true }\n');
    if (packages === "all") symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"));
    else
        for (const pkg of packages) {
            mkdirSync(join(dir, "node_modules", pkg, ".."), { recursive: true });
            symlinkSync(join(repo, "node_modules", pkg), join(dir, "node_modules", pkg));
        }
    for (const [name, content] of Object.entries(files)) {
        mkdirSync(join(dir, name, ".."), { recursive: true });
        writeFileSync(join(dir, name), content);
    }
    return dir;
}

async function run(argv: string[], cwd: string) {
    const out: string[] = [];
    const err: string[] = [];
    const code = await main(argv, { out: (l) => out.push(l), err: (l) => err.push(l) }, { cwd });
    return { code, out, err };
}

const rowFor = (html: string, key: string): string | undefined =>
    rows(html).find((r) => r.startsWith(` data-icon="${key}"`));

describe("pen-icons preview", () => {
    test("writes the sheet beside the config (--out: relative to the working directory); exit 0", async () => {
        // Task 16's project, its config one folder down from the working directory
        const dir = project({
            "app/pen-icons.config.json": JSON.stringify({
                icons: { lucide: ["calendar"], "tabler-filled": ["heart"] },
                out: { dir: "icons", targets: ["svg", "react", "react-native"] },
            }),
        });
        const r = await run(["preview", "--config", "app/pen-icons.config.json"], dir);
        expect(r.code).toBe(0);
        const path = join(dir, "app/pen-icons-preview.html");
        expect(r.out).toContain(path);
        expect(existsSync(join(dir, "pen-icons-preview.html"))).toBe(false);
        const html = readFileSync(path, "utf8");
        expect(rows(html)).toHaveLength(2);
        expect(rowFor(html, "lucide/calendar")).toContain('data-drawing="light-base-16"');
        expect(rowFor(html, "tabler-filled/heart")).toContain('data-drawing="dark-base-32"');
        expect(html.endsWith("</html>\n")).toBe(true);
        const custom = await run(
            ["preview", "--config", "app/pen-icons.config.json", "--out", "sheet/p.html"],
            dir,
        );
        expect(custom.code).toBe(0);
        expect(rows(readFileSync(join(dir, "sheet/p.html"), "utf8"))).toHaveLength(2);
        expect(existsSync(join(dir, "app/sheet"))).toBe(false);
        // no temporary file is left behind
        expect(readdirSync(join(dir, "sheet"))).toEqual(["p.html"]);
    });

    test("a failed icon gets a row with its error beside the good one; exit 1", async () => {
        const dir = project({
            "pen-icons.config.json": JSON.stringify({
                icons: { custom: ["bad", "good"] },
                custom: { dir: "src-icons" },
                out: { dir: "icons", targets: ["svg"] },
            }),
            "src-icons/bad.svg":
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><text x="2" y="20">A</text></svg>',
            "src-icons/good.svg": SQUARE_AND_LINE,
        });
        const r = await run(["preview"], dir);
        expect(r.code).toBe(1);
        const html = readFileSync(join(dir, "pen-icons-preview.html"), "utf8");
        expect(rows(html)).toHaveLength(2);
        const bad = rowFor(html, "custom/bad")!;
        expect(bad).toContain('class="error"');
        expect(bad).toContain("text");
        expect(bad).not.toContain("data-drawing=");
        expect(rowFor(html, "custom/good")).toContain('data-drawing="light-base-16"');
        expect(r.err.some((l) => l.startsWith("custom/bad: src-icons/bad.svg: "))).toBe(true);
        expect(bad).toContain("src-icons/bad.svg: ");
    });

    test("a pack that cannot open gets one row naming the install command; the others stay", async () => {
        const dir = project(
            {
                "pen-icons.config.json": JSON.stringify({
                    icons: { lucide: ["calendar"], tabler: "*" },
                    out: { dir: "icons", targets: ["svg"] },
                }),
            },
            ["lucide-static"],
        );
        const r = await run(["preview"], dir);
        expect(r.code).toBe(1);
        const html = readFileSync(join(dir, "pen-icons-preview.html"), "utf8");
        expect(rows(html)).toHaveLength(2);
        expect(rowFor(html, "lucide/calendar")).toContain('data-drawing="dark-base-32"');
        const tabler = rowFor(html, "tabler")!;
        expect(tabler).toContain("npm i -D @tabler/icons");
    });

    test("an override reaches the preview, its indices and generate alike", async () => {
        const config = (overrides: object) =>
            JSON.stringify({
                icons: { lucide: ["calendar"] },
                sizes: [16, 24],
                overrides,
                out: { dir: "icons", targets: ["svg"] },
            });
        const plain = project({ "pen-icons.config.json": config({}) });
        expect((await run(["preview", "--indices"], plain)).code).toBe(0);
        const before = rowFor(
            readFileSync(join(plain, "pen-icons-preview.html"), "utf8"),
            "lucide/calendar",
        )!;
        expect(before).toContain("<clipPath");
        expect(before).toContain('class="r-body"');

        const dir = project({
            "pen-icons.config.json": config({ "lucide/calendar": { hatch: "none" } }),
        });
        expect((await run(["preview", "--indices"], dir)).code).toBe(0);
        const row = rowFor(
            readFileSync(join(dir, "pen-icons-preview.html"), "utf8"),
            "lucide/calendar",
        )!;
        expect(count(row, /data-drawing="light-base-\d+"/g)).toBe(4);
        expect(count(row, /data-drawing="light-sized-\d+"/g)).toBe(4);
        expect(row).not.toContain("<clipPath");
        expect(row).not.toContain('class="r-body"');
        expect(row).toContain("<polyline");
        expect((await run(["generate"], dir)).code).toBe(0);
        for (const file of ["calendar.svg", "calendar.16.svg"])
            expect(readFileSync(join(dir, "icons/svg/lucide", file), "utf8")).not.toContain(
                "<clipPath",
            );
    });

    test("preview fails exactly the icons generate refuses before drawing, with the same messages", async () => {
        const long = "l".repeat(251); // 255 bytes as <name>.svg, 258 as <name>.16.svg
        const config = JSON.stringify({
            icons: {
                lucide: ["Calendar", "calendar", "clock"],
                custom: ["arrow-up", "arrow_up", long],
            },
            custom: { dir: "src-icons" },
            sizes: [16, 24],
            overrides: {
                "lucide/calendar": { hatch: [999] },
                "lucide/house": { hatch: "none" },
            },
            out: { dir: "icons", targets: ["svg", "react"] },
        });
        const dir = project({
            "pen-icons.config.json": config,
            "src-icons/arrow-up.svg": SQUARE_AND_LINE,
            "src-icons/arrow_up.svg": SQUARE_AND_LINE,
            [`src-icons/${long}.svg`]: SQUARE_AND_LINE,
        });
        const r = await run(["preview"], dir);
        expect(r.code).toBe(1);
        const g = await run(["generate", "--check"], dir);
        expect(g.code).toBe(1);
        const failures = (lines: string[]) =>
            lines.filter((l) => /^(lucide|custom)\//.test(l)).sort();
        expect(failures(r.err)).toEqual(failures(g.err));
        expect(
            failures(r.err)
                .map((l) => l.slice(0, l.indexOf(":")))
                .sort(),
        ).toEqual(
            [
                "custom/arrow-up",
                "custom/arrow_up",
                `custom/${long}`,
                "lucide/Calendar",
                "lucide/calendar",
                "lucide/house",
            ].sort(),
        );
        const html = readFileSync(join(dir, "pen-icons-preview.html"), "utf8");
        // the rows carry the errors too; a clashing icon that draws is still shown
        for (const key of ["custom/arrow-up", "custom/arrow_up"]) {
            const row = rowFor(html, key)!;
            expect(row).toContain("component name collides");
            expect(row).toContain('data-drawing="light-base-16"');
        }
        expect(rowFor(html, "lucide/Calendar")).toContain("differing only in case");
        expect(rowFor(html, `custom/${long}`)).toContain("longer than 255 bytes");
        expect(rowFor(html, "lucide/house")).toContain("not among the generated icons");
        expect(rowFor(html, "lucide/clock")).not.toContain('class="error"');
    });

    test("the sheet is written in place: through a link, never over a read-only file, any name length", async () => {
        const dir = project({
            "pen-icons.config.json": JSON.stringify({
                icons: { lucide: ["calendar"] },
                out: { dir: "icons", targets: ["svg"] },
            }),
        });
        mkdirSync(join(dir, "real"));
        writeFileSync(join(dir, "real/sheet.html"), "old");
        symlinkSync("real/sheet.html", join(dir, "link.html"));
        expect((await run(["preview", "--out", "link.html"], dir)).code).toBe(0);
        expect(lstatSync(join(dir, "link.html")).isSymbolicLink()).toBe(true);
        expect(rows(readFileSync(join(dir, "real/sheet.html"), "utf8"))).toHaveLength(1);

        writeFileSync(join(dir, "locked.html"), "mine");
        chmodSync(join(dir, "locked.html"), 0o444);
        const locked = await run(["preview", "--out", "locked.html"], dir);
        expect(locked.code).toBe(1);
        expect(readFileSync(join(dir, "locked.html"), "utf8")).toBe("mine");

        const long = `${"p".repeat(250)}.html`;
        expect((await run(["preview", "--out", long], dir)).code).toBe(0);
        expect(rows(readFileSync(join(dir, long), "utf8"))).toHaveLength(1);
    });

    test("a config error exits 2", async () => {
        const dir = project({
            "pen-icons.config.json": JSON.stringify({ icons: { lucide: ["calendar"] }, wat: 1 }),
        });
        expect((await run(["preview"], dir)).code).toBe(2);
    });
});
