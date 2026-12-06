// Errors raised while reading an SVG: a code for callers to branch on, and the element at fault when there is one.

export type SvgErrorCode =
    | "malformed"
    | "not-svg"
    | "no-size"
    | "unsupported-element"
    | "unsupported-attribute"
    | "bad-path"
    | "bad-transform"
    | "bad-override"
    | "out-of-range"
    | "too-complex";

export class SvgError extends Error {
    readonly code: SvgErrorCode;
    readonly element?: string;

    constructor(code: SvgErrorCode, message: string, element?: string) {
        super(element === undefined ? message : `${element}: ${message}`);
        this.name = "SvgError";
        this.code = code;
        if (element !== undefined) this.element = element;
    }
}
