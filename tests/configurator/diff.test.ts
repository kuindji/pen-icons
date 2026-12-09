import { describe, expect, test } from "bun:test";
import { lineDiff } from "../../configurator/src/diff.js";

describe("lineDiff", () => {
    test("identical texts are all same", () => {
        expect(lineDiff("a\nb\nc\n", "a\nb\nc\n")).toEqual([
            { kind: "same", text: "a" },
            { kind: "same", text: "b" },
            { kind: "same", text: "c" },
        ]);
    });

    test("one line inserted", () => {
        expect(lineDiff("a\nc\n", "a\nb\nc\n")).toEqual([
            { kind: "same", text: "a" },
            { kind: "add", text: "b" },
            { kind: "same", text: "c" },
        ]);
    });

    test("one line deleted", () => {
        expect(lineDiff("a\nb\nc\n", "a\nc\n")).toEqual([
            { kind: "same", text: "a" },
            { kind: "del", text: "b" },
            { kind: "same", text: "c" },
        ]);
    });

    test("one line changed: a del, then an add", () => {
        expect(lineDiff("a\nb\nc\n", "a\nB\nc\n")).toEqual([
            { kind: "same", text: "a" },
            { kind: "del", text: "b" },
            { kind: "add", text: "B" },
            { kind: "same", text: "c" },
        ]);
    });

    test("empty to text is all add; text to empty all del", () => {
        expect(lineDiff("", "a\nb\n")).toEqual([
            { kind: "add", text: "a" },
            { kind: "add", text: "b" },
        ]);
        expect(lineDiff("a\n", "")).toEqual([{ kind: "del", text: "a" }]);
        expect(lineDiff("", "")).toEqual([]);
    });

    test("a missing final newline is not a change of the last line", () => {
        expect(lineDiff("a\nb", "a\nb\n")).toEqual([
            { kind: "same", text: "a" },
            { kind: "same", text: "b" },
        ]);
    });

    /** The two texts' lines back from a diff. */
    const sides = (d: { kind: string; text: string }[]) => ({
        a: d.filter((l) => l.kind !== "add").map((l) => l.text),
        b: d.filter((l) => l.kind !== "del").map((l) => l.text),
    });

    test("thousands of lines with one change: the change alone, quickly", () => {
        const lines = Array.from({ length: 6000 }, (_, i) => `"icon-${i}",`);
        const a = `${lines.join("\n")}\n`;
        const b = a.replace('"icon-3000",', '"icon-3000-x",');
        const started = performance.now();
        const d = lineDiff(a, b);
        expect(performance.now() - started).toBeLessThan(500);
        expect(d.filter((l) => l.kind !== "same")).toEqual([
            { kind: "del", text: '"icon-3000",' },
            { kind: "add", text: '"icon-3000-x",' },
        ]);
        expect(sides(d)).toEqual({ a: lines, b: b.replace(/\n$/, "").split("\n") });
    });

    test("a huge middle that differs throughout stays correct without a quadratic table", () => {
        const a = Array.from({ length: 5000 }, (_, i) => `a${i}`).join("\n");
        const b = Array.from({ length: 5000 }, (_, i) => `b${i}`).join("\n");
        const started = performance.now();
        const d = lineDiff(`head\n${a}\ntail\n`, `head\n${b}\ntail\n`);
        expect(performance.now() - started).toBeLessThan(500);
        expect(d[0]).toEqual({ kind: "same", text: "head" });
        expect(d.at(-1)).toEqual({ kind: "same", text: "tail" });
        expect(sides(d)).toEqual({
            a: ["head", ...a.split("\n"), "tail"],
            b: ["head", ...b.split("\n"), "tail"],
        });
    });
});
