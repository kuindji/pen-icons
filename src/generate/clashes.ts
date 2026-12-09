// Icons whose outputs cannot be written side by side: names that clash, or file names that are too long (core).

import type { Target } from "../config/schema.js";
import { findCollisions } from "./names.js";

/** The longest file name common volumes hold (ext4, APFS, NTFS: 255 bytes). */
export const MAX_NAME_BYTES = 255;

export interface ClashOptions {
    /** The output targets: file names are checked only for these; undefined checks none. */
    targets: readonly Target[] | undefined;
    /** The configured sizes: an SVG drawn for a size below the largest gets `<name>.<size>.svg`. */
    sizes: readonly number[] | undefined;
    /** Check component names even when `targets` has no component target. */
    components: boolean;
}

/**
 * Per icon (`<pack>/<name>`) among `wanted`: why its outputs cannot be written, as one message (each reason joined
 * with "; "): file names that differ only in case, component names that collide, file names that are too long.
 */
export function outputClashes(
    wanted: readonly { pack: string; name: string }[],
    o: ClashOptions,
): Map<string, string> {
    const { targets } = o;
    // names whose outputs would share a path on a case-insensitive volume, or share a component name
    const clashing = new Map<string, string[]>();
    const clash = (group: string[], why: string): void => {
        for (const member of group)
            clashing.set(member, [
                ...(clashing.get(member) ?? []),
                `${why} ${group.filter((g) => g !== member).join(", ")}`,
            ]);
    };
    const byFolded = new Map<string, string[]>();
    if (targets !== undefined)
        for (const w of wanted) {
            const key = `${w.pack}/${w.name}`;
            const folded = key.toLowerCase();
            byFolded.set(folded, [...(byFolded.get(folded) ?? []), key]);
        }
    for (const group of byFolded.values())
        if (group.length > 1) clash(group, "its file names collide (differing only in case) with");
    if (o.components || targets?.some((t) => t !== "svg"))
        for (const group of findCollisions(wanted))
            clash(group, "its component name collides with");
    // the longest file name an icon gets: `<name>.<size>.svg` for a size below the largest
    const suffixes: string[] = (targets ?? []).map((t) => (t === "svg" ? ".svg" : ".tsx"));
    if (targets?.includes("svg") === true && o.sizes !== undefined)
        suffixes.push(...o.sizes.slice(0, -1).map((size) => `.${size}.svg`));
    const byIcon = new Map<string, string>();
    for (const w of wanted) {
        const key = `${w.pack}/${w.name}`;
        const tooLong = suffixes.find(
            (suffix) => new TextEncoder().encode(w.name + suffix).length > MAX_NAME_BYTES,
        );
        if (tooLong !== undefined)
            clashing.set(key, [
                ...(clashing.get(key) ?? []),
                `its file name ${w.name}${tooLong} is longer than ${MAX_NAME_BYTES} bytes`,
            ]);
        const clashes = clashing.get(key);
        if (clashes !== undefined) byIcon.set(key, clashes.join("; "));
    }
    return byIcon;
}
