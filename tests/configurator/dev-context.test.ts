import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { devContext } from "../../configurator/dev-context.js";
import { FIXTURE_ICONS } from "../../scripts/fixture.js";
import { raw } from "../raw-http.js";

const repo = resolve(import.meta.dir, "../..");
const temps: string[] = [];
const benches: { kill(): void }[] = [];
afterAll(() => {
    for (const b of benches) b.kill();
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

describe("devContext", () => {
    const ctx = devContext(repo);

    test("initial: Pen at its defaults, the fixture seed, sizes 16 and 24, the fixture's icons", async () => {
        const i = await ctx.initial();
        expect(i.payload.style).toBe("pen");
        expect(i.payload.seed).toBe("fixture");
        expect(i.payload.sizes).toEqual([16, 24]);
        expect(i.payload.icons).toEqual({
            lucide: ["bell", "bot", "calendar", "ellipsis", "settings", "shopping-cart"],
            tabler: ["calendar"],
            "tabler-filled": ["heart", "keyboard", "star"],
        });
        expect(i.custom).toEqual(["crossing", "ring"]);
        expect(i.customDir).toBe("tests/fixtures/custom");
        expect(i.targets).toEqual(["svg"]);
        expect(i.file).toBeNull();
        expect(i.canSave).toBe(false);
        expect(i.generator).toMatch(/^pen-icons@/);
    });

    test("sets: the fixture in order, then the three samples", async () => {
        const sets = await ctx.sets();
        expect(sets.map((s) => s.id)).toEqual([
            "fixture",
            "sample-lucide",
            "sample-tabler",
            "sample-tabler-filled",
        ]);
        const fixture: { pack: string; name: string }[] = sets[0]?.icons ?? [];
        expect(fixture).toEqual(FIXTURE_ICONS);
        const lucide = JSON.parse(readFileSync(join(repo, "samples/lucide.json"), "utf8"));
        expect(sets[1]?.icons).toHaveLength(lucide.length);
        expect(sets[1]?.icons[0]).toEqual({ pack: "lucide", name: lucide[0] });
    });

    test("packs and svg come from this repo; saving is refused", async () => {
        const packs = await ctx.packs();
        expect(packs.map((p) => p.id)).toEqual(["lucide", "tabler", "tabler-filled", "custom"]);
        expect(packs.every((p) => p.error === null)).toBe(true);
        expect(await ctx.svg("custom", "ring")).toBe(
            readFileSync(join(repo, "tests/fixtures/custom/ring.svg"), "utf8"),
        );
        const i = await ctx.initial();
        expect(await ctx.save({ payload: i.payload, custom: [], revision: "", text: "" })).toEqual({
            ok: false,
            reason: "invalid",
            message: "saving is off on the dev bench",
        });
    });
});

/** Starts `bun configurator/dev.ts` with `args`; resolves to its printed URL once it listens. */
async function startBench(args: string[]): Promise<URL> {
    const child = Bun.spawn(["bun", "configurator/dev.ts", ...args], {
        cwd: repo,
        stdout: "pipe",
        stderr: "inherit",
    });
    benches.push(child);
    const reader = child.stdout.getReader();
    const decoder = new TextDecoder();
    let seen = "";
    for (;;) {
        const { value, done } = await reader.read();
        if (done) throw new Error(`the bench stopped: ${seen}`);
        seen += decoder.decode(value);
        const m = /http:\/\/127\.0\.0\.1:\d+\/\S*/.exec(seen);
        if (m !== null) {
            reader.releaseLock();
            return new URL(m[0]);
        }
    }
}

describe("the --project bench", () => {
    test("guards the API like tune: host and token", async () => {
        const dir = mkdtempSync(join(tmpdir(), "pen-icons-bench-"));
        temps.push(dir);
        symlinkSync(join(repo, "node_modules"), join(dir, "node_modules"));
        const config = `${JSON.stringify({ seed: "bench", icons: { lucide: ["bell"] } })}\n`;
        writeFileSync(join(dir, "pen-icons.config.json"), config);
        const url = await startBench(["--port", "0", "--project", dir]);
        const port = Number(url.port);
        const token = url.searchParams.get("t") ?? "";
        expect(token).toMatch(/^[0-9a-f]{32}$/);
        const t = { "x-pen-icons-token": token };
        expect(
            (await raw(port, "/api/initial", { ...t, host: `evil.example:${port}` })).status,
        ).toBe(403);
        expect((await raw(port, "/api/initial")).status).toBe(403);
        expect((await raw(port, "/api/initial", { "x-pen-icons-token": "nope" })).status).toBe(403);
        const ok = await raw(port, "/api/initial", t);
        expect(ok.status).toBe(200);
        expect(JSON.parse(ok.body).payload.seed).toBe("bench");
        // a save that would succeed with the token: config-text gives its text for the current revision
        const initial = JSON.parse(ok.body);
        const request = {
            payload: { ...initial.payload, seed: "theirs" },
            custom: [],
            revision: initial.file.revision,
        };
        const preview = await raw(port, "/api/config-text", t, "POST", JSON.stringify(request));
        expect(preview.status).toBe(200);
        const saveBody = JSON.stringify({ ...request, text: JSON.parse(preview.body).text });
        expect((await raw(port, "/api/save", {}, "POST", saveBody)).status).toBe(403);
        expect(
            (await raw(port, "/api/save", { "x-pen-icons-token": "nope" }, "POST", saveBody))
                .status,
        ).toBe(403);
        expect(
            (await raw(port, "/api/save", { ...t, host: `evil.example:${port}` }, "POST", saveBody))
                .status,
        ).toBe(403);
        expect(readFileSync(join(dir, "pen-icons.config.json"), "utf8")).toBe(config);
        // the same save with the token goes through
        expect((await raw(port, "/api/save", t, "POST", saveBody)).status).toBe(200);
        expect(readFileSync(join(dir, "pen-icons.config.json"), "utf8")).toContain("theirs");
        expect((await raw(port, "/worker.js", { host: `evil.example:${port}` })).status).toBe(403);
    }, 60_000);
});
