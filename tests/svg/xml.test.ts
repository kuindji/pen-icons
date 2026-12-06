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

describe("review regressions", () => {
    test("parser failures become malformed", () => {
        expect(codeOf(() => parseSvg(`<svg viewBox="0 0 24 24"/> <!--`))).toBe("malformed");
        expect(codeOf(() => parseSvg(`<svg>${"<g>".repeat(300)}${"</g>".repeat(300)}</svg>`))).toBe(
            "malformed",
        );
        expect(codeOf(() => parseSvg(`<svg><constructor/></svg>`))).toBe("malformed");
    });

    test("only the five predefined entities decode", () => {
        expect(codeOf(() => parseSvg(`<svg a="&constructor;"/>`))).toBe("malformed");
        expect(codeOf(() => parseSvg(`<svg a="&toString;"/>`))).toBe("malformed");
    });

    test("a raw < in an attribute and text outside the root are malformed", () => {
        expect(codeOf(() => parseSvg(`<svg a="<"/>`))).toBe("malformed");
        expect(codeOf(() => parseSvg(`<svg/> &amp;`))).toBe("malformed");
        expect(codeOf(() => parseSvg(`<svg/> x <!-- c -->`))).toBe("malformed");
        expect(parseSvg(`<svg/><!-- a --> <?pi x?>\n`).name).toBe("svg");
    });

    test("a DOCTYPE inside a comment is prose, and scanning it stays linear", () => {
        expect(parseSvg(`<!-- <!DOCTYPE svg [ just prose --><svg/>`).name).toBe("svg");
        const t = performance.now();
        parseSvg(`<!-- ${"<!DOCTYPE ".repeat(4000)}--><svg/>`);
        expect(performance.now() - t).toBeLessThan(200);
    });
});

test("structure outside the root (review round 2)", () => {
    expect(parseSvg(`<svg/><?pi unrelated <?inner more?>`).name).toBe("svg");
    expect(parseSvg(`<svg a="x>y"><g b='/>'/></svg><!-- c -->`).children.length).toBe(1);
    for (const t of [
        `<svg/>x>`,
        `<svg/><![CDATA[x]]>`,
        `<svg/><!DOCTYPE svg>`,
        `<svg><!DOCTYPE svg [<!ENTITY a "b">]></svg>`,
    ])
        expect(codeOf(() => parseSvg(t))).toBe("malformed");
});
