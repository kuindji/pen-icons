import { describe, expect, test } from "bun:test";
import {
    moduleKey,
    type ParsedImport,
    parseSpecifier,
    SPECIFIER_PREFIXES,
    SpecifierError,
} from "../../src/plugin/specifier.js";

function specifierError(spec: string): SpecifierError {
    try {
        parseSpecifier(spec);
    } catch (e) {
        if (e instanceof SpecifierError) return e;
        throw e;
    }
    throw new Error(`expected ${spec} to be refused`);
}

describe("parseSpecifier", () => {
    test("both prefixes parse to the same import and key", () => {
        const cases: [string, ParsedImport][] = [
            [
                "react/lucide/calendar",
                { kind: "icon", target: "react", pack: "lucide", name: "calendar" },
            ],
            [
                "react-native/tabler-filled/heart",
                { kind: "icon", target: "react-native", pack: "tabler-filled", name: "heart" },
            ],
            ["react", { kind: "barrel", target: "react" }],
            ["react-native", { kind: "barrel", target: "react-native" }],
            [
                "svg/custom/logo",
                { kind: "svg", pack: "custom", name: "logo", url: false, size: undefined },
            ],
        ];
        expect(SPECIFIER_PREFIXES).toEqual(["pen-icons/", "~pen-icons/"]);
        for (const [rest, parsed] of cases) {
            const plain = parseSpecifier(`pen-icons/${rest}`);
            const tilde = parseSpecifier(`~pen-icons/${rest}`);
            expect(plain).toEqual(parsed);
            expect(tilde).toEqual(parsed);
            expect(moduleKey(plain!)).toBe(moduleKey(tilde!));
        }
    });

    test("keys are canonical", () => {
        const key = (s: string): string => moduleKey(parseSpecifier(s)!);
        expect(key("pen-icons/react/lucide/calendar")).toBe("react/lucide/calendar");
        expect(key("pen-icons/react")).toBe("react");
        expect(key("pen-icons/svg/lucide/calendar")).toBe("svg/lucide/calendar");
        expect(key("pen-icons/svg/lucide/calendar?raw")).toBe("svg/lucide/calendar");
        expect(key("pen-icons/svg/lucide/calendar?size=16")).toBe("svg/lucide/calendar?size=16");
        expect(key("pen-icons/svg/lucide/calendar?url")).toBe("svg/lucide/calendar?url");
        expect(key("pen-icons/svg/lucide/calendar?size=16&url")).toBe(
            "svg/lucide/calendar?size=16&url",
        );
        expect(key("~pen-icons/svg/lucide/calendar?url&size=16")).toBe(
            "svg/lucide/calendar?size=16&url",
        );
        expect(key("pen-icons/svg/lucide/calendar?raw&size=4096")).toBe(
            "svg/lucide/calendar?size=4096",
        );
        expect(parseSpecifier("pen-icons/svg/lucide/calendar?url&size=16")).toEqual({
            kind: "svg",
            pack: "lucide",
            name: "calendar",
            url: true,
            size: 16,
        });
    });

    test("everything else passes through", () => {
        for (const spec of [
            "pen-icons",
            "pen-icons/node",
            "pen-icons/vite",
            "pen-icons/webpack",
            "pen-icons/metro",
            "pen-icons/next",
            "pen-icons/package.json",
            "pen-icons/types/react",
            "pen-icons/tilde/svg",
            "lucide-react",
            "./pen-icons/react/x",
            "@scope/pen-icons/react/lucide/x",
            "pen-iconsx/react/lucide/x",
        ])
            expect(parseSpecifier(spec)).toBeUndefined();
    });

    test("hostile and malformed specifiers are errors naming the specifier", () => {
        for (const spec of [
            "pen-icons/react/lucide/../../x",
            "pen-icons/react/custom/..%2Fsecret",
            "pen-icons/react/LUCIDE/x",
            "pen-icons/react/lucide/",
            "pen-icons/react/lucide",
            "pen-icons/react//x",
            "pen-icons/react/",
            "pen-icons/svg",
            "~pen-icons/svg",
            "pen-icons/svg/lucide/x?url=1",
            "pen-icons/svg/lucide/x?size=0",
            "pen-icons/svg/lucide/x?size=4097",
            "pen-icons/svg/lucide/x?size=016",
            "pen-icons/svg/lucide/x?size=1.5",
            "pen-icons/svg/lucide/x?size=",
            "pen-icons/svg/lucide/x?size=16&size=24",
            "pen-icons/svg/lucide/x?url&url",
            "pen-icons/svg/lucide/x?url&raw",
            "pen-icons/svg/lucide/x?foo",
            "pen-icons/react/lucide/x?url",
            "pen-icons/svg/lucide/x?",
            "pen-icons/svg/lucide/x?url&&size=16",
            "pen-icons/svg/lucide/x?url&",
            "pen-icons/svg/lucide/x?url?raw",
            "~pen-icons/vue/lucide/x",
            "pen-icons/vue/lucide/x",
            "pen-icons/vue/heroicons/heart",
            "pen-icons/vue",
            "pen-icons/reactive",
            "~pen-icons/vue",
            "~pen-icons/",
            "pen-icons/",
            "pen-icons/react?url",
            "pen-icons/svg?raw",
            "pen-icons/react/feather/x",
            "pen-icons/react/lucide/x/y",
            "pen-icons/react/lucide/x.svg",
            "pen-icons/svg/lucide/%2e%2e",
        ]) {
            const e = specifierError(spec);
            expect(e.specifier).toBe(spec);
            expect(e.message.startsWith(`${spec}: `)).toBe(true);
            expect(e).toBeInstanceOf(Error);
        }
    });

    test("the diagnostics say what is allowed", () => {
        for (const spec of ["pen-icons/vue/lucide/x", "pen-icons/vue", "pen-icons/reactive"])
            expect(specifierError(spec).message).toContain("react, react-native, svg");
        expect(specifierError("pen-icons/react/LUCIDE/x").message).toContain("lucide");
        expect(specifierError("pen-icons/svg").message).toContain("no svg barrel");
        expect(specifierError("pen-icons/react/lucide/x?url").message).toContain("svg");
        expect(specifierError("pen-icons/svg/lucide/x?size=0").message).toContain("4096");
    });
});
