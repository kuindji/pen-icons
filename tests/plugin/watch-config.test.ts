import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { watchConfigInputs } from "../../src/plugin/watch-config.js";

const tmp = realpathSync(mkdtempSync(join(tmpdir(), "pen-icons-watch-config-")));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

let n = 0;
function project(files: Record<string, string>): string {
    const dir = join(tmp, `p${++n}`);
    for (const [name, content] of Object.entries(files)) {
        mkdirSync(join(dir, name, ".."), { recursive: true });
        writeFileSync(join(dir, name), content);
    }
    return dir;
}

type Seen = { kind: "config" | "custom"; path: string }[];

/** Waits until `seen` has an entry satisfying `match`, or fails after `ms`. */
async function until(seen: Seen, match: (s: Seen[number]) => boolean, ms = 5000): Promise<void> {
    const start = Date.now();
    while (!seen.some(match)) {
        if (Date.now() - start > ms) throw new Error(`not seen: ${JSON.stringify(seen)}`);
        await new Promise((r) => setTimeout(r, 25));
    }
}

const settle = (ms = 600): Promise<void> => new Promise((r) => setTimeout(r, ms));

const json = (seed: string): string =>
    JSON.stringify({ seed, custom: { dir: "./custom" }, icons: { custom: "*" } });

describe("watchConfigInputs", () => {
    test("a TS config taking over from JSON, an edit, and a removal each report the config", async () => {
        const dir = project({ "pen-icons.config.json": json("a"), "custom/ring.svg": "<svg/>" });
        const seen: Seen = [];
        const w = watchConfigInputs(dir, undefined, (kind, path) => seen.push({ kind, path }));
        try {
            await w.ready;
            await settle(300);
            expect(w.current().selected).toBe(join(dir, "pen-icons.config.json"));
            const ts = join(dir, "pen-icons.config.ts");
            writeFileSync(ts, 'export default { seed: "b" };\n');
            await until(seen, (s) => s.kind === "config");
            expect(w.current().selected).toBe(ts);
            await settle();
            seen.length = 0;
            writeFileSync(ts, 'export default { seed: "c" };\n');
            await until(seen, (s) => s.kind === "config");
            await settle();
            seen.length = 0;
            unlinkSync(ts);
            await until(seen, (s) => s.kind === "config");
            expect(w.current().selected).toBe(join(dir, "pen-icons.config.json"));
        } finally {
            w.close();
        }
    });

    test("an edit made while the config reloads after an earlier edit is reported too", async () => {
        // the config takes about 600 ms to evaluate, so the second edit lands during the reload the first one causes
        const slow = (seed: string): string =>
            `const t = Date.now();\nwhile (Date.now() - t < 600) {}\nexport default { seed: "${seed}" };\n`;
        const dir = project({ "pen-icons.config.mjs": slow("a") });
        const config = join(dir, "pen-icons.config.mjs");
        const seen: Seen = [];
        const w = watchConfigInputs(dir, undefined, (kind, path) => seen.push({ kind, path }));
        try {
            await w.ready;
            await settle(300);
            writeFileSync(config, slow("b"));
            await until(seen, (s) => s.kind === "config");
            await settle(150);
            writeFileSync(config, slow("cc"));
            await until(seen, () => seen.filter((s) => s.kind === "config").length >= 2, 8000);
        } finally {
            w.close();
        }
    }, 20_000);

    test("an edit of a file the config imports reports the config", async () => {
        const dir = project({
            "seed.mjs": 'export const seed = "one";\n',
            "pen-icons.config.mjs":
                'import { seed } from "./seed.mjs";\nexport default { seed };\n',
        });
        const seen: Seen = [];
        const w = watchConfigInputs(dir, undefined, (kind, path) => seen.push({ kind, path }));
        try {
            await w.ready;
            await settle(300);
            writeFileSync(join(dir, "seed.mjs"), 'export const seed = "two";\n');
            await until(seen, (s) => s.kind === "config" && s.path === join(dir, "seed.mjs"));
        } finally {
            w.close();
        }
    });

    test("creating a file a failing config imports but cannot find reports the config", async () => {
        const dir = project({
            "pen-icons.config.mjs":
                'import { seed } from "./seed.mjs";\nexport default { seed };\n',
        });
        const seen: Seen = [];
        const w = watchConfigInputs(dir, undefined, (kind, path) => seen.push({ kind, path }));
        try {
            await w.ready;
            await settle(300);
            writeFileSync(join(dir, "seed.mjs"), 'export const seed = "one";\n');
            await until(seen, (s) => s.kind === "config" && s.path === join(dir, "seed.mjs"));
            // the config loads now: seed.mjs is one of its files, so an edit is seen as before
            await settle();
            seen.length = 0;
            writeFileSync(join(dir, "seed.mjs"), 'export const seed = "two";\n');
            await until(seen, (s) => s.kind === "config" && s.path === join(dir, "seed.mjs"));
        } finally {
            w.close();
        }
    });

    test("custom SVGs added, changed and removed report custom; other files report nothing", async () => {
        const dir = project({ "pen-icons.config.json": json("a"), "custom/ring.svg": "<svg/>" });
        const seen: Seen = [];
        const w = watchConfigInputs(dir, undefined, (kind, path) => seen.push({ kind, path }));
        try {
            await w.ready;
            await settle(300);
            const star = join(dir, "custom/star.svg");
            writeFileSync(star, "<svg/>");
            await until(seen, (s) => s.kind === "custom" && s.path === star);
            writeFileSync(join(dir, "custom/ring.svg"), "<svg><g/></svg>");
            await until(
                seen,
                (s) => s.kind === "custom" && s.path === join(dir, "custom/ring.svg"),
            );
            unlinkSync(star);
            await settle();
            expect(seen.filter((s) => s.path === star).length).toBe(2);
            seen.length = 0;
            writeFileSync(join(dir, "custom/notes.txt"), "x");
            await settle();
            expect(seen).toEqual([]);
        } finally {
            w.close();
        }
    });

    test("writes into a dist/ under the root report nothing", async () => {
        const dir = project({ "pen-icons.config.json": json("a"), "custom/ring.svg": "<svg/>" });
        const seen: Seen = [];
        const w = watchConfigInputs(dir, undefined, (kind, path) => seen.push({ kind, path }));
        try {
            await w.ready;
            await settle(300);
            mkdirSync(join(dir, "dist/assets"), { recursive: true });
            writeFileSync(join(dir, "dist/index.js"), "x");
            writeFileSync(join(dir, "dist/assets/a.svg"), "<svg/>");
            writeFileSync(join(dir, "dist/pen-icons.config.ts"), "export default {};");
            await settle();
            expect(seen).toEqual([]);
        } finally {
            w.close();
        }
    });
});
