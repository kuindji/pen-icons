// The SVG number grammar shared by path data, transforms, lengths and lists.

/** One SVG number, compact forms included (`1.5.5` is two numbers, `-1-2` two, `1e-3` one). */
export const NUMBER_SOURCE = "[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?";
const NUMBER = new RegExp(NUMBER_SOURCE, "y");
const WSP = /[ \t\n\r\f]*/y;
const NUMBER_START = /[\d.+-]/;

/** Reads SVG microsyntax left to right. Reads return undefined instead of throwing; callers choose the error. */
export class Scanner {
    pos = 0;
    constructor(readonly text: string) {}

    /** Skips whitespace. */
    wsp(): void {
        WSP.lastIndex = this.pos;
        WSP.exec(this.text);
        this.pos = WSP.lastIndex;
    }

    /** Skips SVG's comma-wsp (`wsp* (, wsp*)?`); true when it consumed a comma. */
    sep(): boolean {
        this.wsp();
        if (this.text.charAt(this.pos) !== ",") return false;
        this.pos++;
        this.wsp();
        return true;
    }

    atEnd(): boolean {
        return this.pos >= this.text.length;
    }

    peek(): string {
        return this.text.charAt(this.pos);
    }

    startsNumber(): boolean {
        return NUMBER_START.test(this.peek());
    }

    /** The number at the current position, or undefined. Non-finite values are returned as read. */
    number(): number | undefined {
        NUMBER.lastIndex = this.pos;
        const m = NUMBER.exec(this.text);
        if (!m) return undefined;
        this.pos = NUMBER.lastIndex;
        return Number(m[0]);
    }
}

/** `text` as a list of numbers separated by comma-wsp, with optional surrounding whitespace; undefined when it is not one. */
export function numberList(text: string): number[] | undefined {
    const sc = new Scanner(text);
    const out: number[] = [];
    sc.wsp();
    while (!sc.atEnd()) {
        if (out.length > 0 && sc.sep() && sc.atEnd()) return undefined;
        const n = sc.number();
        if (n === undefined) return undefined;
        out.push(n);
        sc.wsp();
    }
    return out;
}
