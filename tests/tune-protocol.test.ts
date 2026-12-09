import { describe, expect, test } from "bun:test";
import {
    ConfigError,
    STAMP_DEFAULTS,
    validateConfigTextRequest,
    validateSaveRequest,
} from "../src/index.js";

const REVISION = "a".repeat(64);
const request = {
    payload: {
        style: "stamp",
        settings: { wear: 0.5 },
        seed: "app",
        sizes: [24, 16],
        icons: { lucide: ["calendar", "bell"], tabler: "*" },
    },
    custom: ["logo", "brand"],
    revision: REVISION,
    text: "export default {};\n",
};

function configError(f: () => unknown): ConfigError {
    try {
        f();
    } catch (e) {
        if (e instanceof ConfigError) return e;
        throw e;
    }
    throw new Error("expected a ConfigError");
}

describe("validateSaveRequest", () => {
    test("a valid request, in canonical shape", () => {
        const r = validateSaveRequest(request);
        expect(r.payload).toEqual({
            style: "stamp",
            settings: { ...STAMP_DEFAULTS, wear: 0.5 },
            seed: "app",
            sizes: [16, 24],
            icons: { lucide: ["bell", "calendar"], tabler: "*" },
        });
        expect(r.custom).toEqual(["brand", "logo"]);
        expect(r.revision).toBe(REVISION);
        expect(r.text).toBe(request.text);
        expect(validateSaveRequest({ ...request, custom: "*", revision: "" }).custom).toBe("*");
    });

    test("refuses a path as a custom name, a short revision, a missing text, an unknown style", () => {
        expect(configError(() => validateSaveRequest({ ...request, custom: ["../x"] })).path).toBe(
            "custom.0",
        );
        expect(configError(() => validateSaveRequest({ ...request, revision: "abc" })).path).toBe(
            "revision",
        );
        expect(
            configError(() => validateSaveRequest({ ...request, revision: "A".repeat(64) })).path,
        ).toBe("revision");
        const { text: _, ...noText } = request;
        expect(configError(() => validateSaveRequest(noText)).path).toBe("text");
        expect(
            configError(() =>
                validateSaveRequest({ ...request, payload: { ...request.payload, style: "x" } }),
            ).path,
        ).toBe("payload.style");
        expect(configError(() => validateSaveRequest({ ...request, extra: 1 })).path).toBe("extra");
        expect(configError(() => validateSaveRequest(null)).path).toBe("");
    });
});

describe("validateConfigTextRequest", () => {
    test("the same request without text", () => {
        const { text: _, ...noText } = request;
        const r = validateConfigTextRequest(noText);
        expect(r.custom).toEqual(["brand", "logo"]);
        expect("text" in r).toBe(false);
        expect(configError(() => validateConfigTextRequest(request)).path).toBe("text");
        expect(
            configError(() => validateConfigTextRequest({ ...noText, custom: "all" })).path,
        ).toBe("custom");
    });
});
