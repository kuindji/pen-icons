import { describe, expect, test } from "bun:test";
import { nextScheme, readScheme, SCHEMES, schemeLabel } from "../../configurator/src/scheme.js";

describe("scheme", () => {
    test("the toggle cycles system, light, dark", () => {
        expect(SCHEMES).toEqual(["system", "light", "dark"]);
        expect(nextScheme("system")).toBe("light");
        expect(nextScheme("light")).toBe("dark");
        expect(nextScheme("dark")).toBe("system");
    });

    test("a stored value that is not a scheme reads as system", () => {
        expect(readScheme("dark")).toBe("dark");
        expect(readScheme(null)).toBe("system");
        expect(readScheme("purple")).toBe("system");
    });

    test("labels name the current scheme", () => {
        expect(schemeLabel("system")).toBe("Theme: system");
        expect(schemeLabel("dark")).toBe("Theme: dark");
    });
});
