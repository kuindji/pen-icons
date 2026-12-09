import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { TuneContext } from "../../src/tune/api.js";
import { checkRequest, newToken } from "../../src/tune/guard.js";
import { startTuneServer, type TuneServer } from "../../src/tune/server.js";
import { raw } from "../raw-http.js";

const temps: string[] = [];
const servers: TuneServer[] = [];
afterAll(async () => {
    for (const s of servers) await s.close();
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

const temp = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-server-"));
    temps.push(dir);
    return dir;
};

const fail = (): Promise<never> => Promise.reject(new Error("not in this test"));

/** The revisions svg() was asked with. */
const svgRevisions: (string | undefined)[] = [];

/** A context whose initial() answers a marker and svg() records its revision; nothing else is used. */
const ctx: TuneContext = {
    initial: async () => JSON.parse('{"marker":1}'),
    packs: fail,
    sets: fail,
    svg: async (_pack, _name, revision) => {
        svgRevisions.push(revision);
        return "<svg/>";
    },
    configText: fail,
    save: fail,
};

async function serve(): Promise<{ server: TuneServer; dir: string; outside: string }> {
    const dir = temp();
    const outside = temp();
    writeFileSync(join(dir, "index.html"), "<!doctype html><p>page</p>");
    writeFileSync(join(dir, "app.js"), "export {};");
    writeFileSync(join(outside, "secret.txt"), "secret");
    symlinkSync(join(outside, "secret.txt"), join(dir, "linked.txt"));
    const server = await startTuneServer({ ctx, staticDir: dir });
    servers.push(server);
    return { server, dir, outside };
}

describe("checkRequest", () => {
    const base = { port: 4000, expected: "t0k" };
    test.each([
        ["right host and token", { host: "127.0.0.1:4000", path: "/api/x", token: "t0k" }, 200],
        ["localhost", { host: "localhost:4000", path: "/api/x", token: "t0k" }, 200],
        ["a foreign host", { host: "evil.example:4000", path: "/api/x", token: "t0k" }, 403],
        [
            "a foreign host on a static path",
            { host: "evil.example:4000", path: "/", token: undefined },
            403,
        ],
        ["no host", { host: undefined, path: "/", token: undefined }, 403],
        ["another port", { host: "127.0.0.1:4001", path: "/api/x", token: "t0k" }, 403],
        ["no token", { host: "127.0.0.1:4000", path: "/api/x", token: undefined }, 403],
        ["a wrong token", { host: "127.0.0.1:4000", path: "/api/x", token: "nope" }, 403],
        ["a query on /api", { host: "127.0.0.1:4000", path: "/api?x=1", token: undefined }, 403],
        [
            "a static path without a token",
            { host: "127.0.0.1:4000", path: "/app.js", token: undefined },
            200,
        ],
    ] as const)("%s", (_, o, status) => {
        expect(checkRequest({ ...base, ...o })).toBe(status);
    });

    test("host-only mode: no token needed, the host still checked", () => {
        const o = { port: 4000, expected: null, path: "/api/x", token: undefined };
        expect(checkRequest({ ...o, host: "127.0.0.1:4000" })).toBe(200);
        expect(checkRequest({ ...o, host: "evil.example:4000" })).toBe(403);
    });

    test("newToken: 32 hex characters, new each time", () => {
        expect(newToken()).toMatch(/^[0-9a-f]{32}$/);
        expect(newToken()).not.toBe(newToken());
    });
});

describe("startTuneServer", () => {
    test("serves the page, guards the API, stays inside its folder, on 127.0.0.1 only", async () => {
        const { server, dir, outside } = await serve();
        expect(server.address).toBe("127.0.0.1");
        expect(server.url).toBe(`http://127.0.0.1:${server.port}/?t=${server.token}`);
        const page = await raw(server.port, "/");
        expect(page.status).toBe(200);
        expect(page.body).toBe("<!doctype html><p>page</p>");
        const token = { "x-pen-icons-token": server.token };
        expect((await raw(server.port, "/api/initial")).status).toBe(403);
        expect((await raw(server.port, "/api/initial", { "x-pen-icons-token": "x" })).status).toBe(
            403,
        );
        expect(
            (
                await raw(server.port, "/api/initial", {
                    ...token,
                    host: `evil.example:${server.port}`,
                })
            ).status,
        ).toBe(403);
        expect((await raw(server.port, "/", { host: `evil.example:${server.port}` })).status).toBe(
            403,
        );
        const ok = await raw(server.port, "/api/initial", token);
        expect(ok.status).toBe(200);
        expect(JSON.parse(ok.body)).toEqual({ marker: 1 });
        // the outside folder is a sibling of the static one: a server without containment would serve it
        const sibling = `/../${basename(outside)}/secret.txt`;
        expect((await raw(server.port, sibling)).status).toBe(404);
        expect((await raw(server.port, sibling.replaceAll("..", "%2e%2e"))).status).toBe(404);
        expect((await raw(server.port, "/linked.txt")).status).toBe(404);
        expect((await raw(server.port, "/missing.js")).status).toBe(404);
        expect((await raw(server.port, "/app.js")).status).toBe(200);
        // an icon's revision travels in the query
        const r = "c".repeat(64);
        expect((await raw(server.port, `/api/svg/lucide/bell?r=${r}`, token)).status).toBe(200);
        expect(svgRevisions).toEqual([r]);
        expect(dir).toBeTruthy();
    });

    test("an API body declared larger than the limit is refused at once", async () => {
        const { server } = await serve();
        const r = await raw(
            server.port,
            "/api/save",
            { "x-pen-icons-token": server.token, "content-length": String(5 * 1024 * 1024) },
            "POST",
            "{",
        );
        expect(r.status).toBe(413);
    });

    test("POST /api/done settles done; close() twice resolves both times", async () => {
        const { server } = await serve();
        let settled = false;
        void server.done.then(() => (settled = true));
        const r = await raw(
            server.port,
            "/api/done",
            { "x-pen-icons-token": server.token },
            "POST",
        );
        expect(r.status).toBe(204);
        await server.done;
        expect(settled).toBe(true);
        await server.close();
        await server.close();
    });

    test("close() settles done and stops the listener", async () => {
        const { server } = await serve();
        const closing = [server.close(), server.close()];
        await Promise.all(closing);
        await server.done;
        await expect(raw(server.port, "/")).rejects.toThrow();
    });
});
