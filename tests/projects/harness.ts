// The test-project harness: each project under tests/projects/ is copied to a fresh folder outside the repository,
// installed from its own lockfile with the packed package put in, built, and its output checked.

import { spawnSync } from "node:child_process";
import {
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    realpathSync,
    renameSync,
    rmSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { must, packedPackage } from "../packed.js";
import { casesModule } from "./shared/cases.js";
import { expectedAsset, expectedCalendarPath, expectedResults } from "./expected.js";

const projects = import.meta.dir;

/** A project's `project.json`, with `copyFrom`'s fields under its own. */
export interface ProjectSpec {
    /** The production client build's output folder; null skips checkOutput (runners without a bundle). */
    outDir: string | null;
    /** The build emits pen-icons-NOTICE.md. */
    notice: boolean;
    /** The build emits the `?url` asset. */
    url: boolean;
    copyFrom?: string;
    /** Template file → the path it is materialized at. */
    templates?: Record<string, string>;
    /** Where results come from; null when the evidence is in `checks` only. */
    results?: { source: string; cases: "full" | "listed"; run?: string }[] | null;
    /** Scripts run with node after the rest, each exiting non-zero on failure. */
    checks?: string[];
    /**
     * The build keeps a persistent cache: after the first build the harness empties the output folder, builds again
     * in a new process and checks the output again, and the build's `cached-modules.json` must list the React
     * calendar and the `?url` module as restored from the cache, not built.
     */
    warmCache?: boolean;
}

/** The project's spec, merged over the one it copies from. */
export function projectSpec(name: string): ProjectSpec {
    const own = JSON.parse(
        readFileSync(join(projects, name, "project.json"), "utf8"),
    ) as Partial<ProjectSpec>;
    const base = own.copyFrom === undefined ? {} : projectSpec(own.copyFrom);
    return { outDir: null, notice: false, url: false, ...base, ...own } as ProjectSpec;
}

/** Every project folder (each has a project.json). */
export function projectNames(): string[] {
    return readdirSync(projects)
        .filter((n) => existsSync(join(projects, n, "project.json")))
        .sort();
}

/** The packed package, built and packed once per run (its unpacked folder). */
export function packOnce(): string {
    return packedPackage();
}

/** Runs `cmd` in `dir`; throws with its output when it fails. */
export function run(dir: string, cmd: string[], env: Record<string, string> = {}): string {
    const [bin = "", ...args] = cmd;
    const r = spawnSync(bin, args, {
        cwd: dir,
        encoding: "utf8",
        env: { ...process.env, ...env },
        timeout: 600_000,
        maxBuffer: 64 * 1024 * 1024,
    });
    must(r, `${cmd.join(" ")} in ${dir}`);
    return r.stdout;
}

/**
 * Copies the project (after `copyFrom`'s files) to a fresh folder under the OS temp folder, materializes its
 * templates, writes the cases modules (raw ones for Next, cases-native.js for Metro), the shared config, custom icons and check helpers, the expected results and assets
 * (expected-url.svg, expected-url16.svg for `?size=16&url`, expected-url-seed2.svg under seed `projects-2`), installs it from
 * its lockfile, and puts the packed package in node_modules/pen-icons. Returns the folder.
 */
export async function prepare(name: string): Promise<string> {
    const spec = projectSpec(name);
    const dir = realpathSync(mkdtempSync(join(tmpdir(), `pen-icons-project-${name}-`)));
    const sources: string[] = [];
    for (let n: string | undefined = name; n !== undefined;) {
        sources.unshift(n);
        const own = JSON.parse(readFileSync(join(projects, n, "project.json"), "utf8")) as {
            copyFrom?: string;
        };
        n = own.copyFrom;
    }
    for (const source of sources)
        cpSync(join(projects, source), dir, {
            recursive: true,
            filter: (src) => !src.includes(`${join(projects, source)}/node_modules`),
        });
    for (const [template, path] of Object.entries(spec.templates ?? {}))
        renameSync(join(dir, template), join(dir, path));
    mkdirSync(join(dir, "src"), { recursive: true });
    writeFileSync(join(dir, "src/cases.mjs"), casesModule("esm"));
    writeFileSync(join(dir, "src/cases.cjs"), casesModule("cjs"));
    writeFileSync(join(dir, "src/cases-listed.mjs"), casesModule("esm", { listedOnly: true }));
    // the components and strings themselves, for hosts whose pages render them (Next)
    writeFileSync(join(dir, "src/cases-raw.mjs"), casesModule("esm", { raw: true }));
    writeFileSync(
        join(dir, "src/cases-listed-raw.mjs"),
        casesModule("esm", { listedOnly: true, raw: true }),
    );
    // Metro's: the React Native components and strings, no `?url`
    writeFileSync(
        join(dir, "src/cases-native.js"),
        casesModule("esm", { raw: true, target: "react-native", url: false }),
    );
    cpSync(join(projects, "shared/pen-icons.config.ts"), join(dir, "pen-icons.config.ts"));
    cpSync(join(projects, "shared/custom"), join(dir, "custom"), { recursive: true });
    cpSync(join(projects, "shared/check-common.mjs"), join(dir, "check-common.mjs"));
    writeFileSync(join(dir, "expected.json"), JSON.stringify(await expectedResults()));
    writeFileSync(
        join(dir, "expected-seed2.json"),
        JSON.stringify(await expectedResults("projects-2")),
    );
    writeFileSync(join(dir, "expected-url.svg"), await expectedAsset());
    writeFileSync(join(dir, "expected-url16.svg"), await expectedAsset(16));
    writeFileSync(
        join(dir, "expected-url-seed2.svg"),
        await expectedAsset(undefined, "projects-2"),
    );
    run(dir, ["bun", "install", "--frozen-lockfile"]);
    const target = join(dir, "node_modules/pen-icons");
    rmSync(target, { recursive: true, force: true });
    cpSync(packOnce(), target, { recursive: true });
    return dir;
}

/** Every file under `dir`, relative. */
function filesUnder(dir: string, rel = ""): string[] {
    const out: string[] = [];
    for (const name of readdirSync(join(dir, rel))) {
        const path = rel === "" ? name : `${rel}/${name}`;
        if (statSync(join(dir, path)).isDirectory()) out.push(...filesUnder(dir, path));
        else out.push(path);
    }
    return out;
}

const LICENCE =
    "/*! lucide icon via lucide-static@1.86.0 (ISC), drawn by Pen Icons https://pen-icons.bearingkind.com.";

/** Whether a module id from a build's module list is the Pen Icons module of the React calendar. */
export const isReactCalendar = (id: string): boolean =>
    /pen-icons:react\/lucide\/calendar(?![\w/?-])/.test(id);

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Checks a production build's output (plan Review Focus 1): the notice and the `?url` asset when the project emits
 * them, the licence comment, one React calendar module in the build's module list, and the drawing's path.
 */
export async function checkOutput(dir: string, project: ProjectSpec): Promise<void> {
    if (project.outDir === null) return;
    const out = join(dir, project.outDir);
    const files = filesUnder(out);
    const problems: string[] = [];
    if (project.notice) {
        const notice = join(out, "pen-icons-NOTICE.md");
        if (!existsSync(notice)) problems.push("no pen-icons-NOTICE.md");
        else {
            const text = readFileSync(notice, "utf8");
            for (const section of ["## lucide", "## tabler-filled", "## custom"])
                if (!text.includes(section)) problems.push(`the notice has no ${section}`);
        }
    }
    if (project.url) {
        const asset = await expectedAsset();
        const svgs = files.filter((f) => f.endsWith(".svg"));
        if (!svgs.some((f) => readFileSync(join(out, f), "utf8") === asset))
            problems.push(
                `no .svg file equal to the expected asset (found ${svgs.join(", ") || "none"})`,
            );
    }
    const scripts = files.filter((f) => /\.(m|c)?js$/.test(f) || f.endsWith(".LICENSE.txt"));
    const texts = scripts.map((f) => readFileSync(join(out, f), "utf8"));
    if (!texts.some((t) => t.includes(LICENCE)))
        problems.push("no lucide licence comment in the output");
    const modules = JSON.parse(readFileSync(join(dir, "modules.json"), "utf8")) as string[];
    const calendars = modules.filter(isReactCalendar);
    if (calendars.length !== 1)
        problems.push(
            `modules.json holds ${calendars.length} React calendar modules: ${calendars.join(", ")}`,
        );
    const path = await expectedCalendarPath();
    const property = new RegExp(`\\bd\\s*:\\s*(["'\`])${escapeRegExp(path)}\\1`);
    if (!texts.some((t) => property.test(t)))
        problems.push("the calendar's path is not in the output");
    if (problems.length > 0) throw new Error(`${dir}:\n  ${problems.join("\n  ")}`);
}

/** Whether a module id from a build's module list is the Pen Icons module of the `?url` calendar. */
const isUrlCalendar = (id: string): boolean => /pen-icons:svg\/lucide\/calendar\?url$/.test(id);

/**
 * The warm-cache build (`warmCache`): empties the output folder, builds again in a new process, checks the output,
 * and checks that the calendar and `?url` modules came from the persistent cache.
 */
export async function checkWarmCache(dir: string, project: ProjectSpec): Promise<void> {
    if (project.warmCache !== true || project.outDir === null) return;
    rmSync(join(dir, project.outDir), { recursive: true, force: true });
    run(dir, ["bun", "run", "build"]);
    await checkOutput(dir, project);
    const cached = JSON.parse(readFileSync(join(dir, "cached-modules.json"), "utf8")) as string[];
    const problems: string[] = [];
    if (!cached.some(isReactCalendar)) problems.push("the React calendar was built again");
    if (!cached.some(isUrlCalendar)) problems.push("the ?url calendar was built again");
    if (problems.length > 0) throw new Error(`${dir} (warm cache):\n  ${problems.join("\n  ")}`);
}
