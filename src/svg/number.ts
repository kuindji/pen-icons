// The SVG number grammar shared by path data, transforms and lengths.

/** One SVG number, compact forms included (`1.5.5` is two numbers, `-1-2` two, `1e-3` one). Sticky. */
export const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
/** Whitespace and commas between values. Sticky. */
export const SEPARATOR = /[\s,]*/y;

/** Reads values from `text` left to right. Each read returns undefined instead of throwing; callers choose the error. */
export class Scanner {
    pos = 0;
    constructor(readonly text: string) {}

    skip(): void {
        SEPARATOR.lastIndex = this.pos;
        SEPARATOR.exec(this.text);
        this.pos = SEPARATOR.lastIndex;
    }

    done(): boolean {
        this.skip();
        return this.pos >= this.text.length;
    }

    /** The next number, or undefined when the next token is not one. Non-finite values are returned as read. */
    number(): number | undefined {
        this.skip();
        NUMBER.lastIndex = this.pos;
        const m = NUMBER.exec(this.text);
        if (!m) return undefined;
        this.pos = NUMBER.lastIndex;
        return Number(m[0]);
    }

    /** The next character after separators, without consuming it. */
    peek(): string {
        this.skip();
        return this.text.charAt(this.pos);
    }
}
