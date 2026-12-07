// The barrel's declaration file: `pen-icons/<target>` and `~pen-icons/<target>` with a named export per listed icon
// (core).

import type { ComponentTarget } from "../plugin/specifier.js";
import { barrelOrder, HEADER_TEXT } from "./targets.js";

/** The declaration file's first line. */
export const DECLARATION_HEADER = `// ${HEADER_TEXT}`;

/**
 * A script (no top-level import or export, so its `declare module` blocks declare rather than augment) declaring the
 * barrels of `targets`: each block imports `PenIcon` and `PenIconProps` from `pen-icons/types/<target>`, re-exports
 * `PenIconProps` and declares one `PenIcon` per icon, in the generated `index.ts`'s order. No targets: the header only.
 */
export function declarationFile(
    icons: readonly { pack: string; name: string }[],
    targets: readonly ComponentTarget[],
): string {
    const exports = barrelOrder(icons).map(
        ({ component }) => `    export const ${component}: PenIcon;\n`,
    );
    let text = `${DECLARATION_HEADER}\n`;
    for (const target of targets)
        for (const prefix of ["pen-icons", "~pen-icons"])
            text +=
                `\ndeclare module "${prefix}/${target}" {\n` +
                `    import type { PenIcon, PenIconProps } from "pen-icons/types/${target}";\n` +
                "    export type { PenIconProps };\n" +
                exports.join("") +
                "}\n";
    return text;
}
