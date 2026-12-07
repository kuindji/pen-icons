// An SVG document as shapes in the 24-unit box: each drawable element's subpaths, with its paint resolved.

import type { P } from "../geom/types.js";
import { SvgError } from "./errors.js";
import { NUMBER_SOURCE, numberList } from "./number.js";
import { flattenPath, type Subpath } from "./path.js";
import {
    IDENTITY,
    type Matrix,
    applyMatrix,
    compose,
    matrixScale,
    parseTransform,
} from "./transform.js";
import { parseSvg, type SvgNode } from "./xml.js";

export interface Paint {
    stroke: boolean;
    fill: boolean;
    /** In 24-box units. */
    strokeWidth: number;
    fillRule: "nonzero" | "evenodd";
    lineCap: "butt" | "round" | "square";
}

export interface SourceShape {
    /** `<tag>#<n>`: n counts every element below the root, depth first, skipped ones included. */
    element: string;
    subpaths: Subpath[];
    paint: Paint;
    /** For a `circle` element drawn without skew or unequal scale: its centre and radius in the box. */
    circle?: { cx: number; cy: number; r: number };
}

const LENGTH = new RegExp(`^(${NUMBER_SOURCE})(px|%)?$`);
const SIZE = new RegExp(`^(${NUMBER_SOURCE})(px)?$`);
const OPACITY = new RegExp(`^(${NUMBER_SOURCE})(%?)$`);

const BOX = 24;
const MIN_COORD = -48;
const MAX_COORD = 72;
/** A stroke wider than this (box units, twice the box) is a mistake; it would overflow the styles' widths. */
const MAX_STROKE_WIDTH = 48;
const MAX_POINTS = 20_000;

const SHAPES = new Set(["path", "circle", "ellipse", "rect", "line", "polyline", "polygon"]);
const SKIPPED = new Set(["title", "desc", "metadata"]);
/** Properties that would clip, mask, filter or add markers; any value but `none` is refused. */
const REFUSED = [
    "clip-path",
    "mask",
    "filter",
    "marker",
    "marker-start",
    "marker-mid",
    "marker-end",
];
/** CSS that would move the glyph, which only the `transform` attribute may do here (`offset-*` too, by prefix). */
const REFUSED_IN_STYLE = [
    "transform",
    "transform-origin",
    "transform-box",
    "translate",
    "rotate",
    "scale",
];
/** CSS geometry properties (SVG 2), refused on shapes: geometry is read from attributes only. */
const GEOMETRY_IN_STYLE = ["d", "x", "y", "cx", "cy", "r", "rx", "ry", "width", "height"];

/** The source viewport: lengths given in percent resolve against it. */
interface Viewport {
    w: number;
    h: number;
    /** `sqrt((w² + h²) / 2)`. */
    diag: number;
}

/** Inherited properties, resolved. */
interface Inherited {
    fill: boolean;
    stroke: boolean;
    /** In source units, before any transform. */
    strokeWidth: number;
    fillRule: Paint["fillRule"];
    lineCap: Paint["lineCap"];
    visible: boolean;
    fillOpacity: number;
    strokeOpacity: number;
    dashed: boolean;
}

const INITIAL: Inherited = {
    fill: true,
    stroke: false,
    strokeWidth: 1,
    fillRule: "nonzero",
    lineCap: "butt",
    visible: true,
    fillOpacity: 1,
    strokeOpacity: 1,
    dashed: false,
};

interface Context {
    inherited: Inherited;
    matrix: Matrix;
    /** This element's own `opacity`, for a child's `inherit`. */
    opacity: number;
}

/** An element's properties: inline `style` declarations over presentation attributes. */
class Props {
    private readonly style = new Map<string, string>();
    private readonly important = new Set<string>();

    constructor(
        readonly node: SvgNode,
        readonly element: string,
    ) {
        const css = (node.attrs.style ?? "").replace(/\/\*[\s\S]*?\*\//g, "");
        for (const decl of declarations(css)) {
            const colon = decl.indexOf(":");
            if (colon < 0) continue;
            const name = decl.slice(0, colon).trim().toLowerCase();
            if (!name) continue;
            if (name.includes("\\")) throw this.refuse(`escaped property name "${name}" in style`);
            const raw = decl.slice(colon + 1);
            const important = /!\s*important\s*$/i.test(raw);
            // the last declaration wins, except over an earlier !important one
            if (this.important.has(name) && !important) continue;
            if (important) this.important.add(name);
            this.style.set(name, raw.replace(/!\s*important\s*$/i, "").trim());
        }
    }

    styleNames(): Iterable<string> {
        return this.style.keys();
    }

    get(name: string): string | undefined {
        return (this.style.get(name) ?? this.node.attrs[name])?.trim();
    }

    refuse(why: string): SvgError {
        return new SvgError("unsupported-attribute", why, this.element);
    }

    /**
     * A property's value under the CSS-wide keywords: `inherit` takes `parent`, `unset` takes `parent` for an
     * inherited property and `initial` otherwise, `initial` takes `initial`; anything else goes through `parse`.
     */
    resolve<T>(
        name: string,
        parent: T,
        initial: T,
        inherited: boolean,
        parse: (v: string, lower: string) => T,
    ): T {
        const v = this.get(name);
        if (v === undefined) return inherited ? parent : initial;
        const lower = v.toLowerCase();
        if (lower === "inherit") return parent;
        if (lower === "unset") return inherited ? parent : initial;
        if (lower === "initial") return initial;
        return parse(v, lower);
    }
}

/** A declaration list split at top-level semicolons: not inside quotes or parentheses (`url(data:…;base64,…)`). */
function declarations(css: string): string[] {
    const out: string[] = [];
    let start = 0,
        quote = "",
        parens = 0;
    for (let i = 0; i < css.length; i++) {
        const c = css.charAt(i);
        if (c === "\\") i++;
        else if (quote) {
            if (c === quote) quote = "";
        } else if (c === '"' || c === "'") quote = c;
        else if (c === "(") parens++;
        else if (c === ")") parens = Math.max(0, parens - 1);
        else if (c === ";" && parens === 0) {
            out.push(css.slice(start, i));
            start = i + 1;
        }
    }
    out.push(css.slice(start));
    return out;
}

/** True when the colour is fully transparent: `transparent`, `#rgba`/`#rrggbbaa` with alpha 0, or a colour function with alpha 0. */
function isTransparent(lower: string): boolean {
    if (lower === "transparent") return true;
    const hex = /^#([0-9a-f]{4}|[0-9a-f]{8})$/.exec(lower);
    if (hex) return /^0+$/.test(hex[1]?.slice(hex[1].length === 4 ? 3 : 6) ?? "");
    const fn = /^[a-z-]+\((.*)\)$/s.exec(lower);
    if (!fn) return false;
    const inner = fn[1] ?? "";
    const slash = inner.lastIndexOf("/");
    const parts = inner.split(",");
    const alpha = slash >= 0 ? inner.slice(slash + 1) : parts.length === 4 ? parts[3] : undefined;
    return alpha !== undefined && parseFloat(alpha) <= 0; // CSS clamps a negative alpha to 0
}

function parsePaint(props: Props, name: string): (v: string, lower: string) => boolean {
    return (_v, lower) => {
        if (lower.includes("url(")) throw props.refuse(`${name} "${lower}" is not supported`);
        return lower !== "none" && !isTransparent(lower);
    };
}

function parseOpacity(props: Props, name: string): (v: string) => number {
    return (v) => {
        const m = OPACITY.exec(v);
        if (!m) throw props.refuse(`${name} "${v}" is not a number`);
        const n = Number(m[1]) / (m[2] ? 100 : 1);
        return Math.min(1, Math.max(0, n));
    };
}

function parseKeyword<T extends string>(
    props: Props,
    name: string,
    allowed: readonly T[],
): (v: string, lower: string) => T {
    return (_v, lower) => {
        const hit = allowed.find((a) => a === lower);
        if (hit === undefined) throw props.refuse(`${name} "${lower}" is not supported`);
        return hit;
    };
}

type Axis = "x" | "y" | "diag";

/** A length in source units: a number, optionally `px`, or a percentage of the viewport along `axis`. */
function length(
    props: Props,
    name: string,
    v: string,
    axis: Axis,
    vp: Viewport,
    signed: boolean,
): number {
    const m = LENGTH.exec(v);
    if (!m) throw props.refuse(`${name} "${v}": only plain numbers, px and % are supported`);
    let n = Number(m[1]);
    if (m[2] === "%") n = (n / 100) * (axis === "x" ? vp.w : axis === "y" ? vp.h : vp.diag);
    if (!signed && n < 0) throw props.refuse(`${name} "${v}" is negative`);
    if (!Number.isFinite(n))
        throw new SvgError("out-of-range", `${name} "${v}" is out of range`, props.element);
    return n;
}

function attrLength(
    props: Props,
    name: string,
    axis: Axis,
    vp: Viewport,
    signed: boolean,
): number | undefined {
    const v = props.node.attrs[name]?.trim();
    if (v === undefined || v === "" || v === "auto") return undefined;
    return length(props, name, v, axis, vp, signed);
}

/** A non-empty dash list of zeros only (each a complete number, optionally px or %): a solid stroke. */
function isZeroDashes(lower: string): boolean {
    const tokens = lower.split(/[\s,]+/).filter((t) => t !== "");
    return (
        tokens.length > 0 &&
        tokens.every((t) => {
            const m = LENGTH.exec(t);
            return m !== null && Number(m[1]) === 0;
        })
    );
}

function resolveInherited(props: Props, parent: Inherited, vp: Viewport): Inherited {
    return {
        fill: props.resolve("fill", parent.fill, INITIAL.fill, true, parsePaint(props, "fill")),
        stroke: props.resolve(
            "stroke",
            parent.stroke,
            INITIAL.stroke,
            true,
            parsePaint(props, "stroke"),
        ),
        strokeWidth: props.resolve("stroke-width", parent.strokeWidth, 1, true, (v) =>
            length(props, "stroke-width", v, "diag", vp, false),
        ),
        fillRule: props.resolve(
            "fill-rule",
            parent.fillRule,
            INITIAL.fillRule,
            true,
            parseKeyword(props, "fill-rule", ["nonzero", "evenodd"] as const),
        ),
        lineCap: props.resolve(
            "stroke-linecap",
            parent.lineCap,
            INITIAL.lineCap,
            true,
            parseKeyword(props, "stroke-linecap", ["butt", "round", "square"] as const),
        ),
        visible: props.resolve(
            "visibility",
            parent.visible,
            true,
            true,
            (_v, lower) =>
                parseKeyword(props, "visibility", ["visible", "hidden", "collapse"] as const)(
                    _v,
                    lower,
                ) === "visible",
        ),
        fillOpacity: props.resolve(
            "fill-opacity",
            parent.fillOpacity,
            1,
            true,
            parseOpacity(props, "fill-opacity"),
        ),
        strokeOpacity: props.resolve(
            "stroke-opacity",
            parent.strokeOpacity,
            1,
            true,
            parseOpacity(props, "stroke-opacity"),
        ),
        dashed: props.resolve(
            "stroke-dasharray",
            parent.dashed,
            false,
            true,
            (_v, lower) => lower !== "none" && !isZeroDashes(lower),
        ),
    };
}

/** Refusals that apply to any element, root included. */
function checkRefused(props: Props): void {
    for (const name of REFUSED) {
        const v = props.get(name);
        if (v !== undefined && v.toLowerCase() !== "none")
            throw props.refuse(`${name} is not supported`);
    }
    const shape = SHAPES.has(props.node.name);
    for (const name of props.styleNames())
        if (
            REFUSED_IN_STYLE.includes(name) ||
            name.startsWith("offset") ||
            (shape && GEOMETRY_IN_STYLE.includes(name))
        )
            throw props.refuse(`${name} in style is not supported`);
    const vectorEffect = props.get("vector-effect");
    if (vectorEffect !== undefined && vectorEffect.toLowerCase() !== "none")
        throw props.refuse("vector-effect is not supported");
}

/** Rethrows an `SvgError` that names no element as one naming `element`. */
function naming<T>(element: string, f: () => T): T {
    try {
        return f();
    } catch (e) {
        if (e instanceof SvgError && e.element === undefined)
            throw new SvgError(e.code, e.message, element);
        throw e;
    }
}

function parseViewport(root: SvgNode): { vp: Viewport; minX: number; minY: number } {
    const make = (minX: number, minY: number, w: number, h: number) => {
        const big = Math.max(w, h); // scaled, so a huge box does not overflow
        const nw = w / big,
            nh = h / big;
        const diag = big * Math.sqrt((nw * nw + nh * nh) / 2);
        return { vp: { w, h, diag }, minX, minY };
    };
    const viewBox = root.attrs.viewBox;
    if (viewBox !== undefined) {
        const parts = numberList(viewBox) ?? [];
        const [minX = NaN, minY = NaN, w = NaN, h = NaN] = parts;
        if (parts.length !== 4 || ![minX, minY, w, h].every(Number.isFinite) || w <= 0 || h <= 0)
            throw new SvgError("no-size", `viewBox "${viewBox}" is not a usable box`, "svg");
        return make(minX, minY, w, h);
    }
    const size = (name: string): number => {
        const m = SIZE.exec(root.attrs[name]?.trim() ?? "");
        const n = m ? Number(m[1]) : NaN;
        if (!(n > 0) || !Number.isFinite(n))
            throw new SvgError("no-size", `no viewBox and no numeric ${name}`, "svg");
        return n;
    };
    return make(0, 0, size("width"), size("height"));
}

/** Path data for a basic shape, in source units; undefined when SVG would not render it. */
function shapeData(props: Props, vp: Viewport): string | undefined {
    const tag = props.node.name;
    const len = (name: string, axis: Axis, signed: boolean): number | undefined =>
        attrLength(props, name, axis, vp, signed);
    switch (tag) {
        case "path":
            return props.node.attrs.d ?? "";
        case "line":
            return `M${len("x1", "x", true) ?? 0} ${len("y1", "y", true) ?? 0}L${len("x2", "x", true) ?? 0} ${len("y2", "y", true) ?? 0}`;
        case "polyline":
        case "polygon": {
            const points = (props.node.attrs.points ?? "").trim();
            if (points === "") return undefined;
            if (!/^[\d\s,.eE+-]*$/.test(points))
                throw new SvgError("bad-path", `points "${points}" is not a list of numbers`);
            return `M${points}${tag === "polygon" ? "Z" : ""}`;
        }
        case "circle": {
            const cx = len("cx", "x", true) ?? 0,
                cy = len("cy", "y", true) ?? 0,
                r = len("r", "diag", false) ?? 0;
            if (r === 0) return undefined;
            return ellipseData(cx, cy, r, r);
        }
        case "ellipse": {
            const cx = len("cx", "x", true) ?? 0,
                cy = len("cy", "y", true) ?? 0;
            const rx0 = len("rx", "x", false),
                ry0 = len("ry", "y", false);
            const rx = rx0 ?? ry0 ?? 0,
                ry = ry0 ?? rx0 ?? 0;
            if (rx === 0 || ry === 0) return undefined;
            return ellipseData(cx, cy, rx, ry);
        }
        default: {
            // rect
            const x = len("x", "x", true) ?? 0,
                y = len("y", "y", true) ?? 0,
                w = len("width", "x", false) ?? 0,
                h = len("height", "y", false) ?? 0;
            if (w === 0 || h === 0) return undefined;
            const rx0 = len("rx", "x", false),
                ry0 = len("ry", "y", false);
            const rx = Math.min(rx0 ?? ry0 ?? 0, w / 2),
                ry = Math.min(ry0 ?? rx0 ?? 0, h / 2);
            if (rx === 0 || ry === 0) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
            const arc = (ex: number, ey: number): string => `A${rx} ${ry} 0 0 1 ${ex} ${ey}`;
            return (
                `M${x + rx} ${y}H${x + w - rx}${arc(x + w, y + ry)}V${y + h - ry}` +
                `${arc(x + w - rx, y + h)}H${x + rx}${arc(x, y + h - ry)}V${y + ry}${arc(x + rx, y)}Z`
            );
        }
    }
}

function ellipseData(cx: number, cy: number, rx: number, ry: number): string {
    return `M${cx + rx} ${cy}A${rx} ${ry} 0 1 1 ${cx - rx} ${cy}A${rx} ${ry} 0 1 1 ${cx + rx} ${cy}Z`;
}

/** The circle a `circle` element becomes under `m`, when `m` has no skew and equal axis scale. */
function circleUnder(m: Matrix, props: Props, vp: Viewport): SourceShape["circle"] {
    // the linear part scaled to its largest entry, so the checks cannot overflow
    const k = Math.max(Math.abs(m[0]), Math.abs(m[1]), Math.abs(m[2]), Math.abs(m[3]));
    const a = m[0] / k,
        b = m[1] / k,
        c = m[2] / k,
        d = m[3] / k;
    const sx = a * a + b * b,
        sy = c * c + d * d;
    if (Math.abs(a * c + b * d) > 1e-9 * sx || Math.abs(sx - sy) > 1e-9 * sx) return undefined;
    const [cx, cy] = applyMatrix(m, [
        attrLength(props, "cx", "x", vp, true) ?? 0,
        attrLength(props, "cy", "y", vp, true) ?? 0,
    ]);
    return { cx, cy, r: (attrLength(props, "r", "diag", vp, false) ?? 0) * k * Math.sqrt(sx) };
}

export function collectShapes(svgText: string): SourceShape[] {
    const root = parseSvg(svgText);
    const { vp, minX, minY } = parseViewport(root);
    const s = BOX / Math.max(vp.w, vp.h);
    const normalise: Matrix = [
        s,
        0,
        0,
        s,
        -minX * s + (BOX - vp.w * s) / 2,
        -minY * s + (BOX - vp.h * s) / 2,
    ];

    const shapes: SourceShape[] = [];
    let index = 0;
    let points = 0;

    const countSubtree = (node: SvgNode): number =>
        node.children.reduce((n, c) => n + 1 + countSubtree(c), 0);

    /** Resolves `props` against `parent`; undefined when the element and its subtree are not rendered. */
    const enter = (props: Props, parent: Context, own: Matrix): Context | undefined => {
        checkRefused(props);
        const display = props.resolve("display", "inline", "inline", false, (_v, lower) => lower);
        const opacity = props.resolve(
            "opacity",
            parent.opacity,
            1,
            false,
            parseOpacity(props, "opacity"),
        );
        const inherited = resolveInherited(props, parent.inherited, vp);
        const matrix = compose(parent.matrix, own);
        // a singular transform (scale(1 0)) renders nothing
        if (display === "none" || opacity === 0 || matrixScale(matrix) === 0) return undefined;
        return { inherited, matrix, opacity };
    };

    const visit = (node: SvgNode, parent: Context): void => {
        const element = `${node.name}#${index++}`;
        if (SKIPPED.has(node.name)) {
            index += countSubtree(node);
            return;
        }
        if (node.name !== "g" && !SHAPES.has(node.name))
            throw new SvgError("unsupported-element", `<${node.name}> is not supported`, element);
        const props = new Props(node, element);
        const ctx = naming(element, () => {
            const own =
                node.attrs.transform === undefined
                    ? undefined
                    : parseTransform(node.attrs.transform);
            if (node.attrs["transform-origin"] !== undefined)
                throw props.refuse("transform-origin is not supported");
            return enter(props, parent, own ?? IDENTITY);
        });
        if (ctx === undefined) {
            index += countSubtree(node);
            return;
        }
        if (node.name === "g") {
            for (const child of node.children) visit(child, ctx);
            return;
        }
        naming(element, () => addShape(props, ctx));
        // a shape may hold only descriptive children; animation elements (`set`, `animate`) could move it
        for (const child of node.children) {
            const name = `${child.name}#${index++}`;
            if (!SKIPPED.has(child.name))
                throw new SvgError("unsupported-element", `<${child.name}> is not supported`, name);
            index += countSubtree(child);
        }
    };

    const addShape = (props: Props, ctx: Context): void => {
        const inh = ctx.inherited;
        const isLine = props.node.name === "line";
        const fill = inh.fill && inh.fillOpacity > 0 && inh.visible && !isLine;
        const strokeWidth = inh.strokeWidth * matrixScale(ctx.matrix);
        const stroke = inh.stroke && inh.strokeOpacity > 0 && inh.visible && inh.strokeWidth > 0;
        if (!fill && !stroke) return;
        const d = shapeData(props, vp);
        if (d === undefined) return;
        const subpaths = flattenPath(d, MAX_POINTS - points);
        if (subpaths.length === 0) return;
        if (stroke && inh.dashed) throw props.refuse("dashed strokes are not supported");
        if (stroke && !(strokeWidth <= MAX_STROKE_WIDTH))
            throw new SvgError(
                "out-of-range",
                `the stroke width is out of range (at most ${MAX_STROKE_WIDTH} in the 24 box)`,
            );
        for (const sp of subpaths) {
            points += sp.pts.length;
            sp.pts = sp.pts.map((p): P => {
                const q = applyMatrix(ctx.matrix, p);
                if (!(
                    q[0] >= MIN_COORD &&
                    q[0] <= MAX_COORD &&
                    q[1] >= MIN_COORD &&
                    q[1] <= MAX_COORD
                ))
                    throw new SvgError(
                        "out-of-range",
                        `point (${q[0]}, ${q[1]}) is outside [${MIN_COORD}, ${MAX_COORD}]`,
                    );
                return q;
            });
        }
        const shape: SourceShape = {
            element: props.element,
            subpaths,
            paint: { stroke, fill, strokeWidth, fillRule: inh.fillRule, lineCap: inh.lineCap },
        };
        if (props.node.name === "circle") {
            const circle = circleUnder(ctx.matrix, props, vp);
            if (circle) shape.circle = circle;
        }
        shapes.push(shape);
    };

    const rootProps = new Props(root, "svg");
    if (root.attrs.transform !== undefined)
        throw rootProps.refuse("transform on the root svg is not supported");
    const top = enter(rootProps, { inherited: INITIAL, matrix: normalise, opacity: 1 }, IDENTITY);
    if (top) for (const child of root.children) visit(child, top);
    return shapes;
}
