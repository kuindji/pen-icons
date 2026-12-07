// Rollup's watch mode: Rollup reads its watch options before any plugin hook runs, so a plugin cannot make its
// watcher ignore the build's own outputs. When a custom directory Pen Icons watches holds an output directory or the
// declaration, the user's `watch.chokidar.ignored` must cover them (else every write starts a rebuild): checked here.

import { dirname, join, resolve } from "node:path";
import { declarationPath, type PluginConfig } from "../config/load.js";
import { escapeRegExp, within } from "./core.js";

/**
 * The output directory of a Rollup output: a relative `dir` or `file` is relative to the working directory, as the
 * bundler writes it (Vite's own `build.outDir` reaches the output options absolute).
 */
export const outputDir = (o: {
    dir?: string | undefined;
    file?: string | undefined;
}): string | undefined =>
    o.dir !== undefined
        ? resolve(o.dir)
        : o.file !== undefined
          ? dirname(resolve(o.file))
          : undefined;

/** The output options of raw Rollup options (`output`, one or an array). */
export function outputsOf(output: unknown): { dir?: string; file?: string }[] {
    const all = output === undefined ? [] : Array.isArray(output) ? output : [output];
    return all.filter(
        (o): o is { dir?: string; file?: string } => typeof o === "object" && o !== null,
    );
}

/** A chokidar `ignored` string as a RegExp: `**` any path, `*` and `?` within a segment (enough for the check). */
function globRegExp(glob: string): RegExp {
    let re = "";
    for (let i = 0; i < glob.length; i++) {
        const c = glob.charAt(i);
        if (c === "*" && glob.charAt(i + 1) === "*") {
            // `a/**` also matches `a`
            if (re.endsWith("/") && i + 2 === glob.length) re = `${re.slice(0, -1)}(?:/.*)?`;
            else re += ".*";
            i++;
        } else if (c === "*") re += "[^/]*";
        else if (c === "?") re += "[^/]";
        else re += escapeRegExp(c);
    }
    return new RegExp(`^${re}$`);
}

/** Whether chokidar 3 (Rollup's watcher) ignores `path` under `ignored`. */
function ignores(ignored: unknown, path: string): boolean {
    const entries = Array.isArray(ignored) ? (ignored as unknown[]) : [ignored];
    const unix = path.replace(/\\/g, "/");
    return entries.some((e) => {
        if (e instanceof RegExp) return e.test(unix);
        if (typeof e === "function") return (e as (p: string) => unknown)(unix) === true;
        if (typeof e !== "string") return false;
        const glob = e.replace(/\\/g, "/");
        if (/[*?[\]{}()!]/.test(glob)) return globRegExp(glob).test(unix);
        // a plain path also covers everything under it
        return unix === glob || unix.startsWith(`${glob.replace(/\/$/, "")}/`);
    });
}

/**
 * In watch mode: the failure message when a watched custom directory holds an output directory or the declaration
 * that the user's `watch.chokidar.ignored` does not cover, naming them and the exact line to add; else undefined.
 */
export function uncoveredOutputs(
    c: PluginConfig,
    generateMode: boolean,
    raw: { output?: unknown; watch?: unknown },
): string | undefined {
    const custom = c.config.customDir;
    if (custom === undefined || (!generateMode && c.config.icons?.custom !== "*")) return undefined;
    const customDir = resolve(c.baseDir, custom);
    const watch = typeof raw.watch === "object" && raw.watch !== null ? raw.watch : {};
    const chokidar =
        "chokidar" in watch && typeof watch.chokidar === "object" ? watch.chokidar : undefined;
    const ignored =
        chokidar !== null && chokidar !== undefined && "ignored" in chokidar
            ? chokidar.ignored
            : [];
    // what must be ignored: a sample path to test, and the pattern the line adds
    const needed: { name: string; sample: string[]; pattern: string }[] = [];
    for (const o of outputsOf(raw.output)) {
        const dir = outputDir(o);
        if (dir === undefined || !within(dir, customDir)) continue;
        needed.push({
            name: `${dir}/`,
            // what a build writes there: scripts, maps, styles, `?url` assets, the notice
            sample: [
                join(dir, "index.js"),
                join(dir, "index.js.map"),
                join(dir, "assets", "index.css"),
                join(dir, "assets", "lucide-calendar-0123abcd.svg"),
                join(dir, "pen-icons-NOTICE.md"),
            ],
            pattern: `${dir.replace(/\\/g, "/")}/**`,
        });
    }
    const declaration = declarationPath(c);
    if (declaration !== undefined && within(declaration, customDir)) {
        const tmp = join(dirname(declaration), ".pen-icons-0123456789abcdef.tmp");
        needed.push({
            name: declaration,
            sample: [declaration],
            pattern: declaration.replace(/\\/g, "/"),
        });
        needed.push({
            name: join(dirname(declaration), ".pen-icons-*.tmp"),
            sample: [tmp],
            pattern: `${dirname(declaration).replace(/\\/g, "/")}/.pen-icons-*.tmp`,
        });
    }
    const uncovered = needed.filter((n) => !n.sample.every((p) => ignores(ignored, p)));
    if (uncovered.length === 0) return undefined;
    const kept = (Array.isArray(ignored) ? ignored : [ignored]).filter(
        (e) => typeof e === "string",
    );
    const line = `watch: { chokidar: { ignored: ${JSON.stringify([...kept, ...needed.map((n) => n.pattern)])} } }`;
    return `Pen Icons: Rollup's watcher would rebuild on this build's own writes: the custom directory ${customDir} holds ${uncovered.map((n) => n.name).join(", ")}. Rollup reads its watch options before plugins run, so add to your Rollup config:\n  ${line}`;
}
