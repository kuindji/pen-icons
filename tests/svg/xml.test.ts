import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { SvgError, type SvgErrorCode } from "../../src/svg/errors.js";
import { parseSvg } from "../../src/svg/xml.js";

const LUCIDE = new URL("../../node_modules/lucide-static/icons/", import.meta.url);

function codeOf(f: () => unknown): SvgErrorCode | undefined {
    try {
        f();
    } catch (e) {
        if (e instanceof SvgError) return e.code;
        throw e;
    }
    return undefined;
}

describe("parseSvg", () => {
    test("Lucide's calendar parses in document order, its licence comment dropped", () => {
        const text = readFileSync(new URL("calendar.svg", LUCIDE), "utf8");
        expect(text.startsWith("<!--")).toBe(true);
        const root = parseSvg(text);
        expect(root.name).toBe("svg");
        expect(root.children.map((c) => c.name)).toEqual(["path", "path", "rect", "path"]);
        expect(root.children[2]?.attrs.rx).toBe("2");
        expect(root.attrs["stroke-width"]).toBe("2");
    });

    test("text nodes, comments and processing instructions are dropped", () => {
        const root = parseSvg(
            `<svg><?pi x?><g>text<!-- c --><path d="M0 0"/></g><title>t</title></svg>`,
        );
        expect(root.children.map((c) => c.name)).toEqual(["g", "title"]);
        expect(root.children[0]?.children.map((c) => c.name)).toEqual(["path"]);
        expect(root.children[1]?.children).toEqual([]);
    });

    test("malformed documents", () => {
        expect(codeOf(() => parseSvg("<svg"))).toBe("malformed");
        expect(codeOf(() => parseSvg("<svg/><svg/>"))).toBe("malformed");
        expect(codeOf(() => parseSvg(""))).toBe("malformed");
        expect(codeOf(() => parseSvg(`<!DOCTYPE svg [<!ENTITY a "b">]><svg/>`))).toBe("malformed");
    });

    test("a root other than svg", () => {
        expect(codeOf(() => parseSvg("<html/>"))).toBe("not-svg");
    });

    test("an XML declaration and a plain DOCTYPE are accepted", () => {
        const root = parseSvg(
            `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<svg viewBox="0 0 24 24"><path d="M0 0"/></svg>`,
        );
        expect(root.name).toBe("svg");
        expect(root.attrs.viewBox).toBe("0 0 24 24");
        expect(root.children.length).toBe(1);
    });

    test("attribute values are decoded once", () => {
        const root = parseSvg(
            `<svg><path d="M0&#32;0L12&#x20;0"/><g a="&amp;lt;&lt;&gt;&quot;&apos;"/></svg>`,
        );
        expect(root.children[0]?.attrs.d).toBe("M0 0L12 0");
        expect(root.children[1]?.attrs.a).toBe(`&lt;<>"'`);
    });

    test("an unknown entity is malformed", () => {
        expect(codeOf(() => parseSvg(`<svg><path d="M0 0&foo;"/></svg>`))).toBe("malformed");
        expect(codeOf(() => parseSvg(`<svg><path d="M0 0 & 1"/></svg>`))).toBe("malformed");
        expect(codeOf(() => parseSvg(`<svg><path d="&#0;"/></svg>`))).toBe("malformed");
    });
});
