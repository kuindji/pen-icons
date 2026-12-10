// What every test project must render: the shared cases over modules the icon server serves, rendered with Bun.

import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createIconServer, type IconServer } from "../../src/plugin/server.js";
import { moduleKey, parseSpecifier } from "../../src/plugin/specifier.js";
import { CASE_KEYS, casesModule } from "./shared/cases.js";
import shared from "./shared/pen-icons.config.js";

const repo = resolve(import.meta.dir, "../..");

export type Results = Record<string, string | boolean>;

/** A folder with the shared config (or that seed instead) as JSON, the custom icons, and the packs and React linked. */
function sharedProject(seed: string | undefined): string {
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-expected-"));
    process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, "node_modules"));
    for (const pkg of ["lucide-static", "@tabler", "react", "react-dom", "scheduler"])
        symlinkSync(join(repo, "node_modules", pkg), join(dir, "node_modules", pkg));
    cpSync(join(import.meta.dir, "shared/custom"), join(dir, "custom"), { recursive: true });
    writeFileSync(
        join(dir, "pen-icons.config.json"),
        JSON.stringify({ ...shared, ...(seed === undefined ? {} : { seed }) }),
    );
    return dir;
}

const server = (dir: string): IconServer => createIconServer({ root: dir, log: () => undefined });

/** Writes the served module of `spec` (and of each Pen Icons import inside it) as files; returns its file name. */
async function materialize(
    s: IconServer,
    dir: string,
    spec: string,
    written: Map<string, string>,
): Promise<string> {
    const parsed = parseSpecifier(spec);
    if (parsed === undefined) throw new Error(`${spec} is not a Pen Icons import`);
    const key = moduleKey(parsed);
    const known = written.get(key);
    if (known !== undefined) return known;
    const name = `m${written.size}.mjs`;
    written.set(key, name);
    const served = await s.load(spec, parsed, "esm");
    if (!("code" in served)) throw new Error(`${spec} is an asset`);
    writeFileSync(join(dir, name), await rewrite(s, dir, served.code, written));
    return name;
}

/** `code` with each Pen Icons specifier replaced by the file of its served module. */
async function rewrite(
    s: IconServer,
    dir: string,
    code: string,
    written: Map<string, string>,
): Promise<string> {
    const specs = [...code.matchAll(/(["'])(~?pen-icons\/[^"']+)\1/g)].map((m) => m[2] ?? "");
    let out = code;
    for (const spec of new Set(specs)) {
        const file = await materialize(s, dir, spec, written);
        out = out.replaceAll(JSON.stringify(spec), JSON.stringify(`./${file}`));
    }
    return out;
}

let runs = 0;

/**
 * The results of the `cases` set (without `url`, whose value depends on the bundler) for the shared config, or with
 * `seed` instead of its own.
 */
export async function expectedResults(
    seed?: string,
    cases: "full" | "listed" = "full",
): Promise<Results> {
    const dir = sharedProject(seed);
    const s = server(dir);
    const source = casesModule("esm", { listedOnly: cases === "listed", url: false });
    const entry = join(dir, `cases-${++runs}.mjs`);
    writeFileSync(entry, await rewrite(s, dir, source, new Map()));
    const m = (await import(pathToFileURL(entry).href)) as { results(): Results };
    const results = m.results();
    const keys: readonly string[] = CASE_KEYS[cases];
    for (const key of Object.keys(results)) if (!keys.includes(key)) delete results[key];
    // checked here, not only against another server's output: the shared config animates
    const calendar = String(results.calendar),
        animated = String(results.calendarAnimated);
    if (
        !animated.includes('data-pi-animate=""') ||
        !animated.includes("<style>") ||
        !calendar.includes("data-pi-a=") ||
        calendar.includes('data-pi-animate=""')
    )
        throw new Error("the shared cases do not render the animation markers as expected");
    return results;
}

/** The bytes of the `pen-icons/svg/lucide/calendar?url` asset (or `?size=<size>&url`) under the shared config. */
export async function expectedAsset(size?: number, seed?: string): Promise<string> {
    const spec = `pen-icons/svg/lucide/calendar?${size === undefined ? "" : `size=${size}&`}url`;
    const parsed = parseSpecifier(spec);
    if (parsed === undefined) throw new Error("unreachable");
    const served = await server(sharedProject(seed)).load(spec, parsed, "esm");
    if (!("asset" in served)) throw new Error(`${spec} is not an asset`);
    // checked here too: the shared config animates, so the asset is the animated document (frames and CSS)
    const svg = served.asset.source;
    const root = /<svg[^>]*>/.exec(svg)?.[0] ?? "";
    if (
        !root.includes("data-pi-a=") ||
        root.includes("data-pi-animate") ||
        !/<style>@media \(prefers-reduced-motion: no-preference\)\{.+\}<\/style>/.test(svg) ||
        !["f0", "f1", "f2"].every((f) => new RegExp(`<g [^>]*data-pi-anim="${f}"`).test(svg))
    )
        throw new Error(`${spec} is not the animated document`);
    return svg;
}

/** The calendar component's first path value, under the shared config. */
export async function expectedCalendarPath(): Promise<string> {
    const spec = "pen-icons/react/lucide/calendar";
    const parsed = parseSpecifier(spec);
    if (parsed === undefined) throw new Error("unreachable");
    const served = await server(sharedProject(undefined)).load(spec, parsed, "esm");
    if (!("code" in served)) throw new Error(`${spec} is an asset`);
    const m = /\bd: "([^"]+)"/.exec(served.code);
    if (m?.[1] === undefined) throw new Error("no path in the calendar");
    return m[1];
}

/** Each distinct `pi…` id (and its references), in order of first appearance, as `id0`, `id1`, … */
export function normalizeIds(html: string): string {
    const ids = new Map<string, string>();
    return html.replace(/(?<=["#])pi[A-Za-z0-9_]+/g, (id) => {
        let n = ids.get(id);
        if (n === undefined) {
            n = `id${ids.size}`;
            ids.set(id, n);
        }
        return n;
    });
}
