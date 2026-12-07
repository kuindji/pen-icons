// `pen-icons/metro`: `withPenIcons(metroConfig)`, a Metro resolver in front of the project's own that serves each
// Pen Icons import as a Metro virtual module, drawn synchronously by a worker thread (Node). Typed without Metro's
// types, which are an optional peer.

import { join, resolve } from "node:path";
import { generateOutcome } from "./plugin/generate-report.js";
import { moduleKey, type ParsedImport, parseSpecifier } from "./plugin/specifier.js";
import { generateSync, loadSync, type SyncOptions } from "./plugin/sync.js";

export interface PenIconsMetroOptions {
    /** A config file, relative to the project root; default: `pen-icons.config.ts` (or .js, .mjs, .json) there. */
    config?: string;
    /**
     * Mode B, once when the config is wrapped: `true` writes `out.dir` (`generate`), `"check"` writes nothing and
     * throws when anything differs (`generate --check`). Metro never writes the declaration file.
     */
    generate?: boolean | "check";
}

/** What `withPenIcons` reads and writes of Metro's resolution context (`metro-resolver`'s ResolutionContext). */
export interface MetroResolutionContext {
    readonly resolveRequest: MetroResolver;
}

/** Metro's `resolver.resolveRequest`; the resolution is Metro's `Resolution`. */
export type MetroResolver = (
    context: MetroResolutionContext,
    moduleName: string,
    platform: string | null,
) => unknown;

/** The part of a Metro config `withPenIcons` reads. */
export interface MetroConfigLike {
    projectRoot?: string;
    resolver?: { resolveRequest?: unknown; unstable_allowVirtualModules?: boolean };
}

/** The virtual path of an import's module: one per module key, below the project's `node_modules/pen-icons`. */
function virtualPath(root: string, parsed: ParsedImport): string {
    // an icon name never holds ".", so `calendar?size=16` becomes `calendar.size-16` without meeting another icon
    const key = moduleKey(parsed).replace("?", ".").replaceAll("&", ".").replaceAll("=", "-");
    return join(root, "node_modules", "pen-icons", ".virtual", `${key}.js`);
}

/** Runs mode B once; throws with `generate`'s messages. */
function runGenerate(opts: SyncOptions, mode: true | "check"): void {
    const check = mode === "check";
    const report = generateSync(opts, check, check ? "check" : "skip");
    for (const line of report.notes) console.warn(`Pen Icons: ${line}`);
    const outcome = generateOutcome(report, opts.root, check);
    if ("error" in outcome) throw new Error(outcome.error);
    console.log(outcome.line);
}

/**
 * The Metro config with Pen Icons' resolver in front of its own `resolver.resolveRequest` (or Metro's default) and
 * `resolver.unstable_allowVirtualModules` on. Every other request passes through unchanged.
 */
export function withPenIcons<T extends MetroConfigLike>(
    config: T,
    options: PenIconsMetroOptions = {},
): T {
    const root = resolve(config.projectRoot ?? process.cwd());
    const opts: SyncOptions = {
        root,
        ...(options.config === undefined ? {} : { config: options.config }),
    };
    if (options.generate === true || options.generate === "check")
        runGenerate(opts, options.generate);
    const own = config.resolver?.resolveRequest;
    const next = typeof own === "function" ? (own as MetroResolver) : undefined;
    const resolveRequest: MetroResolver = (context, moduleName, platform) => {
        // a malformed specifier of ours throws its SpecifierError, which Metro reports
        const parsed = parseSpecifier(moduleName);
        if (parsed === undefined)
            return (next ?? context.resolveRequest)(context, moduleName, platform);
        if (parsed.kind === "svg" && parsed.url)
            throw new Error(
                `${moduleName}: Metro has no URL for an SVG file; import the markup (pen-icons/svg/${parsed.pack}/${parsed.name}) or a component (pen-icons/react-native/${parsed.pack}/${parsed.name}) instead`,
            );
        const result = loadSync(opts, moduleName, parsed, "esm");
        if (!result.ok) throw new Error(result.error);
        if (!("code" in result)) throw new Error(`${moduleName}: no module was served`);
        return {
            type: "virtualModule",
            virtualPath: virtualPath(root, parsed),
            source: result.code,
        };
    };
    return {
        ...config,
        resolver: { ...config.resolver, unstable_allowVirtualModules: true, resolveRequest },
    };
}

export default withPenIcons;
