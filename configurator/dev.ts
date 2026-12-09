// The configurator's dev bench: `bun run configurator [-- --port <n>] [-- --project <dir>]`. The page with hot
// reload, its workers built on each request, and the API over this repository (or a project, guarded as `tune` is).

import { resolve } from "node:path";
import { parseArgs } from "node:util";
import {
    checkRequest,
    handleApi,
    newToken,
    projectContext,
    type TuneContext,
} from "../src/node.js";
import { buildWorkers } from "./build-worker.js";
import { devContext } from "./dev-context.js";
import index from "./index.html";

const DEFAULT_PORT = 5317;
const TOKEN_HEADER = "x-pen-icons-token";

const { values } = parseArgs({
    args: Bun.argv.slice(2),
    options: { port: { type: "string" }, project: { type: "string" } },
    strict: true,
});

const port = values.port === undefined ? DEFAULT_PORT : Number(values.port);
if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new Error(`--port must be a port number, not "${values.port}"`);

const repo = resolve(import.meta.dir, "..");
const ctx: TuneContext =
    values.project === undefined ? devContext(repo) : await projectContext(resolve(values.project));
// with a project the API needs the token, exactly as under tune; the bench alone reads only this repository
const token = values.project === undefined ? null : newToken();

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
    const r = await handleApi(ctx, req.method, url.pathname, await req.text());
    return new Response(r.status === 204 ? null : r.body, {
        status: r.status,
        headers: { ...NO_STORE, "Content-Type": r.type },
    });
}

const server = Bun.serve({
    hostname: "127.0.0.1",
    port,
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
