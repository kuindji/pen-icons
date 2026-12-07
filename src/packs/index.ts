// Pack adapters (Node): find a pack in the user's project, list its icons, read one.

import { statSync } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { ICON_NAME, type PackId } from "./ids.js";

export { ICON_NAME, PACK_IDS, type PackId } from "./ids.js";

export interface PackLicense {
    /** SPDX id of the pack's licence. */
    spdx: string;
    /** The full text of the installed package's LICENSE file. */
    text: string;
}

export interface Pack {
    id: PackId;
    /** The npm package the pack is read from; null for `custom`. */
    npm: string | null;
    /** The installed package's version; null for `custom`. */
    version: string | null;
    license: PackLicense | null;
    /** Icon names, sorted, without `.svg`. */
    list(): Promise<string[]>;
    /** The SVG text of icon `name`. */
    read(name: string): Promise<string>;
    /** The absolute path icon `name` is read from. */
    file(name: string): string;
}

export type PackErrorCode = "missing-package" | "missing-icon" | "missing-dir" | "bad-name";

export class PackError extends Error {
    readonly code: PackErrorCode;
    readonly pack: PackId;
    readonly icon?: string;

    constructor(code: PackErrorCode, pack: PackId, message: string, icon?: string) {
        super(message);
        this.name = "PackError";
        this.code = code;
        this.pack = pack;
        if (icon !== undefined) this.icon = icon;
    }
}

interface NpmPack {
    pkg: string;
    dir: string;
    spdx: string;
}

const NPM_PACKS: { readonly [K in Exclude<PackId, "custom">]: NpmPack } = {
    lucide: { pkg: "lucide-static", dir: "icons", spdx: "ISC" },
    tabler: { pkg: "@tabler/icons", dir: "icons/outline", spdx: "MIT" },
    "tabler-filled": { pkg: "@tabler/icons", dir: "icons/filled", spdx: "MIT" },
};

/**
 * Where Node looks for package `pkg` from `baseDir`: `<dir>/node_modules/<pkg>/package.json` for `baseDir` and each
 * folder above it, up to the first that exists (`found`); those before it are `missing`. Only an installed package
 * counts: Bun alone would also resolve a package from its global install cache when no node_modules folder exists.
 */
export function packageLookup(
    pkg: string,
    baseDir: string,
): { found: string | undefined; missing: string[] } {
    const missing: string[] = [];
    for (let dir = resolve(baseDir); ; dir = dirname(dir)) {
        if (basename(dir) !== "node_modules") {
            const candidate = join(dir, "node_modules", pkg, "package.json");
            let isFile = false;
            try {
                isFile = statSync(candidate).isFile();
            } catch {
                // absent
            }
            if (isFile) return { found: candidate, missing };
            missing.push(candidate);
        }
        if (dirname(dir) === dir) return { found: undefined, missing };
    }
}

/** The npm package a pack is read from; null for `custom`. */
export function npmPackage(id: PackId): string | null {
    return id === "custom" ? null : NPM_PACKS[id].pkg;
}

const errno = (e: unknown): string | undefined =>
    e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : undefined;

const describe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export interface OpenPackOptions {
    /** The config file's directory: packages resolve from here, and a relative `customDir` too. */
    baseDir: string;
    /** The folder of the `custom` pack. */
    customDir?: string;
}

export async function openPack(id: PackId, opts: OpenPackOptions): Promise<Pack> {
    if (id === "custom") return openCustom(opts);
    const spec = NPM_PACKS[id];
    const missing = (reason: string): PackError =>
        new PackError(
            "missing-package",
            id,
            `Install ${spec.pkg} to use the ${id} pack: npm i -D ${spec.pkg} (${reason})`,
        );
    let manifestPath: string;
    if (packageLookup(spec.pkg, opts.baseDir).found === undefined)
        throw missing(`not found from ${opts.baseDir}`);
    try {
        manifestPath = createRequire(join(opts.baseDir, "package.json")).resolve(
            `${spec.pkg}/package.json`,
        );
    } catch {
        throw missing(`not found from ${opts.baseDir}`);
    }
    const root = dirname(manifestPath);
    let version: unknown;
    try {
        const manifest: unknown = JSON.parse(await readFile(manifestPath, "utf8"));
        version =
            typeof manifest === "object" && manifest !== null && "version" in manifest
                ? manifest.version
                : undefined;
    } catch (e) {
        throw missing(`its package.json cannot be read: ${describe(e)}`);
    }
    if (typeof version !== "string" || version === "")
        throw missing("its package.json has no version");
    let text: string;
    try {
        text = await readFile(join(root, "LICENSE"), "utf8");
    } catch (e) {
        throw missing(`it has no readable LICENSE file: ${describe(e)}`);
    }
    return folderPack(
        id,
        join(root, spec.dir),
        spec.pkg,
        version,
        { spdx: spec.spdx, text },
        false,
    );
}

async function openCustom(opts: OpenPackOptions): Promise<Pack> {
    if (opts.customDir === undefined)
        throw new PackError("missing-dir", "custom", "the custom pack needs custom.dir");
    const dir = resolve(opts.baseDir, opts.customDir);
    let isDir = false;
    try {
        isDir = (await stat(dir)).isDirectory();
    } catch {
        // reported below
    }
    if (!isDir)
        throw new PackError(
            "missing-dir",
            "custom",
            `the custom icon folder ${dir} does not exist`,
        );
    return folderPack("custom", dir, null, null, null, true);
}

/** A pack over a folder of `<name>.svg` files; `strict` rejects a file whose name is not an icon name. */
function folderPack(
    id: PackId,
    dir: string,
    npm: string | null,
    version: string | null,
    license: PackLicense | null,
    strict: boolean,
): Pack {
    // every `.svg` base name in the folder, exactly as spelled (so a case-insensitive file system
    // cannot make `Calendar` read `calendar.svg`)
    const files = async (): Promise<string[]> => {
        let entries;
        try {
            entries = await readdir(dir, { withFileTypes: true });
        } catch (e) {
            if (id === "custom")
                throw new PackError(
                    "missing-dir",
                    id,
                    `the custom icon folder ${dir} cannot be read: ${describe(e)}`,
                );
            throw new PackError(
                "missing-package",
                id,
                `the ${id} pack's icon folder ${dir} cannot be read: ${describe(e)}`,
            );
        }
        return entries
            .filter((e) => !e.isDirectory() && e.name.endsWith(".svg"))
            .map((e) => e.name.slice(0, -".svg".length));
    };
    const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
    // which folder this is (device and inode, so a switched symlink counts) and when it last
    // changed: a rename, add or remove in it changes the modification time
    const stamp = async (): Promise<string | undefined> => {
        try {
            const s = await stat(dir, { bigint: true });
            return `${s.dev}:${s.ino}:${s.mtimeNs}:${s.ctimeNs}`;
        } catch {
            return undefined;
        }
    };
    // `read` checks names against the last listing (a whole pack is thousands of reads); `list()`
    // takes a new one, so after it the two agree on every name and its spelling. A custom folder is
    // the user's and may change under a long-lived pack: its listing is taken again whenever the
    // folder's stamp differs from the one taken before that listing
    let snapshot: Promise<{ stamp: string | undefined; names: Set<string> }> | undefined;
    const refresh = (): Promise<{ stamp: string | undefined; names: Set<string> }> => {
        const next = (async () => {
            const before = await stamp();
            return { stamp: before, names: new Set(await files()) };
        })();
        snapshot = next;
        // a failed listing is not kept: the next call lists again
        next.catch(() => {
            if (snapshot === next) snapshot = undefined;
        });
        return next;
    };
    return {
        id,
        npm,
        version,
        license,
        async list() {
            const names = [...(await refresh()).names].sort(byCodeUnit);
            if (strict) {
                const bad = names.find((n) => !ICON_NAME.test(n));
                if (bad !== undefined)
                    throw new PackError(
                        "bad-name",
                        id,
                        `${join(dir, `${bad}.svg`)}: "${bad}" is not a valid icon name (letters, digits, "-" and "_", starting with a letter or digit)`,
                        bad,
                    );
            }
            return names.filter((n) => ICON_NAME.test(n));
        },
        file: (name) => join(dir, `${name}.svg`),
        async read(name) {
            if (!ICON_NAME.test(name))
                throw new PackError(
                    "bad-name",
                    id,
                    `"${name}" is not a valid icon name for the ${id} pack`,
                    name,
                );
            const absent = (): PackError =>
                new PackError("missing-icon", id, `the ${id} pack has no icon "${name}"`, name);
            let listing = await (snapshot ?? refresh());
            if (strict) {
                const now = await stamp();
                if (now === undefined || now !== listing.stamp) listing = await refresh();
            }
            if (!listing.names.has(name)) throw absent();
            try {
                return await readFile(join(dir, `${name}.svg`), "utf8");
            } catch (e) {
                if (errno(e) === "ENOENT") throw absent();
                throw new PackError(
                    "missing-icon",
                    id,
                    `the ${id} pack's icon "${name}" cannot be read: ${describe(e)}`,
                    name,
                );
            }
        },
    };
}
