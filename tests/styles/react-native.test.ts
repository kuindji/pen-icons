// Every style's React Native components type-check against react-native-svg: every fixture icon, laid out as
// `generate` writes it, under `<style>/`, in one project and one `tsc` run. A style is covered by registering it.

import { afterAll, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { type DrawnIcon, drawIcon } from "../../src/draw.js";
import { type OutputFile, reactNativeFile, supportFiles } from "../../src/generate/targets.js";
import { bindStyle, STYLE_NAMES } from "../../src/styles/index.js";
import { FIXTURE_ICONS, FIXTURE_SEED, FIXTURE_SIZES, fixtureSvg } from "../../scripts/fixture.js";

const repo = resolve(import.meta.dir, "../..");
const tmp = mkdtempSync(join(tmpdir(), "pen-icons-rn-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/** A probe: an ellipse, rotated, as a style may emit it. */
const ELLIPSE =
    '<ellipse cx="1" cy="2" rx="3" ry="1" transform="rotate(30 1 2)" fill="currentColor"/>';
const PROBE: DrawnIcon = {
    pack: "custom",
    name: "ellipse-probe",
    drawings: [{ size: undefined, idPrefix: "pi-custom-ellipse-probe", body: ELLIPSE }],
};

test("every style's React Native components type-check (react-native-svg types)", () => {
    const files: OutputFile[] = [];
    for (const style of STYLE_NAMES) {
        const bound = bindStyle(style, {});
        const icons = FIXTURE_ICONS.map(({ pack, name }) =>
            drawIcon({
                svg: fixtureSvg(pack, name),
                pack,
                name,
                style: bound,
                seed: FIXTURE_SEED,
                sizes: FIXTURE_SIZES,
                idPrefix: `pi-${pack}-${name}`,
            }),
        );
        for (const f of [...icons.map(reactNativeFile), ...supportFiles("react-native", icons)])
            files.push({ path: `${style}/${f.path}`, content: f.content });
    }
    for (const f of [reactNativeFile(PROBE), ...supportFiles("react-native", [PROBE])])
        files.push({ path: `probe/${f.path}`, content: f.content });
    for (const f of files) {
        const path = join(tmp, f.path);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, f.content);
    }
    symlinkSync(join(repo, "node_modules"), join(tmp, "node_modules"));
    writeFileSync(
        join(tmp, "tsconfig.json"),
        JSON.stringify({
            compilerOptions: {
                noEmit: true,
                target: "ES2023",
                lib: ["ES2023"],
                module: "ESNext",
                moduleResolution: "bundler",
                jsx: "react-jsx",
                strict: true,
                skipLibCheck: true,
                types: [],
            },
            include: ["**/*.tsx", "**/*.ts"],
            exclude: ["node_modules"],
        }),
    );
    const tsc = (args: string[]) =>
        spawnSync(join(repo, "node_modules/.bin/tsc"), ["-p", tmp, ...args], { encoding: "utf8" });
    // a glob that missed files would pass vacuously
    const listed = new Set(
        tsc(["--listFilesOnly"])
            .stdout.split("\n")
            .map((l) => l.trim())
            .filter((l) => l !== ""),
    );
    const realTmp = spawnSync("realpath", [tmp], { encoding: "utf8" }).stdout.trim();
    for (const f of files)
        expect(
            [...listed].some((l) => l === join(tmp, f.path) || l === join(realTmp, f.path)),
        ).toBe(true);
    const r = tsc([]);
    expect({ status: r.status, output: r.stdout + r.stderr }).toEqual({ status: 0, output: "" });
}, 120_000);
