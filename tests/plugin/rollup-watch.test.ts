import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import type { PluginConfig } from "../../src/config/load.js";
import { uncoveredOutputs } from "../../src/plugin/rollup-watch.js";

const root = "/work/app";
/** A config whose custom directory is the root (so it holds dist/ and the declaration). */
const config = (custom: "*" | string[], types: string | null = "pen-icons.d.ts"): PluginConfig =>
    ({
        config: { customDir: ".", icons: { custom }, types },
        baseDir: root,
        path: join(root, "pen-icons.config.ts"),
    }) as unknown as PluginConfig;
const output = { dir: join(root, "dist") };

/** The `ignored` the message's line gives. */
function suggested(message: string): unknown {
    const line = /watch: \{ chokidar: \{ ignored: (.*) \} \}/.exec(message)?.[1];
    if (line === undefined) throw new Error(`no line in: ${message}`);
    return JSON.parse(line);
}

describe("Rollup watch: a custom directory holding the build's outputs", () => {
    test("names dist/, the declaration and its temporary files, and the line that covers them", () => {
        const message = uncoveredOutputs(config("*"), false, { output, watch: {} });
        expect(message).toContain(`${join(root, "dist")}/`);
        expect(message).toContain(join(root, "pen-icons.d.ts"));
        expect(message).toContain(join(root, ".pen-icons-*.tmp"));
        const ignored = suggested(message ?? "");
        expect(
            uncoveredOutputs(config("*"), false, { output, watch: { chokidar: { ignored } } }),
        ).toBeUndefined();
    });

    test("an ignore covering only some of dist/'s files is not enough", () => {
        const watch = { chokidar: { ignored: /\/dist\/.*\.js$/ } };
        const message = uncoveredOutputs(config("*", null), false, { output, watch });
        expect(message).toContain(`${join(root, "dist")}/`);
    });

    test("a function or a plain path covering everything passes; the user's strings stay in the line", () => {
        const all = (p: string) =>
            p.startsWith(`${join(root, "dist")}/`) || p.includes("pen-icons");
        expect(
            uncoveredOutputs(config("*"), false, { output, watch: { chokidar: { ignored: all } } }),
        ).toBeUndefined();
        const message = uncoveredOutputs(config("*", null), false, {
            output,
            watch: { chokidar: { ignored: ["**/.git/**"] } },
        });
        expect(suggested(message ?? "")).toEqual(["**/.git/**", `${join(root, "dist")}/**`]);
        expect(
            uncoveredOutputs(config("*", null), false, {
                output,
                watch: { chokidar: { ignored: join(root, "dist") } },
            }),
        ).toBeUndefined();
    });

    test('nothing to check when the directory is not watched as a listing (no custom: "*", no mode B)', () => {
        expect(uncoveredOutputs(config(["ring"]), false, { output, watch: {} })).toBeUndefined();
        expect(uncoveredOutputs(config(["ring"]), true, { output, watch: {} })).toBeDefined();
    });
});
