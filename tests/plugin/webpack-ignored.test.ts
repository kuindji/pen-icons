// The webpack and Rspack watcher's `ignored`, with the build's own outputs added to whatever form the user gave.

import { describe, expect, test } from "bun:test";
import { withIgnored } from "../../src/plugin/webpack-like.js";

const own = { dirs: ["/app/dist"], files: ["/app/pen-icons.d.ts"], tmpIn: ["/app"] };

describe("withIgnored", () => {
    test("a RegExp (Next's default) becomes a function testing it and the build's outputs", () => {
        const ignored = withIgnored(/[\\/]node_modules[\\/]/, own);
        expect(typeof ignored).toBe("function");
        const test = ignored as (path: string) => boolean;
        expect(test("/app/node_modules/react/index.js")).toBe(true);
        expect(test("/app/dist/main.js")).toBe(true);
        expect(test("/app/pen-icons.d.ts")).toBe(true);
        expect(test("/app/.pen-icons-0a1b.tmp")).toBe(true);
        expect(test("/app/src/index.js")).toBe(false);
        // watchpack tests a RegExp on the path with forward slashes, Windows paths included
        expect(
            (withIgnored(/\/node_modules\//, own) as typeof test)("C:\\app\\node_modules\\a.js"),
        ).toBe(true);
    });

    test("a function keeps answering for its own paths", () => {
        const test = withIgnored((p: string) => p.endsWith(".log"), own) as (p: string) => boolean;
        expect(test("/app/build.log")).toBe(true);
        expect(test("/app/dist")).toBe(true);
        expect(test("/app/src/a.ts")).toBe(false);
    });

    test("strings and arrays stay an array of strings, the user's entries first", () => {
        expect(withIgnored("**/.git/**", own)).toEqual([
            "**/.git/**",
            "/app/dist",
            "/app/dist/**",
            "/app/pen-icons.d.ts",
            "/app/.pen-icons-*.tmp",
        ]);
        expect(withIgnored(undefined, own)).toEqual([
            "/app/dist",
            "/app/dist/**",
            "/app/pen-icons.d.ts",
            "/app/.pen-icons-*.tmp",
        ]);
    });
});
