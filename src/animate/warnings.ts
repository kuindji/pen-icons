// One line per drawing whose animation was dropped for the markup budget (core: generate and the page share it).

import type { DrawnIcon } from "../draw.js";

/** `<pack>/<name> at <size> px: <reason>` (no size for an unsized drawing), in drawing order. */
export function animationWarnings(icon: DrawnIcon): string[] {
    return icon.drawings.flatMap((d) =>
        d.animationDropped === undefined
            ? []
            : [
                  `${icon.pack}/${icon.name}${d.size === undefined ? "" : ` at ${d.size} px`}: ${d.animationDropped}`,
              ],
    );
}
