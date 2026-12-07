// The built package as npm would install it: built and packed once per test process, extracted into a temp folder.

import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const repo = resolve(import.meta.dir, "..");

export function must(r: ReturnType<typeof spawnSync>, what: string): void {
    if (r.status !== 0)
        throw new Error(`${what} failed (${r.status}):\n${String(r.stdout)}\n${String(r.stderr)}`);
}

let packed: string | undefined;

/** The unpacked `package/` folder of a fresh `bun run build` and `npm pack` (removed with the process's temp dir). */
export function packedPackage(): string {
    if (packed !== undefined) return packed;
    rmSync(join(repo, "dist"), { recursive: true, force: true });
    must(spawnSync("bun", ["run", "build"], { cwd: repo, encoding: "utf8" }), "bun run build");
    const dir = mkdtempSync(join(tmpdir(), "pen-icons-packed-"));
    process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
    const r = spawnSync("npm", ["pack", "--json", "--pack-destination", dir], {
        cwd: repo,
        encoding: "utf8",
    });
    must(r, "npm pack");
    const [info] = JSON.parse(r.stdout) as { filename: string }[];
    if (info === undefined) throw new Error("npm pack reported no file");
    must(spawnSync("tar", ["-xzf", join(dir, info.filename), "-C", dir]), "unpacking the tarball");
    packed = join(dir, "package");
    return packed;
}

/** Copies the packed package into `<project>/node_modules/pen-icons` (a real folder, as npm installs it). */
export function installPacked(project: string): void {
    mkdirSync(join(project, "node_modules"), { recursive: true });
    cpSync(packedPackage(), join(project, "node_modules/pen-icons"), { recursive: true });
}
