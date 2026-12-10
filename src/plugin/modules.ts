// The JavaScript modules the bundler plugins serve for an import: a component, an svg string or URL, a barrel (core).

import { type DrawnIcon, drawingDocument, pickDrawing } from "../draw.js";
import { printJs, type RuntimeUse } from "../generate/markup.js";
import { NOTICE_ASSET } from "../generate/outputs.js";
import { barrelOrder, describeComponent, drawingsNode } from "../generate/targets.js";
import type { PackId } from "../packs/ids.js";
import type { ComponentTarget } from "./specifier.js";

export type ModuleFormat = "esm" | "cjs";

/** Where a pack's icons come from: its npm package, the installed version and its licence. */
export interface PackOrigin {
    npm: string;
    version: string;
    spdx: string;
}

const SITE = "https://pen-icons.bearingkind.com";

/** Text that cannot end a block comment. */
const commentSafe = (s: string): string => s.replaceAll("*/", "* /");

/** The licence comment every served module starts with (`/*!`, which minifiers keep); `origin` is null for custom. */
export function licenceComment(pack: PackId, origin: PackOrigin | null): string {
    if (origin === null) return `/*! custom icon, drawn by Pen Icons ${SITE} */`;
    const source = commentSafe(`${pack} icon via ${origin.npm}@${origin.version} (${origin.spdx})`);
    return `/*! ${source}, drawn by Pen Icons ${SITE}. Licence: ${NOTICE_ASSET} */`;
}

/** The first line of a barrel module. */
export const BARREL_COMMENT = `/*! icons drawn by Pen Icons ${SITE}. Licence: ${NOTICE_ASSET} */`;

/** The licence and, in `cjs`, the lines that mark the exports as an ES module's. */
function preamble(licence: string, format: ModuleFormat): string {
    return format === "esm"
        ? `${licence}\n`
        : `${licence}\n"use strict";\nObject.defineProperty(exports, "__esModule", { value: true });\n`;
}

const exportDefault = (expression: string, format: ModuleFormat): string =>
    format === "esm" ? `export default ${expression};\n` : `exports.default = ${expression};\n`;

/** `import { a, b } from "m";` in esm, `const { a, b } = require("m");` in cjs. */
const importNamed = (names: readonly string[], from: string, format: ModuleFormat): string =>
    names.length === 0
        ? ""
        : format === "esm"
          ? `import { ${names.join(", ")} } from ${JSON.stringify(from)};\n`
          : `const { ${names.join(", ")} } = require(${JSON.stringify(from)});\n`;

/**
 * The component `generate` writes for this icon and target, as JavaScript: the same description printed as
 * `react/jsx-runtime` calls instead of JSX. The component (named as in the barrel) is the default export only.
 */
export function iconModule(
    icon: DrawnIcon,
    target: ComponentTarget,
    opts: { format: ModuleFormat; licence: string },
): string {
    const c = describeComponent(icon, target);
    const use: RuntimeUse = { jsx: false, jsxs: false, Fragment: false };
    const root = printJs(
        {
            kind: "element",
            tag: c.root.tag,
            component: c.root.component,
            props: c.root.props,
            children: [...c.lead, drawingsNode(c)],
        },
        use,
    );
    const { format } = opts;
    const runtime = (["Fragment", "jsx", "jsxs"] as const).filter((k) => use[k]);
    let imports = importNamed(runtime, "react/jsx-runtime", format);
    if (c.idLine !== undefined) imports += importNamed(["useId"], "react", format);
    if (c.mode === "react-native") {
        if (format === "esm")
            imports += `import Svg${c.elements.length === 0 ? "" : `, { ${c.elements.join(", ")} }`} from "react-native-svg";\n`;
        else
            // a default import, as TypeScript and Babel compile it
            imports +=
                'const reactNativeSvg = require("react-native-svg");\n' +
                "const Svg = reactNativeSvg && reactNativeSvg.__esModule ? reactNativeSvg.default : reactNativeSvg;\n" +
                (c.elements.length === 0
                    ? ""
                    : `const { ${c.elements.join(", ")} } = reactNativeSvg;\n`);
    }
    return `${preamble(opts.licence, format)}${imports}
function ${c.name}(${c.params}) {
${c.idLine === undefined ? "" : `${c.idLine}\n`}    return ${root};
}

${exportDefault(c.name, format)}`;
}

/** The markup of the drawing `pickDrawing` picks for `size`, or of the largest drawing (as `svg/<pack>/<name>.svg`). */
export function markupFor(icon: DrawnIcon, size: number | undefined): string {
    // no drawing is made for an infinite size, so pickDrawing falls back to the largest
    return drawingDocument(icon, pickDrawing(icon, size ?? Number.POSITIVE_INFINITY));
}

/** A module whose default export is the markup string. */
export function svgModule(markup: string, opts: { format: ModuleFormat; licence: string }): string {
    return preamble(opts.licence, opts.format) + exportDefault(JSON.stringify(markup), opts.format);
}

/** The bytes of a `?url` asset: the licence as an XML comment, then the markup. */
export function svgAsset(markup: string, licence: string): string {
    let text = licence.replace(/^\/\*! /, "").replace(/ \*\/$/, "");
    // an XML comment holds no "--" and does not end with "-"
    while (text.includes("--")) text = text.replaceAll("--", "- -");
    if (text.endsWith("-")) text += " ";
    return `<!-- ${text} -->\n${markup}\n`;
}

/** A module whose default export is `urlExpression`, a JavaScript expression the adapter builds (a string). */
export function urlModule(urlExpression: string, licence: string, format: ModuleFormat): string {
    return preamble(licence, format) + exportDefault(urlExpression, format);
}

/**
 * The barrel: each icon's per-icon module re-exported as its component name, in the generated `index.ts`'s order.
 * It imports `pen-icons/<target>/<pack>/<name>`, so the bundler shares the per-icon module whichever prefix
 * imported the barrel. In `cjs` each export is a getter that loads its icon when first read. A component named in
 * `broken` (with its message) is exported once as a component that throws that message when rendered, never at
 * module evaluation, so the barrel's other names still import (Next's dev server under Turbopack).
 */
export function barrelModule(
    target: ComponentTarget,
    icons: readonly { pack: string; name: string }[],
    format: ModuleFormat,
    broken: ReadonlyMap<string, string> = new Map(),
): string {
    const done = new Set<string>();
    const lines = barrelOrder(icons).map(({ icon, component }) => {
        const message = broken.get(component);
        if (message !== undefined) {
            if (done.has(component)) return "";
            done.add(component);
            const thrower = `function ${component}() {\n    throw new Error(${JSON.stringify(message)});\n}\n`;
            return format === "esm"
                ? `export ${thrower}`
                : `${thrower}exports.${component} = ${component};\n`;
        }
        const from = JSON.stringify(`pen-icons/${target}/${icon.pack}/${icon.name}`);
        return format === "esm"
            ? `export { default as ${component} } from ${from};\n`
            : `Object.defineProperty(exports, ${JSON.stringify(component)}, { enumerable: true, get: () => require(${from}).default });\n`;
    });
    return preamble(BARREL_COMMENT, format) + lines.join("");
}
