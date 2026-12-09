import { describe, expect, test } from "bun:test";
import { decodeFragment, encodeFragment } from "../../configurator/src/fragment.js";
import {
    defaultView,
    type PageState,
    stateFromInitial,
    withPayload,
} from "../../configurator/src/state.js";
import {
    encodeTuneUrl,
    PEN_DEFAULTS,
    resolveConfig,
    type TuneInitial,
    tunePayload,
} from "../../src/index.js";

const REVISION = "a".repeat(64);

function initial(over: Partial<TuneInitial> = {}): TuneInitial {
    return {
        payload: tunePayload(
            resolveConfig({
                style: "stamp",
                seed: "s1",
                sizes: [16, 24],
                icons: { lucide: ["bell", "calendar"], tabler: "*" },
            }),
        ),
        custom: [],
        customDir: null,
        overrides: {},
        idPrefix: "pi",
        targets: ["svg", "react"],
        file: { name: "pen-icons.config.ts", format: "ts", revision: REVISION },
        canSave: true,
        generator: "pen-icons@0.0.0",
        ...over,
    };
}

const fallback = (): PageState => stateFromInitial(initial());

/** Base64url of UTF-8 `text` (what the page writes into `c` and `p`). */
function b64url(text: string): string {
    const bytes = new TextEncoder().encode(text);
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function unb64url(s: string): string {
    const b = s.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b + "=".repeat((4 - (b.length % 4)) % 4));
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

const param = (fragment: string, key: string): string | null =>
    new URLSearchParams(fragment.startsWith("#") ? fragment.slice(1) : fragment).get(key);

/** `v=1&c=…` exactly as encodeTuneUrl writes it for `raw` (no validation: any JSON). */
const rawFragment = (raw: unknown): string => `v=1&c=${b64url(JSON.stringify(raw))}`;

describe("stateFromInitial", () => {
    test("the payload, custom names, a default view over the targets, the file's revision as base", () => {
        const s = fallback();
        expect(s.payload).toEqual(initial().payload);
        expect(s.base).toBe(REVISION);
        expect(s.view).toEqual(defaultView(["svg", "react"]));
        expect(s.view).toEqual({
            set: "selection",
            filter: "",
            page: 0,
            compare: { kind: "none" },
            focus: null,
            targets: ["svg", "react"],
            theme: "both",
        });
    });
    test('without a config file the base is ""', () => {
        expect(stateFromInitial(initial({ file: null })).base).toBe("");
    });
});

describe("withPayload", () => {
    test("another style resets the compare column; the same style keeps it", () => {
        const s = fallback();
        const pinned: PageState = {
            ...s,
            view: { ...s.view, compare: { kind: "pinned", settings: s.payload.settings } },
        };
        const same = withPayload(pinned, { ...s.payload, seed: "x" });
        expect(same.view.compare).toEqual(pinned.view.compare);
        expect(same.payload.seed).toBe("x");
        const other = withPayload(pinned, { ...s.payload, style: "pen", settings: PEN_DEFAULTS });
        expect(other.view.compare).toEqual({ kind: "none" });
        expect(other.payload.style).toBe("pen");
        expect(other.view.set).toBe(pinned.view.set);
    });
});

describe("encodeFragment / decodeFragment", () => {
    const tuned = (): PageState => {
        const s = fallback();
        return {
            ...s,
            payload: { ...s.payload, seed: "other" },
            view: {
                ...s.view,
                set: "pack:lucide",
                compare: { kind: "style", style: "pen" },
                focus: "lucide/bell",
                theme: "dark",
                targets: ["react-native"],
            },
        };
    };

    test("round trip equals the state, custom taken from the fallback", () => {
        const s = { ...tuned(), custom: ["ring"] };
        const back = decodeFragment(encodeFragment(s), { ...fallback(), custom: ["ring"] });
        expect(back.error).toBeNull();
        expect(back.state).toEqual(s);
    });

    test("every compare kind survives the round trip", () => {
        for (const compare of [
            { kind: "none" },
            { kind: "defaults" },
            { kind: "style", style: "wind" },
            { kind: "pinned", settings: fallback().payload.settings },
        ] as const) {
            const s = { ...tuned(), view: { ...tuned().view, compare } };
            const back = decodeFragment(encodeFragment(s), fallback());
            expect(back.error).toBeNull();
            expect(back.state.view.compare).toEqual(compare);
        }
    });

    test("a decoded r becomes the base; r= gives an empty base", () => {
        const s = tuned();
        const other = "b".repeat(64);
        expect(decodeFragment(encodeFragment({ ...s, base: other }), fallback()).state.base).toBe(
            other,
        );
        const empty = encodeFragment({ ...s, base: "" });
        expect(empty.endsWith("&r=")).toBe(true);
        const back = decodeFragment(empty, fallback());
        expect(back.error).toBeNull();
        expect(back.state.base).toBe("");
    });

    test("a fragment without r is unbound (base null), even when the fallback has a base", () => {
        const f = encodeFragment({ ...tuned(), base: null });
        expect(param(f, "r")).toBeNull();
        const back = decodeFragment(f, fallback());
        expect(fallback().base).toBe(REVISION);
        expect(back.error).toBeNull();
        expect(back.state.base).toBeNull();
    });

    test("c is exactly the substring encodeTuneUrl writes for the same payload", () => {
        const s = tuned();
        const url = encodeTuneUrl(s.payload, "http://127.0.0.1:1/");
        const tune = url.slice(url.indexOf("#") + 1);
        expect(encodeFragment(s).startsWith(`${tune}&p=`)).toBe(true);
    });

    test("a fragment written by today's encodeTuneUrl (no p, no r) decodes", () => {
        const s = tuned();
        const url = encodeTuneUrl(s.payload, "http://127.0.0.1:1/");
        const back = decodeFragment(url.slice(url.indexOf("#")), fallback());
        expect(back.error).toBeNull();
        expect(back.state.payload).toEqual(s.payload);
        expect(back.state.view).toEqual(fallback().view);
        expect(back.state.base).toBeNull();
    });

    test("custom icon names never enter the fragment: not the focus, not the filter", () => {
        for (const set of ["selection", "pack:custom"]) {
            const s: PageState = {
                ...fallback(),
                custom: ["secret-logo"],
                view: {
                    ...fallback().view,
                    set,
                    focus: "custom/secret-logo",
                    filter: "secret",
                    page: 2,
                },
            };
            const f = encodeFragment(s);
            const c = param(f, "c");
            const p = param(f, "p");
            expect(c).not.toBeNull();
            expect(p).not.toBeNull();
            expect(unb64url(c ?? "")).not.toContain("secret");
            const view = unb64url(p ?? "");
            expect(view).not.toContain("secret");
            const back = decodeFragment(f, { ...fallback(), custom: ["secret-logo"] });
            expect(back.error).toBeNull();
            expect(back.state.view).toEqual({ ...s.view, focus: null, filter: "", page: 0 });
        }
    });

    test("filter and page stay in memory: a decoded view starts at page 0 with no filter", () => {
        const s = { ...tuned(), view: { ...tuned().view, filter: "zoom", page: 3 } };
        const f = encodeFragment(s);
        expect(unb64url(param(f, "p") ?? "")).not.toContain("zoom");
        const back = decodeFragment(f, fallback());
        expect(back.state.view.filter).toBe("");
        expect(back.state.view.page).toBe(0);
    });

    test("an empty fragment gives the fallback without error", () => {
        for (const f of ["", "#"]) {
            const back = decodeFragment(f, fallback());
            expect(back.error).toBeNull();
            expect(back.state).toEqual(fallback());
        }
    });

    test("a truncated c, an unknown style and a setting out of range give the fallback and an error", () => {
        const good = encodeFragment(tuned());
        const c = param(good, "c") ?? "";
        const truncated = `v=1&c=${c.slice(0, Math.floor(c.length / 2) + 1)}`;
        const unknownStyle = rawFragment({ style: "nope", settings: {}, seed: "x", icons: {} });
        const outOfRange = rawFragment({
            style: "pen",
            settings: { ...PEN_DEFAULTS, wobble: 7 },
            seed: "x",
            icons: {},
        });
        for (const f of [truncated, unknownStyle, outOfRange, "v=2&c=e30", "p=e30"]) {
            const back = decodeFragment(f, fallback());
            expect(back.state).toEqual(fallback());
            expect(back.error).toBeString();
            expect(back.error ?? "").not.toBe("");
        }
    });

    test("a bad p keeps the payload, takes the fallback's view and reports the problem", () => {
        const s = tuned();
        const tune = encodeFragment(s).split("&p=")[0] ?? "";
        for (const p of [
            "%%%",
            b64url("not json"),
            b64url("[]"),
            b64url(JSON.stringify({ set: 3 })),
            b64url(JSON.stringify({ ...s.view, theme: "sepia" })),
            b64url(JSON.stringify({ ...s.view, targets: ["svg", "vue"] })),
        ]) {
            const back = decodeFragment(`${tune}&p=${p}`, fallback());
            expect(back.state.payload).toEqual(s.payload);
            expect(back.state.view).toEqual(fallback().view);
            expect(back.error ?? "").not.toBe("");
        }
    });

    test("a good c without p keeps the payload with no error", () => {
        const s = tuned();
        const tune = encodeFragment(s).split("&p=")[0] ?? "";
        const back = decodeFragment(tune, fallback());
        expect(back.error).toBeNull();
        expect(back.state.payload).toEqual(s.payload);
        expect(back.state.view).toEqual(fallback().view);
    });

    test("an invalid pin falls back to no compare, with a message; the rest of the view stays", () => {
        const s = tuned();
        const tune = encodeFragment(s).split("&p=")[0] ?? "";
        // Stamp's payload: Pen's settings are not Stamp's
        for (const compare of [
            { kind: "pinned", settings: PEN_DEFAULTS },
            { kind: "pinned", settings: { width: 99 } },
            { kind: "style", style: "nope" },
            { kind: "sideways" },
        ]) {
            const view = { ...s.view, compare };
            const back = decodeFragment(`${tune}&p=${b64url(JSON.stringify(view))}&r=`, fallback());
            expect(back.state.view).toEqual({ ...s.view, compare: { kind: "none" } });
            expect(back.state.base).toBe("");
            expect(back.error ?? "").not.toBe("");
        }
    });

    test("a pinned compare decodes to the style's complete settings", () => {
        const s = tuned();
        const tune = encodeFragment(s).split("&p=")[0] ?? "";
        const view = { ...s.view, compare: { kind: "pinned", settings: { width: 3 } } };
        const back = decodeFragment(`${tune}&p=${b64url(JSON.stringify(view))}`, fallback());
        expect(back.error).toBeNull();
        const c = back.state.view.compare;
        expect(c.kind).toBe("pinned");
        if (c.kind === "pinned")
            expect(c.settings).toEqual({ ...(fallback().payload.settings as object), width: 3 });
    });

    test("a bad r is reported and leaves the draft unbound", () => {
        const tune = encodeFragment({ ...tuned(), base: null });
        for (const r of ["xyz", "A".repeat(64)]) {
            const back = decodeFragment(`${tune}&r=${r}`, fallback());
            expect(back.state.payload).toEqual(tuned().payload);
            expect(back.state.base).toBeNull();
            expect(back.error ?? "").not.toBe("");
        }
    });

    test("values that cannot be turned into text are reported, never thrown", () => {
        const s = tuned();
        const tune = encodeFragment(s).split("&p=")[0] ?? "";
        const evil = { toString: null };
        const p = (v: unknown): string => `${tune}&p=${b64url(JSON.stringify(v))}`;
        for (const view of [
            { ...s.view, theme: evil },
            { ...s.view, targets: [evil] },
            { ...s.view, set: evil },
        ]) {
            const back = decodeFragment(p(view), fallback());
            expect(back.state.payload).toEqual(s.payload);
            expect(back.state.view).toEqual(fallback().view);
            expect(back.error ?? "").not.toBe("");
        }
        for (const compare of [{ kind: evil }, { kind: "style", style: evil }]) {
            const back = decodeFragment(p({ ...s.view, compare }), fallback());
            expect(back.state.view).toEqual({ ...s.view, compare: { kind: "none" } });
            expect(back.error ?? "").not.toBe("");
        }
    });
});
