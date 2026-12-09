// The page's calls to the API: relative `api/…` URLs, with the per-run token when the page was opened with one.

const TOKEN_KEY = "pen-icons-token";
const TOKEN_HEADER = "X-Pen-Icons-Token";

/** A response the page did not want: its status and the server's message. */
export class ApiFailure extends Error {
    readonly status: number;

    constructor(status: number, message: string) {
        super(message);
        this.name = "ApiFailure";
        this.status = status;
    }
}

function stored(): string | null {
    try {
        return sessionStorage.getItem(TOKEN_KEY);
    } catch {
        return null;
    }
}

/** The token from `?t=` (kept in sessionStorage, so a reload keeps it; the address bar loses it), else the kept one. */
function takeToken(): string | null {
    const url = new URL(location.href);
    const fresh = url.searchParams.get("t");
    if (fresh === null) return stored();
    try {
        sessionStorage.setItem(TOKEN_KEY, fresh);
    } catch {
        // private mode: the token lives as long as this page
    }
    url.searchParams.delete("t");
    history.replaceState(history.state, "", url.href);
    return fresh;
}

let token = takeToken();

/** Forgets the token (Done): later calls go without it. */
export function clearToken(): void {
    token = null;
    try {
        sessionStorage.removeItem(TOKEN_KEY);
    } catch {
        // nothing kept
    }
}

function headers(json: boolean): Record<string, string> {
    const h: Record<string, string> = {};
    if (token !== null) h[TOKEN_HEADER] = token;
    if (json) h["Content-Type"] = "application/json";
    return h;
}

async function failure(r: Response): Promise<ApiFailure> {
    const text = await r.text().catch(() => "");
    return new ApiFailure(r.status, text === "" ? `${r.status} ${r.statusText}` : text);
}

const isJson = (r: Response): boolean =>
    (r.headers.get("Content-Type") ?? "").startsWith("application/json");

export async function getJson<T>(path: string): Promise<T> {
    const r = await fetch(path, { headers: headers(false), cache: "no-store" });
    if (!r.ok) throw await failure(r);
    return (await r.json()) as T;
}

/** The JSON answer, whatever its status (`save` answers 409 and 400 with a body); a text answer that is not ok throws. */
export async function postJson<T>(path: string, body: unknown): Promise<T> {
    const r = await fetch(path, {
        method: "POST",
        headers: headers(true),
        body: JSON.stringify(body),
    });
    if (isJson(r)) return (await r.json()) as T;
    throw r.ok ? new ApiFailure(r.status, "the answer is not JSON") : await failure(r);
}

/** For routes that answer 204. */
export async function postEmpty(path: string): Promise<void> {
    const r = await fetch(path, { method: "POST", headers: headers(false) });
    if (!r.ok) throw await failure(r);
}

export async function getText(path: string, signal?: AbortSignal): Promise<string> {
    const init: RequestInit = { headers: headers(false) };
    if (signal !== undefined) init.signal = signal;
    const r = await fetch(path, init);
    if (!r.ok) throw await failure(r);
    return r.text();
}
