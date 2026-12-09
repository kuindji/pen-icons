// The configurator's API (Node): routes over a TuneContext, shared by the `tune` server and the dev bench.

import { ConfigError } from "../config/errors.js";
import { ICON_NAME, PACK_IDS, type PackId } from "../packs/ids.js";
import { PackError } from "../packs/index.js";
import {
    type ConfigText,
    type ConfigTextRequest,
    type IconSet,
    type PackInfo,
    type SaveRequest,
    type SaveResult,
    type TuneInitial,
    validateConfigTextRequest,
    validateSaveRequest,
} from "../tune-protocol.js";

/** Where the page's icons and config come from, and where a save goes. */
export interface TuneContext {
    /** The config to start from; loads the config file again on every call. */
    initial(): Promise<TuneInitial>;
    /**
     * `packs`, `sets` and `svg` take the page's `revision` (under `tune`, from `?r=`): each rejects with ApiError 409
     * when the context's packs were loaded for another revision (another tab reloaded after the config changed), so a
     * page never mixes one load's config with another's lists or icons.
     */
    packs(revision?: string): Promise<PackInfo[]>;
    sets(revision?: string): Promise<IconSet[]>;
    svg(pack: PackId, name: string, revision?: string): Promise<string>;
    /** Rejects with an ApiError (409 when the config changed, 400 for a request it cannot serve). */
    configText(req: ConfigTextRequest): Promise<ConfigText>;
    save(req: SaveRequest): Promise<SaveResult>;
    /** Called on `POST /api/done`, when set. */
    done?(): void;
}

export interface ApiResponse {
    status: number;
    type: string;
    body: string;
}

/** A rejection a context means for the page: its status and message. */
export class ApiError extends Error {
    readonly status: number;

    constructor(status: number, message: string) {
        super(message);
        this.name = "ApiError";
        this.status = status;
    }
}

const JSON_TYPE = "application/json; charset=utf-8";
const TEXT_TYPE = "text/plain; charset=utf-8";

const json = (value: unknown, status = 200): ApiResponse => ({
    status,
    type: JSON_TYPE,
    body: JSON.stringify(value),
});

const text = (status: number, message: string): ApiResponse => ({
    status,
    type: TEXT_TYPE,
    body: message,
});

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The request body as JSON, or a 400. */
function parseBody(body: string): unknown {
    try {
        return JSON.parse(body);
    } catch {
        throw new ApiError(400, "the request body is not JSON");
    }
}

/** `raw` checked by `validate`, a ConfigError as a 400 with its message. */
function checked<T>(validate: (raw: unknown) => T, body: string): T {
    const raw = parseBody(body);
    try {
        return validate(raw);
    } catch (e) {
        if (e instanceof ConfigError) throw new ApiError(400, e.message);
        throw e;
    }
}

const SAVE_STATUS = { changed: 409, invalid: 400 } as const;

/** The routes under `/api/`, by method; null for a path that is not one. */
async function route(
    ctx: TuneContext,
    method: string,
    segments: string[],
    body: string,
    query: URLSearchParams,
): Promise<ApiResponse | null> {
    const [head, ...rest] = segments;
    const only = (wanted: string): ApiResponse | undefined =>
        method === wanted ? undefined : text(405, `${method} is not allowed here`);
    const revision = query.get("r") ?? undefined;
    if (revision !== undefined && revision !== "" && !/^[0-9a-f]{64}$/.test(revision))
        return text(400, 'r must be "" or 64 lowercase hex digits');
    if (rest.length === 0) {
        switch (head) {
            case "initial":
                return only("GET") ?? json(await ctx.initial());
            case "packs":
                return only("GET") ?? json(await ctx.packs(revision));
            case "sets":
                return only("GET") ?? json(await ctx.sets(revision));
            case "config-text":
                return (
                    only("POST") ??
                    json(await ctx.configText(checked(validateConfigTextRequest, body)))
                );
            case "save": {
                const wrong = only("POST");
                if (wrong !== undefined) return wrong;
                const r = await ctx.save(checked(validateSaveRequest, body));
                return json(r, r.ok ? 200 : SAVE_STATUS[r.reason]);
            }
            case "done": {
                const wrong = only("POST");
                if (wrong !== undefined) return wrong;
                ctx.done?.();
                return { status: 204, type: TEXT_TYPE, body: "" };
            }
        }
        return null;
    }
    if (head === "svg" && rest.length === 2) {
        const wrong = only("GET");
        if (wrong !== undefined) return wrong;
        let pack: string;
        let name: string;
        try {
            [pack, name] = rest.map((s) => decodeURIComponent(s)) as [string, string];
        } catch {
            return text(404, "not found");
        }
        const id = PACK_IDS.find((p) => p === pack);
        if (id === undefined || !ICON_NAME.test(name)) return text(404, "no such icon");
        try {
            return { status: 200, type: "image/svg+xml", body: await ctx.svg(id, name, revision) };
        } catch (e) {
            if (e instanceof PackError && e.code === "missing-icon") return text(404, e.message);
            throw e;
        }
    }
    return null;
}

/**
 * Answers one API request: `path` is the URL's path (a query string is ignored), `body` the request's text. Never
 * rejects: a failure is a response with its status and message.
 */
export async function handleApi(
    ctx: TuneContext,
    method: string,
    path: string,
    body: string,
): Promise<ApiResponse> {
    const at = path.indexOf("?");
    const bare = at < 0 ? path : path.slice(0, at);
    const query = new URLSearchParams(at < 0 ? "" : path.slice(at + 1));
    if (!bare.startsWith("/api/")) return text(404, "not found");
    try {
        return (
            (await route(ctx, method, bare.slice("/api/".length).split("/"), body, query)) ??
            text(404, "not found")
        );
    } catch (e) {
        if (e instanceof ApiError) return text(e.status, e.message);
        return text(500, describe(e));
    }
}
