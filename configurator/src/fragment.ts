// The page's state in the URL fragment: `v` and `c` exactly as encodeTuneUrl writes them (format version 1), then
// the view as `p` and the draft's base revision as `r`. Custom icon names never enter it.

import {
    canonicalJson,
    decodeTuneFragment,
    encodeTuneUrl,
    resolveStyle,
    STYLE_NAMES,
    TARGETS,
    type Target,
} from "../../src/index.js";
import { type Compare, type PageState, THEMES, type View } from "./state.js";

const REVISION = /^[0-9a-f]{64}$/;

function toBase64Url(text: string): string {
    const bytes = new TextEncoder().encode(text);
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): string {
    if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) throw new Error("is not base64url");
    const b = s.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b + "=".repeat((4 - (b.length % 4)) % 4));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
}

const isCustomKey = (key: string): boolean => key.startsWith("custom/");

/** The view as it goes into `p`: no filter, no page, no custom focus. */
function storedView(v: View): Record<string, unknown> {
    return {
        set: v.set,
        compare: v.compare,
        focus: v.focus !== null && isCustomKey(v.focus) ? null : v.focus,
        targets: v.targets,
        theme: v.theme,
    };
}

export function encodeFragment(s: PageState): string {
    const url = encodeTuneUrl(s.payload, "http://localhost/");
    let out = `${url.slice(url.indexOf("#") + 1)}&p=${toBase64Url(canonicalJson(storedView(s.view)))}`;
    if (s.base !== null) out += `&r=${s.base}`;
    return out;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const isRecord = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);

class ViewError extends Error {}

/** A value from the link, for a message: JSON, short; never throws (the link may hold anything). */
function show(v: unknown): string {
    let text: string | undefined;
    try {
        text = JSON.stringify(v);
    } catch {
        text = undefined;
    }
    if (text === undefined) return "a value that is not JSON";
    return text.length > 40 ? `${text.slice(0, 40)}…` : text;
}

function targetsOf(raw: unknown): Target[] {
    if (!Array.isArray(raw)) throw new ViewError("targets must be a list");
    const out: Target[] = [];
    for (const t of raw) {
        const target = TARGETS.find((k) => k === t);
        if (target === undefined) throw new ViewError(`unknown download target ${show(t)}`);
        if (!out.includes(target)) out.push(target);
    }
    return TARGETS.filter((t) => out.includes(t));
}

/** The compare part, checked against the payload's style; a ViewError when it is not one. */
function compareOf(raw: unknown, style: string): Compare {
    if (!isRecord(raw)) throw new ViewError("compare must be an object");
    switch (raw.kind) {
        case "none":
            return { kind: "none" };
        case "defaults":
            return { kind: "defaults" };
        case "style": {
            const name = STYLE_NAMES.find((n) => n === raw.style);
            if (name === undefined) throw new ViewError(`unknown style ${show(raw.style)}`);
            return { kind: "style", style: name };
        }
        case "pinned":
            try {
                return { kind: "pinned", settings: resolveStyle(style, raw.settings).settings };
            } catch (e) {
                throw new ViewError(`the pinned settings do not fit ${style}: ${message(e)}`);
            }
        default:
            throw new ViewError(`unknown compare ${show(raw.kind)}`);
    }
}

/** The view in `p`: the view and an optional message about its compare; throws when the rest is not a view. */
function viewOf(p: string, style: string): { view: View; problem: string | null } {
    let raw: unknown;
    try {
        raw = JSON.parse(fromBase64Url(p));
    } catch {
        throw new ViewError("it is not base64url of JSON");
    }
    if (!isRecord(raw)) throw new ViewError("it is not an object");
    const { set, focus, theme } = raw;
    if (typeof set !== "string") throw new ViewError("set must be a string");
    if (focus !== null && typeof focus !== "string")
        throw new ViewError("focus must be a string or null");
    const t = THEMES.find((k) => k === theme);
    if (t === undefined) throw new ViewError(`unknown theme ${show(theme)}`);
    const targets = targetsOf(raw.targets);
    let compare: Compare = { kind: "none" };
    let problem: string | null = null;
    try {
        compare = compareOf(raw.compare, style);
    } catch (e) {
        problem = `The compare column was reset: ${message(e)}.`;
    }
    return {
        view: { set, filter: "", page: 0, compare, focus, targets, theme: t },
        problem,
    };
}

/**
 * The state in `fragment` over `fallback`. A bad `c` gives `fallback` whole; a bad `p` keeps the payload with
 * `fallback.view`; no `r` leaves the draft unbound. `error` says what was dropped, for the page to show.
 */
export function decodeFragment(
    fragment: string,
    fallback: PageState,
): { state: PageState; error: string | null } {
    const text = fragment.startsWith("#") ? fragment.slice(1) : fragment;
    if (text === "") return { state: fallback, error: null };
    let payload: PageState["payload"];
    try {
        payload = decodeTuneFragment(text);
    } catch (e) {
        return {
            state: fallback,
            error: `The link's settings could not be read (${message(e)}); starting from the defaults.`,
        };
    }
    const params = new URLSearchParams(text);
    const problems: string[] = [];
    let view = fallback.view;
    const ps = params.getAll("p");
    if (ps.length > 1) problems.push("The link has more than one view; showing the default view.");
    else if (ps.length === 1) {
        try {
            const got = viewOf(ps[0] ?? "", payload.style);
            view = got.view;
            if (got.problem !== null) problems.push(got.problem);
        } catch (e) {
            problems.push(
                `The link's view could not be used (${message(e)}); showing the default view.`,
            );
        }
    }
    let base: string | null = null;
    const rs = params.getAll("r");
    if (rs.length === 1 && (rs[0] === "" || REVISION.test(rs[0] ?? ""))) base = rs[0] ?? "";
    else if (rs.length > 0)
        problems.push("The link's config revision is not one; the draft is not bound to a file.");
    return {
        state: { payload, custom: fallback.custom, view, base },
        error: problems.length === 0 ? null : problems.join(" "),
    };
}
