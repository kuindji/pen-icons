// registerForBunTest under `bun test`, in a project of its own (the package linked from this repository's build).

import { afterAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { packedPackage } from "../packed.js";

const repo = resolve(import.meta.dir, "../..");
const temps: string[] = [];
afterAll(() => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

test("an svg-only project without React: the preload registers its svg icons", () => {
    packedPackage();
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "pen-icons-bun-test-")));
    temps.push(dir);
    mkdirSync(join(dir, "node_modules"));
    symlinkSync(join(repo, "node_modules/lucide-static"), join(dir, "node_modules/lucide-static"));
    symlinkSync(repo, join(dir, "node_modules/pen-icons"));
    const files: Record<string, string> = {
        "package.json": '{ "name": "app", "private": true, "type": "module" }\n',
        "pen-icons.config.json": JSON.stringify({ icons: { lucide: ["calendar"] } }),
        "bunfig.toml": '[test]\npreload = ["./preload.mjs"]\n',
        "preload.mjs":
            'import { registerForBunTest } from "pen-icons/bun";\nawait registerForBunTest({ config: new URL("./pen-icons.config.json", import.meta.url).pathname });\n',
        "svg.test.mjs":
            'import { expect, test } from "bun:test";\nimport svg from "pen-icons/svg/lucide/calendar";\ntest("svg", () => expect(svg).toStartWith("<svg"));\n',
    };
    for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
    const r = spawnSync("bun", ["test"], { cwd: dir, encoding: "utf8", timeout: 60_000 });
    expect({ status: r.status, output: r.status === 0 ? "" : r.stdout + r.stderr }).toEqual({
        status: 0,
        output: "",
    });
}, 120_000);
