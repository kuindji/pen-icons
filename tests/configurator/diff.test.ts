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
});
