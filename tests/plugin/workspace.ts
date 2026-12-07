// Temporary projects for the icon server's tests: a workspace whose node_modules links packs from this repo, the
// project in `app/` below it. Removed when the test process exits.

import {
    cpSync,
    mkdirSync,
    mkdtempSync,
    rmSync,
    symlinkSync,
    utimesSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export const repo = resolve(import.meta.dir, "../..");

const temps: string[] = [];
process.once("exit", () => {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** A new temp folder, removed when the process exits. */
export function tempDir(prefix: string): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    temps.push(dir);
    return dir;
}

/**
 * A workspace whose node_modules links `packs` from this repo, with the project in `app/` below it (so the packs
 * resolve one level up), the custom fixtures in `app/icons-src` and, unless undefined, a JSON config.
 */
export function workspace(
    config: Record<string, unknown> | undefined,
    opts: { packs?: string[] } = {},
): string {
    const ws = tempDir("pen-icons-server-");
    mkdirSync(join(ws, "node_modules"));
    for (const pkg of opts.packs ?? ["lucide-static", "@tabler"])
        symlinkSync(join(repo, "node_modules", pkg), join(ws, "node_modules", pkg));
    const app = join(ws, "app");
    mkdirSync(app);
    writeFileSync(join(app, "package.json"), '{ "name": "app", "private": true }\n');
    cpSync(join(repo, "tests/fixtures/custom"), join(app, "icons-src"), { recursive: true });
    if (config !== undefined) writeConfig(app, config);
    return app;
}

let bump = 0;
/** Writes `content` and moves the file's mtime forward, so a stamp always sees the edit. */
export function edit(path: string, content: string): void {
    writeFileSync(path, content);
    const t = Date.now() / 1000 + ++bump;
    utimesSync(path, t, t);
}

export const writeConfig = (app: string, config: Record<string, unknown>): void =>
    edit(join(app, "pen-icons.config.json"), JSON.stringify(config));
