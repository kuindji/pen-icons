// The one rule for every server that can read a project (`tune`, and the dev bench with --project): the right Host,
// and on the API the per-run token (Node).

import { randomBytes, timingSafeEqual } from "node:crypto";

/** A per-run token: 32 hex characters. */
export function newToken(): string {
    return randomBytes(16).toString("hex");
}

/** Whether `path` (a request target, query and all) is under `/api`. */
export function isApiPath(path: string): boolean {
    const bare = path.split("?")[0] ?? "";
    return bare === "/api" || bare.startsWith("/api/");
}

function sameToken(a: string, b: string): boolean {
    const x = Buffer.from(a, "utf8");
    const y = Buffer.from(b, "utf8");
    return x.length === y.length && timingSafeEqual(x, y);
}

export interface RequestFacts {
    /** The Host header. */
    host: string | undefined;
    /** The request target (path and query). */
    path: string;
    /** The X-Pen-Icons-Token header. */
    token: string | undefined;
    /** The port the server listens on. */
    port: number;
    /** The token the API needs; null: host-only (the dev bench without --project). */
    expected: string | null;
}

/**
 * 403 when the Host is not `127.0.0.1:<port>` or `localhost:<port>` (DNS rebinding), and on `/api/*` when a token is
 * expected and the request's differs; else 200.
 */
export function checkRequest(o: RequestFacts): 200 | 403 {
    if (o.host !== `127.0.0.1:${o.port}` && o.host !== `localhost:${o.port}`) return 403;
    if (!isApiPath(o.path) || o.expected === null) return 200;
    return o.token !== undefined && sameToken(o.token, o.expected) ? 200 : 403;
}
