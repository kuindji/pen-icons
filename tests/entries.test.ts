// The packed package's import paths without a plugin: the stubs under Node, and the types TypeScript gives each
// import form (plan Review Focus 3).

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { installPacked, packedPackage } from "./packed.js";

const repo = resolve(import.meta.dir, "..");
const tmp = mkdtempSync(join(tmpdir(), "pen-icons-entries-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

beforeAll(() => {
    packedPackage();
}, 180_000);

const stubMessage = (target: string): string =>
    `pen-icons: "pen-icons/${target}/…" imports are drawn at build time by the Pen Icons bundler plugin, which is not set up in this build. Add it to your bundler config (or, with Next on Turbopack or under bun test, list the icon in the config's icons): https://github.com/kuindji/pen-icons#bundler-plugins`;

/** The package's own dependencies. */
const RUNTIME = ["clipper-lib", "fast-xml-parser", "jiti", "unplugin"];

let projects = 0;
/**
 * A project with the packed package installed, `links` from this repo's node_modules, `files` written (objects as
 * JSON) and, unless `type` is "commonjs", `"type": "module"`.
 */
function project(
    links: string[],
    files: Record<string, string | object>,
    type: "module" | "commonjs" = "module",
): string {
    const dir = join(tmp, `p${++projects}`);
    mkdirSync(join(dir, "node_modules/@types"), { recursive: true });
    installPacked(dir);
    for (const pkg of [...RUNTIME, ...links])
        symlinkSync(join(repo, "node_modules", pkg), join(dir, "node_modules", pkg));
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "app", private: true, type }));
    write(dir, files);
    return dir;
}

function write(dir: string, files: Record<string, string | object>): void {
    for (const [name, content] of Object.entries(files)) {
        mkdirSync(join(dir, name, ".."), { recursive: true });
        writeFileSync(
            join(dir, name),
            typeof content === "string" ? content : JSON.stringify(content),
        );
    }
}

const node = (dir: string, args: string[]) =>
    spawnSync("node", args, { cwd: dir, encoding: "utf8", timeout: 120_000 });

/** `tsc -p .` in `dir` (TypeScript linked into its node_modules). */
function tsc(dir: string): { status: number | null; output: string } {
    const r = node(dir, ["node_modules/typescript/bin/tsc", "-p", "."]);
    return { status: r.status, output: r.stdout + r.stderr };
}

const passes = (dir: string): void => expect(tsc(dir)).toEqual({ status: 0, output: "" });

/** `pen-icons types` with the packed CLI. */
function penIconsTypes(dir: string): void {
    const r = node(dir, ["node_modules/pen-icons/dist/cli/bin.js", "types"]);
    expect({ status: r.status, stderr: r.stderr }).toEqual({ status: 0, stderr: "" });
}

const REACT = ["typescript", "@types/react", "csstype", "lucide-static"];

const bundlerReact = {
    compilerOptions: {
        noEmit: true,
        module: "esnext",
        moduleResolution: "bundler",
        jsx: "react-jsx",
        strict: true,
        skipLibCheck: false,
        types: [],
    },
    include: ["*.ts", "*.tsx"],
};

describe("without a plugin, under Node", () => {
    let dir: string;
    beforeAll(() => {
        dir = project([], {
            "static-icon.mjs":
                'import Cal from "pen-icons/react/lucide/calendar";\nconsole.log(Cal);\n',
            "static-svg.mjs": 'import s from "pen-icons/svg/lucide/calendar";\nconsole.log(s);\n',
            "dynamic-barrel.mjs": 'await import("pen-icons/react");\n',
            "named-barrel.mjs":
                'import { LucideCalendar } from "pen-icons/react";\nconsole.log(LucideCalendar);\n',
            // no try/catch: Node 22.12 reports an error thrown while require() evaluates an ES module as uncaught
            "require-icon.cjs":
                'console.log(process.version);\nrequire("pen-icons/react-native/lucide/calendar");\n',
            "core.mjs":
                'const main = await import("pen-icons");\nconst node = await import("pen-icons/node");\nconsole.log(typeof main.drawIcon, typeof node.generate);\n',
        });
    });

    test("a static default import of an icon throws the stub's message naming its family", () => {
        const icon = node(dir, ["static-icon.mjs"]);
        expect(icon.status).not.toBe(0);
        expect(icon.stderr).toContain(stubMessage("react"));
        const svg = node(dir, ["static-svg.mjs"]);
        expect(svg.status).not.toBe(0);
        expect(svg.stderr).toContain(stubMessage("svg"));
    });

    test("import() of the barrel throws the stub's message", () => {
        const r = node(dir, ["dynamic-barrel.mjs"]);
        expect(r.status).not.toBe(0);
        expect(r.stderr).toContain(stubMessage("react"));
    });

    test("a static named import from the barrel fails with Node's missing-export error", () => {
        const r = node(dir, ["named-barrel.mjs"]);
        expect(r.status).not.toBe(0);
        expect(r.stderr).toContain("LucideCalendar");
        expect(r.stderr).toContain("pen-icons/react");
        expect(r.stderr).toContain("SyntaxError");
    });

    test("require() of an icon throws the stub's message, on Node 20.19.0, 22.12.0 and this Node", () => {
        const runs = [
            node(dir, ["require-icon.cjs"]),
            ...["20.19.0", "22.12.0"].map((v) =>
                spawnSync("npx", ["-y", `node@${v}`, "require-icon.cjs"], {
                    cwd: dir,
                    encoding: "utf8",
                    timeout: 120_000,
                }),
            ),
        ];
        const versions = runs.map((r) => {
            expect(r.status).not.toBe(0);
            expect(r.stderr).toContain(stubMessage("react-native"));
            return r.stdout.trim();
        });
        expect(versions.slice(1)).toEqual(["v20.19.0", "v22.12.0"]);
    }, 240_000);

    test("pen-icons and pen-icons/node still load", () => {
        const r = node(dir, ["core.mjs"]);
        expect(r.stderr).toBe("");
        expect(r.stdout.trim()).toBe("function function");
    });

    test("the stub's source starts with a comment carrying its message (Vite's ?raw shows it)", async () => {
        const source = await Bun.file(
            join(packedPackage(), "dist/virtual/pen-icons-plugin-missing.svg.js"),
        ).text();
        expect(source).toStartWith(`/* ${stubMessage("svg")} */\n`);
    });
});

/** The bundler entries with a plugin function as their default export and their `require()` value. */
const BUNDLER_ENTRIES = [
    "vite",
    "webpack",
    "rspack",
    "rollup",
    "esbuild",
    "bun",
    "metro",
    "next",
    "jest",
];
/** The entry's named export of the same function. */
const namedExport = (entry: string): string =>
    entry === "metro" || entry === "next" ? "withPenIcons" : "penIcons";
/**
 * What a script prints about an entry's plugin: its name, except for Bun's, which cannot be created under Node (it
 * loads, and so does `registerForBunTest`), Metro's wrapper (the config it returns turns virtual modules on), Next's
 * wrapper (it returns Next's function-form config) and Jest's resolver (it has `createResolver`).
 */
const pluginFacts = (entry: string, plugin: string, mod: string): string =>
    entry === "bun"
        ? `typeof ${mod}.registerForBunTest`
        : entry === "metro"
          ? `${plugin}({ projectRoot: process.cwd() }).resolver.unstable_allowVirtualModules`
          : entry === "jest"
            ? `typeof ${plugin}.createResolver`
            : entry === "next"
              ? `typeof ${plugin}({})`
              : `${plugin}().name`;
const pluginFact = (entry: string): string =>
    entry === "bun" || entry === "jest" || entry === "next"
        ? "function"
        : entry === "metro"
          ? "true"
          : "pen-icons";

/** `script` with Node 20.19.0, 22.12.0 (through npx) and this Node, in that order. */
function onEachNode(dir: string, script: string): ReturnType<typeof node>[] {
    return [
        ...["20.19.0", "22.12.0"].map((v) =>
            spawnSync("npx", ["-y", `node@${v}`, script], {
                cwd: dir,
                encoding: "utf8",
                timeout: 120_000,
            }),
        ),
        node(dir, [script]),
    ];
}

describe("bundler entries load by import and by require()", () => {
    let dir: string;
    beforeAll(() => {
        const files: Record<string, string> = {};
        for (const entry of BUNDLER_ENTRIES) {
            files[`import-${entry}.mjs`] =
                entry === "jest"
                    ? // a CommonJS module: its default import is the resolver, `sync` the same function
                      'import penIcons from "pen-icons/jest";\n' +
                      "console.log(process.version, typeof penIcons, penIcons === penIcons.sync, typeof penIcons.createResolver);\n"
                    : `import * as mod from "pen-icons/${entry}";\nimport penIcons, { ${namedExport(entry)} as named } from "pen-icons/${entry}";\n` +
                      `console.log(process.version, typeof penIcons, penIcons === named, ${pluginFacts(entry, "penIcons", "mod")});\n`;
            // no try/catch: Node 22.12 reports an error thrown while require() evaluates an ES module as uncaught
            files[`require-${entry}.cjs`] =
                `const penIcons = require("pen-icons/${entry}");\n` +
                `console.log(process.version, typeof penIcons, ${pluginFacts(entry, "penIcons", "penIcons")});\n`;
        }
        dir = project([], files);
    });

    for (const entry of BUNDLER_ENTRIES)
        test(`pen-icons/${entry} on Node 20.19.0, 22.12.0 and this Node`, () => {
            const versions = ["v20.19.0", "v22.12.0"];
            const imported = onEachNode(dir, `import-${entry}.mjs`);
            const required = onEachNode(dir, `require-${entry}.cjs`);
            for (const [i, r] of imported.entries()) {
                expect({ status: r.status, stderr: r.stderr }).toEqual({ status: 0, stderr: "" });
                const [version, ...rest] = r.stdout.trim().split(" ");
                if (i < 2) expect(version).toBe(versions[i]);
                expect(rest).toEqual(["function", "true", pluginFact(entry)]);
            }
            for (const [i, r] of required.entries()) {
                expect({ status: r.status, stderr: r.stderr }).toEqual({ status: 0, stderr: "" });
                const [version, ...rest] = r.stdout.trim().split(" ");
                if (i < 2) expect(version).toBe(versions[i]);
                expect(rest).toEqual(["function", pluginFact(entry)]);
            }
        }, 240_000);
});

describe("types of each import form", () => {
    test("a React icon: its props are PenIconProps (bundler resolution, skipLibCheck false)", () => {
        const dir = project(REACT, {
            "tsconfig.json": bundlerReact,
            "app.tsx":
                'import Cal from "pen-icons/react/lucide/calendar";\nexport const App = () => <Cal size={16} title="x" />;\n',
        });
        passes(dir);
        write(dir, {
            "wrong.tsx":
                'import Cal from "pen-icons/react/lucide/calendar";\nexport const Wrong = () => <Cal size="16" />;\n',
        });
        const r = tsc(dir);
        expect(r.status).not.toBe(0);
        expect(r.output).toContain("wrong.tsx");
        expect(r.output).toContain("TS2322");
    }, 60_000);

    test("the same import under moduleResolution node (through typesVersions)", () => {
        const dir = project(REACT, {
            "tsconfig.json": {
                compilerOptions: {
                    noEmit: true,
                    module: "commonjs",
                    moduleResolution: "node",
                    ignoreDeprecations: "6.0",
                    jsx: "react-jsx",
                    strict: true,
                    skipLibCheck: false,
                    types: [],
                },
                include: ["*.tsx"],
            },
            "app.tsx":
                'import Cal from "pen-icons/react/lucide/calendar";\nimport s from "pen-icons/svg/lucide/calendar?url";\nexport const App = () => <Cal size={16} title={s} />;\n',
        });
        passes(dir);
    }, 60_000);

    test("an svg-only project without React types: queries, its declaration file and the tilde types", () => {
        const dir = project(["typescript", "lucide-static"], {
            "tsconfig.json": {
                compilerOptions: {
                    noEmit: true,
                    module: "esnext",
                    moduleResolution: "bundler",
                    strict: true,
                    skipLibCheck: false,
                    types: [],
                },
                include: ["*.ts"],
            },
            "app.ts":
                'import s from "pen-icons/svg/lucide/calendar?url";\nimport t from "pen-icons/svg/lucide/calendar?size=16";\nexport const n: string = s + t;\n',
            "pen-icons.config.json": { icons: { lucide: ["calendar"] } },
        });
        passes(dir);
        penIconsTypes(dir);
        expect(Bun.file(join(dir, "pen-icons.d.ts")).size).toBeGreaterThan(0);
        passes(dir);
        write(dir, {
            "tilde.ts":
                'import s from "~pen-icons/svg/lucide/calendar";\nexport const m: string = s;\n',
        });
        expect(tsc(dir).output).toContain("TS2307");
        write(dir, {
            "tsconfig.json": {
                compilerOptions: {
                    noEmit: true,
                    module: "esnext",
                    moduleResolution: "bundler",
                    strict: true,
                    skipLibCheck: false,
                    types: ["pen-icons/tilde/svg"],
                },
                include: ["*.ts"],
            },
        });
        passes(dir);
    }, 60_000);

    test("the tilde alias type-checks with its types entries, and only with them", () => {
        const files = {
            "app.tsx":
                'import Cal from "~pen-icons/react/lucide/calendar";\nimport s from "~pen-icons/svg/lucide/calendar?url";\nexport const App = () => <Cal size={16} title={s} />;\n',
        };
        const without = project(REACT, { ...files, "tsconfig.json": bundlerReact });
        const r = tsc(without);
        expect(r.status).not.toBe(0);
        expect(r.output).toContain("TS2307");
        const withTypes = project(REACT, {
            ...files,
            "tsconfig.json": {
                ...bundlerReact,
                compilerOptions: {
                    ...bundlerReact.compilerOptions,
                    types: ["pen-icons/tilde/react", "pen-icons/tilde/svg"],
                },
            },
        });
        passes(withTypes);
    }, 60_000);

    test("the barrel after pen-icons types: both prefixes; a misspelt name fails", () => {
        const dir = project(REACT, {
            "tsconfig.json": { ...bundlerReact, include: ["*.ts", "*.tsx"] },
            "pen-icons.config.json": { icons: { lucide: ["calendar"] } },
            "app.tsx": `import { LucideCalendar, type PenIconProps } from "pen-icons/react";
import { LucideCalendar as Aliased, type PenIconProps as AliasedProps } from "~pen-icons/react";
const props: PenIconProps & AliasedProps = { size: 16 };
export const App = () => (
    <>
        <LucideCalendar {...props} />
        <Aliased title="x" />
    </>
);
`,
        });
        penIconsTypes(dir);
        passes(dir);
        write(dir, {
            "wrong.ts":
                'import { LucideCalender } from "pen-icons/react";\nexport const x = LucideCalender;\n',
        });
        const r = tsc(dir);
        expect(r.status).not.toBe(0);
        expect(r.output).toMatch(/wrong\.ts.*TS(2305|2724)/);
    }, 60_000);

    test("a CommonJS project (Node16): an svg query, a React icon and the barrel", () => {
        const dir = project(
            REACT,
            {
                "tsconfig.json": {
                    compilerOptions: {
                        noEmit: true,
                        module: "node16",
                        moduleResolution: "node16",
                        jsx: "react-jsx",
                        strict: true,
                        skipLibCheck: false,
                        types: [],
                    },
                    include: ["*.ts", "*.tsx"],
                },
                "pen-icons.config.json": { icons: { lucide: ["calendar"] } },
                "svg.ts":
                    'import s from "pen-icons/svg/lucide/calendar?url";\nexport const n: string = s;\n',
                "app.tsx": `import Cal from "pen-icons/react/lucide/calendar";
import { LucideCalendar } from "pen-icons/react";
export const App = () => (
    <>
        <Cal size={16} />
        <LucideCalendar title="x" />
    </>
);
`,
            },
            "commonjs",
        );
        penIconsTypes(dir);
        passes(dir);
    }, 60_000);

    test("a React Native icon (react-native-svg types)", () => {
        const dir = project(
            [
                "typescript",
                "@types/react",
                "csstype",
                "react",
                "react-native",
                "react-native-svg",
                "@react-native",
            ],
            {
                "tsconfig.json": {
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
                    include: ["*.tsx"],
                },
                "app.tsx":
                    'import Cal from "pen-icons/react-native/lucide/calendar";\nexport const App = () => <Cal size={16} color="red" />;\n',
            },
        );
        passes(dir);
    }, 60_000);

    test("a typed next.config.ts with withPenIcons: object and function forms", () => {
        const dir = project(["typescript", "@types/react", "csstype", "next", "@next"], {
            "tsconfig.json": {
                compilerOptions: {
                    noEmit: true,
                    target: "ES2023",
                    lib: ["ES2023"],
                    module: "esnext",
                    moduleResolution: "bundler",
                    strict: true,
                    skipLibCheck: true,
                    types: [],
                },
                include: ["*.ts"],
            },
            "next.config.ts": `import type { NextConfig } from "next";
import { withPenIcons } from "pen-icons/next";

const config: NextConfig = { reactStrictMode: true, output: "standalone" };
export const plain = withPenIcons(config, { generate: "check", cacheDir: ".cache/pen-icons" });
export default withPenIcons(
    async (phase, { defaultConfig }): Promise<NextConfig> => ({
        ...defaultConfig,
        ...config,
        distDir: phase === "phase-production-build" ? "build" : ".next",
    }),
    { config: "pen-icons.config.ts" },
);
`,
        });
        passes(dir);
        write(dir, {
            "wrong.ts":
                'import { withPenIcons } from "pen-icons/next";\nexport default withPenIcons({ reactStrictMode: "yes" });\n',
        });
        const r = tsc(dir);
        expect(r.status).not.toBe(0);
        expect(r.output).toContain("wrong.ts");
    }, 60_000);
});
