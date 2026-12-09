// The configurator's dev bench: `bun run configurator [-- --port <n>] [-- --project <dir>]`. The page with hot
// reload, its workers built on each request, and the API over this repository (or a project, guarded as `tune` is).

import { resolve } from "node:path";
import { parseArgs } from "node:util";
import {
    checkRequest,
    handleApi,
    MAX_BODY,
    newToken,
    projectContext,
    type TuneContext,
} from "../src/node.js";
import { buildWorkers } from "./build-worker.js";
import { devContext } from "./dev-context.js";
import index from "./index.html";

const DEFAULT_PORT = 5317;
const TOKEN_HEADER = "x-pen-icons-token";

/** What outlives a hot reload: an open page keeps its token, and saves stay one at a time. */
interface Bench {
    /** The project folder, or "" for this repository. */
    key: string;
    ctx: TuneContext;
    /** Null: host-only (the bench reads only this repository). */
    token: string | null;
}

const kept = globalThis as typeof globalThis & { penIconsBench?: Bench };

async function setUp(): Promise<{ bench: Bench; port: number }> {
    const { values } = parseArgs({
        args: Bun.argv.slice(2),
        options: { port: { type: "string" }, project: { type: "string" } },
        strict: true,
    });
    const port = values.port === undefined ? DEFAULT_PORT : Number(values.port);
    if (!/^\d+$/.test(values.port ?? "0") || !Number.isInteger(port) || port > 65535)
        throw new Error(`--port must be a port number, not "${values.port}"`);
    const key = values.project === undefined ? "" : resolve(values.project);
    const previous = kept.penIconsBench;
    if (previous !== undefined && previous.key === key) return { bench: previous, port };
    const repo = resolve(import.meta.dir, "..");
    // with a project the API needs the token, exactly as under tune
    const bench: Bench =
        key === ""
            ? { key, ctx: devContext(repo), token: null }
            : { key, ctx: await projectContext(key), token: newToken() };
    kept.penIconsBench = bench;
    return { bench, port };
}

let started: { bench: Bench; port: number };
try {
    started = await setUp();
} catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    // under --hot the process would otherwise wait for a change
    process.exit(1);
}
const { ctx, token } = started.bench;
const port = started.port;

let listening = 0;

/** A 403 response when the request fails the guard. */
function refused(req: Request): Response | undefined {
    const url = new URL(req.url);
    const status = checkRequest({
        host: req.headers.get("host") ?? undefined,
        path: `${url.pathname}${url.search}`,
        token: req.headers.get(TOKEN_HEADER) ?? undefined,
        port: listening,
        expected: token,
    });
    return status === 403 ? new Response("forbidden", { status: 403 }) : undefined;
}

const NO_STORE = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

async function worker(req: Request, file: string): Promise<Response> {
    const denied = refused(req);
    if (denied !== undefined) return denied;
    try {
        const { files } = await buildWorkers({ minify: false });
        return new Response(files.get(file) ?? "", {
            headers: { ...NO_STORE, "Content-Type": "text/javascript; charset=utf-8" },
        });
    } catch (e) {
        return new Response(e instanceof Error ? e.message : String(e), { status: 500 });
    }
}

async function api(req: Request): Promise<Response> {
    const denied = refused(req);
    if (denied !== undefined) return denied;
    const url = new URL(req.url);
    const r = await handleApi(ctx, req.method, `${url.pathname}${url.search}`, await req.text());
    // Done stops the bench as it stops tune (the page then says so and forgets its token)
    if (url.pathname === "/api/done" && r.status === 204) {
        console.log("Done: the page asked the bench to stop.");
        setTimeout(() => process.exit(0), 100);
    }
    return new Response(r.status === 204 ? null : r.body, {
        status: r.status,
        headers: { ...NO_STORE, "Content-Type": r.type },
    });
}

const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
    maxRequestBodySize: MAX_BODY,
    development: { hmr: true },
    routes: {
        "/": index,
        "/worker.js": (req) => worker(req, "worker.js"),
        "/bundle-worker.js": (req) => worker(req, "bundle-worker.js"),
        "/api/*": api,
    },
    fetch: () => new Response("not found", { status: 404 }),
});
listening = server.port ?? port;

const base = `http://127.0.0.1:${listening}/`;
console.log(token === null ? base : `${base}?t=${token}`);
