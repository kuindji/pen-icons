// The cases every test project renders: one list, written as an ES module or as CommonJS (plain JS, no JSX).

export type CaseFormat = "esm" | "cjs";

export interface CaseOptions {
    /** Only what hosts serving listed icons without queries can import (`bun test`, Next on Turbopack). */
    listedOnly?: boolean;
    /** Export the imported components and strings by case key instead of `results()` (hosts that render). */
    raw?: boolean;
    target?: "react" | "react-native";
    /** Include the `?url` case (default true; Metro has none). */
    url?: boolean;
}

/** The keys `results()` returns for a case set. */
export const CASE_KEYS = {
    full: [
        "calendar",
        "calendar16",
        "calendarAnimated",
        "ring",
        "heart",
        "sameModule",
        "svg",
        "svg16",
        "url",
    ],
    listed: ["calendar", "calendar16", "calendarAnimated", "ring", "heart", "sameModule", "svg"],
} as const;

/** The source of `cases.mjs` / `cases.cjs`. */
export function casesModule(format: CaseFormat, opts: CaseOptions = {}): string {
    const target = opts.target ?? "react";
    const listedOnly = opts.listedOnly ?? false;
    const url = (opts.url ?? true) && !listedOnly;
    const raw = opts.raw ?? false;
    const imports: [string, string][] = [
        ["Cal", `pen-icons/${target}/lucide/calendar`],
        ["CalTilde", `~pen-icons/${target}/lucide/calendar`],
        ["Ring", `pen-icons/${target}/custom/ring`],
        ["svg", "pen-icons/svg/lucide/calendar"],
    ];
    if (!listedOnly) imports.push(["svg16", "pen-icons/svg/lucide/calendar?size=16"]);
    if (url) imports.push(["url", "pen-icons/svg/lucide/calendar?url"]);
    const named: [string, string, string][] = [
        ["LucideCalendar", "BarrelCal", `pen-icons/${target}`],
        ["TablerFilledHeart", "TablerFilledHeart", `pen-icons/${target}`],
        ["LucideCalendar", "TildeBarrelCal", `~pen-icons/${target}`],
    ];
    const lines: string[] = [];
    if (format === "esm") {
        for (const [local, from] of imports)
            lines.push(`import ${local} from ${JSON.stringify(from)};`);
        const byModule = new Map<string, string[]>();
        for (const [exported, local, from] of named)
            byModule.set(from, [
                ...(byModule.get(from) ?? []),
                exported === local ? exported : `${exported} as ${local}`,
            ]);
        for (const [from, names] of byModule)
            lines.push(`import { ${names.join(", ")} } from ${JSON.stringify(from)};`);
        if (!raw) {
            lines.push('import { createElement } from "react";');
            lines.push('import { renderToStaticMarkup } from "react-dom/server";');
        }
    } else {
        lines.push('"use strict";');
        for (const [local, from] of imports)
            lines.push(`const ${local} = require(${JSON.stringify(from)}).default;`);
        for (const [exported, local, from] of named)
            lines.push(`const ${local} = require(${JSON.stringify(from)}).${exported};`);
        if (!raw) {
            lines.push('const { createElement } = require("react");');
            lines.push('const { renderToStaticMarkup } = require("react-dom/server");');
        }
    }
    const same = "Cal === CalTilde && Cal === BarrelCal && Cal === TildeBarrelCal";
    // an identifier is exported by name in esm (`export const svg = svg` would redeclare the import)
    const exportName = (name: string, value: string): string =>
        format === "esm"
            ? /^[A-Za-z_$][\w$]*$/.test(value)
                ? `export { ${value} as ${name} };`
                : `export const ${name} = ${value};`
            : `exports.${name} = ${value};`;
    if (raw) {
        lines.push(exportName("calendar", "Cal"));
        lines.push(exportName("calendar16", "Cal"));
        lines.push(exportName("calendarAnimated", "Cal"));
        lines.push(exportName("ring", "Ring"));
        lines.push(exportName("heart", "TablerFilledHeart"));
        lines.push(exportName("sameModule", same));
        lines.push(exportName("svg", "svg"));
        if (!listedOnly) lines.push(exportName("svg16", "svg16"));
        if (url) lines.push(exportName("url", "url"));
        return `${lines.join("\n")}\n`;
    }
    const render = (expr: string): string => `renderToStaticMarkup(${expr})`;
    const entries = [
        `calendar: ${render("createElement(Cal)")}`,
        `calendar16: ${render("createElement(Cal, { size: 16 })")}`,
        `calendarAnimated: ${render("createElement(Cal, { animate: true })")}`,
        `ring: ${render("createElement(Ring)")}`,
        `heart: ${render("createElement(TablerFilledHeart)")}`,
        `sameModule: ${same}`,
        "svg",
        ...(listedOnly ? [] : ["svg16"]),
        ...(url ? ["url"] : []),
    ];
    const body = `{\n    return {\n${entries.map((e) => `        ${e},`).join("\n")}\n    };\n}`;
    lines.push(
        format === "esm"
            ? `export function results() ${body}`
            : `function results() ${body}\nexports.results = results;`,
    );
    return `${lines.join("\n")}\n`;
}
