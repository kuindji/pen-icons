// The `tune` server (Node): the built configurator and the API, on 127.0.0.1 only, every request through the guard.

import { readFile, realpath, stat } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, resolve, sep } from "node:path";
import { handleApi, type TuneContext } from "./api.js";
import { checkRequest, isApiPath, newToken } from "./guard.js";

export interface TuneServerOptions {
    ctx: TuneContext;
    /** The built page's folder. */
    staticDir: string;
    /** Default 0: a free port. */
    port?: number;
    /** Default: a new one (newToken). */
    token?: string;
}

export interface TuneServer {
    /** `http://127.0.0.1:<port>/?t=<token>` */
    url: string;
    address: string;
    port: number;
    token: string;
    /** Settles on `POST /api/done` or close(). */
    done: Promise<void>;
    /** Stops the listener; idempotent. */
    close(): Promise<void>;
}

export const TOKEN_HEADER = "x-pen-icons-token";

/** The largest request body the API reads (the dev bench uses the same limit). */
export const MAX_BODY = 4 * 1024 * 1024;

const TYPES: Record<string, string> = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".svg": "image/svg+xml",
    ".json": "application/json; charset=utf-8",
    ".ttf": "font/ttf",
    ".woff2": "font/woff2",
    ".txt": "text/plain; charset=utf-8",
    ".map": "application/json; charset=utf-8",
};

const isWithin = (inner: string, outer: string): boolean =>
    inner === outer || inner.startsWith(outer.endsWith(sep) ? outer : outer + sep);

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function send(res: ServerResponse, status: number, type: string, body: string | Buffer): void {
    res.statusCode = status;
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (status === 204) {
        res.end();
        return;
    }
    res.setHeader("Content-Type", type);
    res.end(body);
}

const plain = (res: ServerResponse, status: number, message: string): void =>
    send(res, status, "text/plain; charset=utf-8", message);

/** The request's body as text; null as soon as it is larger than MAX_BODY (declared or sent). */
function readBody(req: IncomingMessage): Promise<string | null> {
    const declared = Number(req.headers["content-length"] ?? 0);
    if (declared > MAX_BODY) return Promise.resolve(null);
    return new Promise((done, reject) => {
        const chunks: Buffer[] = [];
        let size = 0;
        const onData = (chunk: Buffer): void => {
            size += chunk.length;
            if (size <= MAX_BODY) {
                chunks.push(chunk);
                return;
            }
            req.off("data", onData);
            req.resume();
            done(null);
        };
        req.on("data", onData);
        req.on("end", () => done(Buffer.concat(chunks).toString("utf8")));
        req.on("error", reject);
    });
}

/** The file under `root` a request path names (`/` is index.html); undefined when it is not a file inside `root`. */
export async function staticFile(root: string, path: string): Promise<string | undefined> {
    let rel: string;
    try {
        rel = decodeURIComponent(path.split("?")[0] ?? "");
    } catch {
        return undefined;
    }
    if (rel.includes("\0") || !rel.startsWith("/")) return undefined;
    if (rel === "/") rel = "/index.html";
    let realRoot: string;
    let real: string;
    try {
        realRoot = await realpath(root);
        real = await realpath(resolve(realRoot, `.${rel}`));
        if (!isWithin(real, realRoot) || !(await stat(real)).isFile()) return undefined;
    } catch {
        return undefined;
    }
    return real;
}

async function serveStatic(root: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method !== "GET" && req.method !== "HEAD") return plain(res, 405, "not allowed");
    const file = await staticFile(root, req.url ?? "/");
    if (file === undefined) return plain(res, 404, "not found");
    const type = TYPES[extname(file).toLowerCase()] ?? "application/octet-stream";
    send(res, 200, type, req.method === "HEAD" ? "" : await readFile(file));
}

/** Starts the `tune` server on 127.0.0.1. */
export async function startTuneServer(o: TuneServerOptions): Promise<TuneServer> {
    const token = o.token ?? newToken();
    let settle: () => void = () => undefined;
    const done = new Promise<void>((r) => (settle = r));
    const { ctx } = o;
    // set by POST /api/done: `done` settles once that response is sent
    let doneAsked = false;
    const wired: TuneContext = {
        initial: () => ctx.initial(),
        packs: (revision) => ctx.packs(revision),
        sets: (revision) => ctx.sets(revision),
        svg: (pack, name, revision) => ctx.svg(pack, name, revision),
        configText: (req) => ctx.configText(req),
        save: (req) => ctx.save(req),
        done: () => {
            ctx.done?.();
            doneAsked = true;
        },
    };
    let port = 0;
    const server = createServer((req, res) => {
        void (async () => {
            const path = req.url ?? "/";
            const header = req.headers[TOKEN_HEADER];
            const allowed = checkRequest({
                host: req.headers.host,
                path,
                token: typeof header === "string" ? header : undefined,
                port,
                expected: token,
            });
            if (allowed !== 200) return plain(res, 403, "forbidden");
            if (!isApiPath(path)) return serveStatic(o.staticDir, req, res);
            const body = await readBody(req);
            if (body === null) {
                // the rest of the upload is not read: the connection ends with this answer
                res.setHeader("Connection", "close");
                return plain(res, 413, "the request body is too large");
            }
            const r = await handleApi(wired, req.method ?? "GET", path, body);
            if (doneAsked) {
                res.setHeader("Connection", "close");
                res.once("finish", settle);
            }
            send(res, r.status, r.type, r.body);
        })().catch((e: unknown) => {
            if (!res.headersSent) plain(res, 500, describe(e));
            else res.destroy();
        });
    });
    await new Promise<void>((ready, reject) => {
        server.once("error", reject);
        server.listen(o.port ?? 0, "127.0.0.1", () => {
            server.off("error", reject);
            ready();
        });
    });
    const address = server.address() as AddressInfo;
    port = address.port;
    let closing: Promise<void> | undefined;
    const close = (): Promise<void> => {
        closing ??= new Promise<void>((closed) => {
            server.close(() => closed());
            server.closeIdleConnections();
            // a connection still busy after a moment (a stalled request) is cut
            setTimeout(() => server.closeAllConnections(), 1000).unref();
        }).then(settle);
        return closing;
    };
    return {
        url: `http://127.0.0.1:${port}/?t=${token}`,
        address: address.address,
        port,
        token,
        done,
        close,
    };
}
