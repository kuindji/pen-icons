// A style's SVG body markup as JSX for React and React Native components (core).

import { parseSvg, type SvgNode } from "../svg/xml.js";

export type JsxMode = "react" | "react-native";

export interface JsxOptions {
    mode: JsxMode;
    /** Ids starting with this prefix (and `url(#…)` references to them) take the runtime prefix instead. */
    idPrefix: string;
    /** The variable holding the runtime prefix. */
    idVar: string;
}

/** The elements styles emit, with their react-native-svg component names. */
const ELEMENTS: ReadonlyMap<string, string> = new Map([
    ["defs", "Defs"],
    ["g", "G"],
    ["path", "Path"],
    ["circle", "Circle"],
    ["rect", "Rect"],
    ["clipPath", "ClipPath"],
    ["mask", "Mask"],
]);

const ATTR_NAME = /^[a-z][A-Za-z]*(-[a-z]+)*$/;

const camel = (name: string): string =>
    name.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());

/** Text safe inside a template literal. */
const templateText = (s: string): string => s.replace(/[\\`$]/g, (c) => `\\${c}`);

/** A JSX attribute value: a plain string when it needs no escaping, else a string expression. */
const stringValue = (v: string): string =>
    /^[^"&{}<>\\]*$/.test(v) ? `"${v}"` : `{${JSON.stringify(v)}}`;

export interface JsxResult {
    jsx: string;
    /** The JSX element names used, sorted (react-native-svg component names in `react-native` mode). */
    elements: string[];
    /** Whether the JSX refers to the id variable. */
    usesIdVar: boolean;
}

/** `body` as JSX, and the elements it uses. Throws on any element or attribute a style does not emit. */
export function convertMarkup(body: string, opts: JsxOptions): JsxResult {
    const root = parseSvg(`<svg>${body}</svg>`);
    const prefix = opts.idPrefix;
    let usesIdVar = false;
    const runtime = (rest: string): string => {
        usesIdVar = true;
        return `\${${opts.idVar}}${templateText(rest)}`;
    };
    // a value with prefixed references, as a template literal; undefined when it has none
    const withRefs = (v: string): string | undefined => {
        const re = /url\(#([^)]*)\)/g;
        let out = "";
        let last = 0;
        let found = false;
        for (let m = re.exec(v); m !== null; m = re.exec(v)) {
            const id = m[1] ?? "";
            if (id !== prefix && !id.startsWith(`${prefix}-`)) continue;
            found = true;
            out += `${templateText(v.slice(last, m.index))}url(#${runtime(id.slice(prefix.length))})`;
            last = m.index + m[0].length;
        }
        return found ? `{\`${out}${templateText(v.slice(last))}\`}` : undefined;
    };
    // react-native-svg reads the clip rule on the element that references the clip path
    const clipRules = new Map<string, string>();
    const collect = (n: SvgNode): void => {
        if (n.name === "clipPath" && n.attrs.id !== undefined) {
            const rule = n.children.find((c) => c.attrs["clip-rule"] !== undefined)?.attrs[
                "clip-rule"
            ];
            if (rule !== undefined) clipRules.set(n.attrs.id, rule);
        }
        n.children.forEach(collect);
    };
    if (opts.mode === "react-native") collect(root);
    const used = new Set<string>();
    const element = (n: SvgNode): string => {
        const rn = ELEMENTS.get(n.name);
        if (rn === undefined) throw new Error(`markupToJsx: unexpected element <${n.name}>`);
        const tag = opts.mode === "react-native" ? rn : n.name;
        used.add(tag);
        const attrs: string[] = [];
        for (const [name, value] of Object.entries(n.attrs)) {
            if (!ATTR_NAME.test(name) || name === "style" || name === "class")
                throw new Error(`markupToJsx: unexpected attribute "${name}" on <${n.name}>`);
            let expr: string | undefined;
            if (name === "id" && (value === prefix || value.startsWith(`${prefix}-`)))
                expr = `{\`${runtime(value.slice(prefix.length))}\`}`;
            else expr = withRefs(value);
            attrs.push(`${camel(name)}=${expr ?? stringValue(value)}`);
        }
        const clip = /^url\(#([^)]*)\)$/.exec(n.attrs["clip-path"] ?? "");
        const rule = clip === null ? undefined : clipRules.get(clip[1] ?? "");
        if (rule !== undefined && n.attrs["clip-rule"] === undefined)
            attrs.push(`clipRule=${stringValue(rule)}`);
        const open = `<${tag}${attrs.map((a) => ` ${a}`).join("")}`;
        if (n.children.length === 0) return `${open}/>`;
        return `${open}>${n.children.map(element).join("")}</${tag}>`;
    };
    const jsx = root.children.map(element).join("");
    return { jsx, elements: [...used].sort(), usesIdVar };
}

/** `body` as JSX (see convertMarkup). */
export function markupToJsx(body: string, opts: JsxOptions): string {
    return convertMarkup(body, opts).jsx;
}
