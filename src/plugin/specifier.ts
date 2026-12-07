// Pen Icons import specifiers (`pen-icons/react/lucide/calendar`, `~pen-icons/svg/custom/logo?url`), parsed and keyed
// (core: no file system).

import { ICON_NAME, PACK_IDS, type PackId } from "../packs/ids.js";

export type ComponentTarget = "react" | "react-native";

export type ParsedImport =
    | { kind: "icon"; target: ComponentTarget; pack: PackId; name: string }
    | { kind: "svg"; pack: PackId; name: string; url: boolean; size: number | undefined }
    | { kind: "barrel"; target: ComponentTarget };

/** A specifier of ours that is malformed; the message starts with the specifier. */
export class SpecifierError extends Error {
    readonly specifier: string;

    constructor(specifier: string, reason: string) {
        super(`${specifier}: ${reason}`);
        this.name = "SpecifierError";
        this.specifier = specifier;
    }
}

/** The default import path first, then the alias; both give one module per icon and target. */
export const SPECIFIER_PREFIXES = ["pen-icons/", "~pen-icons/"] as const;

const TARGETS = ["react", "react-native", "svg"] as const;
const COMPONENT_TARGETS: readonly ComponentTarget[] = ["react", "react-native"];

/** The package's own one-segment entry points (`pen-icons/<x>`), which are never ours to parse. */
const OWN_ENTRIES = [
    "node",
    "vite",
    "webpack",
    "rspack",
    "rollup",
    "esbuild",
    "bun",
    "metro",
    "next",
    "jest",
    "package.json",
];

const MAX_SIZE = 4096;
const SIZE = /^[1-9][0-9]{0,3}$/;

const FORMS =
    "expected pen-icons/<target>/<pack>/<name> or pen-icons/<react|react-native> (the barrel)";

/** Whether `rest` (the part after `pen-icons/`, before any `?`) is ours rather than one of the package's entries. */
function ownsPlain(rest: string): boolean {
    const segments = rest.split("/");
    const [first = ""] = segments;
    if (TARGETS.some((t) => t === first)) return true;
    if (segments.length >= 3) return true;
    return segments.length === 1 && !OWN_ENTRIES.includes(first);
}

/** The `svg` query's flags, each at most once: `url` or `raw`, and `size=<1–4096>`. */
function parseQuery(
    fail: (reason: string) => never,
    query: string,
): { url: boolean; size: number | undefined } {
    if (query === "") fail("the query is empty (allowed: url, raw, size=<1–4096>)");
    let url = false;
    let raw = false;
    let size: number | undefined;
    const seen = new Set<string>();
    for (const part of query.split("&")) {
        const eq = part.indexOf("=");
        const key = eq < 0 ? part : part.slice(0, eq);
        if (part === "") fail("the query has an empty part (allowed: url, raw, size=<1–4096>)");
        if (seen.has(key)) fail(`the query names ${key} twice`);
        seen.add(key);
        if (key === "url" || key === "raw") {
            if (eq >= 0) fail(`${key} takes no value`);
            if (key === "url") url = true;
            else raw = true;
        } else if (key === "size") {
            const value = part.slice(eq + 1);
            if (eq < 0 || !SIZE.test(value) || Number(value) > MAX_SIZE)
                fail(
                    `size must be an integer from 1 to ${MAX_SIZE}, written without leading zeros`,
                );
            size = Number(value);
        } else fail(`unknown query key ${JSON.stringify(key)} (allowed: url, raw, size=<1–4096>)`);
    }
    if (url && raw) fail("url and raw cannot be combined");
    return { url, size };
}

/**
 * The import a specifier names, when it is ours: anything under `~pen-icons/`; under `pen-icons/`, a target
 * (`react`, `react-native`, `svg`) alone or followed by `/`, anything with at least three segments, and one segment
 * that is not one of the package's own entry points. Anything else is undefined (not ours). Ours but malformed,
 * query included, throws a SpecifierError.
 */
export function parseSpecifier(spec: string): ParsedImport | undefined {
    const q = spec.indexOf("?");
    const base = q < 0 ? spec : spec.slice(0, q);
    let rest: string;
    if (base.startsWith("~pen-icons/")) rest = base.slice("~pen-icons/".length);
    else if (base.startsWith("pen-icons/") && ownsPlain(base.slice("pen-icons/".length)))
        rest = base.slice("pen-icons/".length);
    else return undefined;
    // typed explicitly, so a call narrows like a throw
    const fail: (reason: string) => never = (reason) => {
        throw new SpecifierError(spec, reason);
    };
    const segments = rest.split("/");
    const [target = "", pack = "", name = ""] = segments;
    if (!TARGETS.some((t) => t === target))
        fail(`unknown target ${JSON.stringify(target)} (allowed: ${TARGETS.join(", ")}); ${FORMS}`);
    if (segments.length === 1) {
        const barrel = COMPONENT_TARGETS.find((t) => t === target);
        if (barrel === undefined)
            fail("there is no svg barrel; import pen-icons/svg/<pack>/<name>");
        if (q >= 0) fail("queries apply only to svg icons");
        return { kind: "barrel", target: barrel };
    }
    if (segments.length !== 3) fail(FORMS);
    const packId = PACK_IDS.find((p) => p === pack);
    if (packId === undefined)
        fail(`unknown pack ${JSON.stringify(pack)} (allowed: ${PACK_IDS.join(", ")})`);
    if (!ICON_NAME.test(name))
        fail(
            `${JSON.stringify(name)} is not an icon name (letters, digits, "-" and "_", starting with a letter or digit)`,
        );
    const component = COMPONENT_TARGETS.find((t) => t === target);
    if (component !== undefined) {
        if (q >= 0) fail("queries apply only to svg icons");
        return { kind: "icon", target: component, pack: packId, name };
    }
    const { url, size } =
        q < 0 ? { url: false, size: undefined } : parseQuery(fail, spec.slice(q + 1));
    return { kind: "svg", pack: packId, name, url, size };
}

/** The canonical, prefix-free key of an import: `react/lucide/calendar`, `react`, `svg/lucide/calendar?size=16&url`. */
export function moduleKey(p: ParsedImport): string {
    if (p.kind === "barrel") return p.target;
    if (p.kind === "icon") return `${p.target}/${p.pack}/${p.name}`;
    const query = [...(p.size === undefined ? [] : [`size=${p.size}`]), ...(p.url ? ["url"] : [])];
    return `svg/${p.pack}/${p.name}${query.length === 0 ? "" : `?${query.join("&")}`}`;
}
