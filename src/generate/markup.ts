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
    ["ellipse", "Ellipse"],
    ["rect", "Rect"],
    ["clipPath", "ClipPath"],
    ["mask", "Mask"],
]);

const ATTR_NAME = /^[a-z][A-Za-z]*(-[a-z]+)*$/;
/** The one data attribute styles emit: an animated part's tag. */
const ANIM_TAG = "data-pi-anim";

const camel = (name: string): string =>
    name.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());

/** Text safe inside a template literal. */
const templateText = (s: string): string => s.replace(/[\\`$]/g, (c) => `\\${c}`);

/** A JSX attribute value: a plain string when it needs no escaping, else a string expression. */
const stringValue = (v: string): string =>
    /^[^"&{}<>\\]*$/.test(v) ? `"${v}"` : `{${JSON.stringify(v)}}`;

/** A prop's value: a string, a JavaScript expression, or a template literal of text and expressions. */
export type JsxValue =
    | { kind: "string"; value: string }
    | { kind: "code"; code: string }
    | { kind: "template"; parts: readonly (string | { code: string })[] };

export type JsxProp = { name: string; value: JsxValue } | { spread: string };

/**
 * A component's markup as a tree, printed as JSX (the `.tsx` targets) or as `react/jsx-runtime` calls (the served
 * modules) from the same description.
 */
export type JsxNode =
    /** `component`: the tag is a component in scope (`Path`), not an intrinsic element (`"path"`). */
    | { kind: "element"; tag: string; component: boolean; props: JsxProp[]; children: JsxNode[] }
    | { kind: "fragment"; children: JsxNode[] }
    /** A JavaScript expression as a child: `{title}`. */
    | { kind: "code"; code: string }
    | { kind: "cond"; test: string; then: JsxNode; else: JsxNode };

const templateLiteral = (parts: readonly (string | { code: string })[]): string =>
    `\`${parts.map((p) => (typeof p === "string" ? templateText(p) : `\${${p.code}}`)).join("")}\``;

export function printJsxProp(p: JsxProp): string {
    if ("spread" in p) return `{...${p.spread}}`;
    const v = p.value;
    const value =
        v.kind === "string"
            ? stringValue(v.value)
            : v.kind === "code"
              ? `{${v.code}}`
              : `{${templateLiteral(v.parts)}}`;
    return `${p.name}=${value}`;
}

/** The JSX for a node: compact, no whitespace between elements. */
export function printJsx(n: JsxNode): string {
    if (n.kind === "code") return `{${n.code}}`;
    if (n.kind === "cond")
        return `{${n.test} ? ${printJsxValue(n.then)} : ${printJsxValue(n.else)}}`;
    const children = n.children.map(printJsx).join("");
    if (n.kind === "fragment") return `<>${children}</>`;
    const open = `<${n.tag}${n.props.map((p) => ` ${printJsxProp(p)}`).join("")}`;
    return n.children.length === 0 ? `${open}/>` : `${open}>${children}</${n.tag}>`;
}

/** A node in expression position: a code node is its code, anything else its JSX. */
export const printJsxValue = (n: JsxNode): string => (n.kind === "code" ? n.code : printJsx(n));

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/** What a printed module needs from `react/jsx-runtime`. */
export interface RuntimeUse {
    jsx: boolean;
    jsxs: boolean;
    Fragment: boolean;
}

/**
 * The node as `react/jsx-runtime` calls, as a JSX compiler emits them: `jsx` for one child or none, `jsxs` for a
 * static list, props in order with spreads in place and `children` last. Marks what it uses in `use`.
 */
export function printJs(n: JsxNode, use: RuntimeUse): string {
    if (n.kind === "code") return n.code;
    if (n.kind === "cond") return `(${n.test} ? ${printJs(n.then, use)} : ${printJs(n.else, use)})`;
    const tag = n.kind === "fragment" ? "Fragment" : n.component ? n.tag : JSON.stringify(n.tag);
    if (n.kind === "fragment") use.Fragment = true;
    const entries: string[] = [];
    for (const p of n.kind === "element" ? n.props : []) {
        if ("spread" in p) {
            entries.push(`...${p.spread}`);
            continue;
        }
        const key = IDENTIFIER.test(p.name) ? p.name : JSON.stringify(p.name);
        const v = p.value;
        entries.push(
            `${key}: ${v.kind === "string" ? JSON.stringify(v.value) : v.kind === "code" ? v.code : templateLiteral(v.parts)}`,
        );
    }
    const children = n.children.map((c) => printJs(c, use));
    if (children.length === 1) entries.push(`children: ${children[0]}`);
    else if (children.length > 1) entries.push(`children: [${children.join(", ")}]`);
    const fn = children.length > 1 ? "jsxs" : "jsx";
    use[fn] = true;
    return `${fn}(${tag}, {${entries.length === 0 ? "" : ` ${entries.join(", ")} `}})`;
}

export interface MarkupTree {
    nodes: JsxNode[];
    /** The element names used, sorted (react-native-svg component names in `react-native` mode). */
    elements: string[];
    /** Whether the tree refers to the id variable. */
    usesIdVar: boolean;
}

/** `body` as a tree, and the elements it uses. Throws on any element or attribute a style does not emit. */
export function markupTree(body: string, opts: JsxOptions): MarkupTree {
    const root = parseSvg(`<svg>${body}</svg>`);
    const prefix = opts.idPrefix;
    let usesIdVar = false;
    const runtime = (rest: string): (string | { code: string })[] => {
        usesIdVar = true;
        return rest === "" ? [{ code: opts.idVar }] : [{ code: opts.idVar }, rest];
    };
    // a value with prefixed references, as a template literal; undefined when it has none
    const withRefs = (v: string): JsxValue | undefined => {
        const re = /url\(#([^)]*)\)/g;
        const parts: (string | { code: string })[] = [];
        let last = 0;
        let found = false;
        for (let m = re.exec(v); m !== null; m = re.exec(v)) {
            const id = m[1] ?? "";
            if (id !== prefix && !id.startsWith(`${prefix}-`)) continue;
            found = true;
            parts.push(`${v.slice(last, m.index)}url(#`, ...runtime(id.slice(prefix.length)), ")");
            last = m.index + m[0].length;
        }
        parts.push(v.slice(last));
        return found ? { kind: "template", parts: joinText(parts) } : undefined;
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
    const element = (n: SvgNode): JsxNode => {
        const rn = ELEMENTS.get(n.name);
        if (rn === undefined) throw new Error(`markupToJsx: unexpected element <${n.name}>`);
        const tag = opts.mode === "react-native" ? rn : n.name;
        used.add(tag);
        const props: JsxProp[] = [];
        for (const [name, value] of Object.entries(n.attrs)) {
            // the animation's part tag: kebab case in React (a data attribute), nothing in React Native
            if (name === ANIM_TAG) {
                if (opts.mode === "react") props.push({ name, value: { kind: "string", value } });
                continue;
            }
            // an animated part that starts hidden (HIDDEN): an object in React; React Native keeps `opacity` only
            if (name === "style" && value === "opacity:0" && n.attrs[ANIM_TAG] !== undefined) {
                if (opts.mode === "react")
                    props.push({ name, value: { kind: "code", code: "{ opacity: 0 }" } });
                continue;
            }
            if (
                !ATTR_NAME.test(name) ||
                name === "style" ||
                name === "class" ||
                name.startsWith("data-")
            )
                throw new Error(`markupToJsx: unexpected attribute "${name}" on <${n.name}>`);
            let v: JsxValue | undefined;
            if (name === "id" && (value === prefix || value.startsWith(`${prefix}-`)))
                v = { kind: "template", parts: runtime(value.slice(prefix.length)) };
            else v = withRefs(value);
            props.push({ name: camel(name), value: v ?? { kind: "string", value } });
        }
        const clip = /^url\(#([^)]*)\)$/.exec(n.attrs["clip-path"] ?? "");
        const rule = clip === null ? undefined : clipRules.get(clip[1] ?? "");
        if (rule !== undefined && n.attrs["clip-rule"] === undefined)
            props.push({ name: "clipRule", value: { kind: "string", value: rule } });
        return {
            kind: "element",
            tag,
            component: opts.mode === "react-native",
            props,
            children: n.children.map(element),
        };
    };
    const nodes = root.children.map(element);
    return { nodes, elements: [...used].sort(), usesIdVar };
}

/** Adjacent text parts merged, empty ones dropped. */
function joinText(parts: (string | { code: string })[]): (string | { code: string })[] {
    const out: (string | { code: string })[] = [];
    for (const p of parts) {
        const last = out[out.length - 1];
        if (typeof p === "string" && typeof last === "string") out[out.length - 1] = last + p;
        else if (p !== "") out.push(p);
    }
    return out;
}

/** `body` as JSX (see markupTree). */
export function markupToJsx(body: string, opts: JsxOptions): string {
    return markupTree(body, opts).nodes.map(printJsx).join("");
}
