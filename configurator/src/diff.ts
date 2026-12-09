// A line diff for the save dialog: the common head and tail, then the longest common subsequence of the lines between;
// a changed line is a del then an add. A middle too big for the table (a rewrite of a huge list) is shown as removed
// then added: still a correct diff, only not the shortest.

export type DiffLine = { kind: "same" | "add" | "del"; text: string };

/** The most cells the LCS table may have (4 bytes each). */
const MAX_CELLS = 4_000_000;

const linesOf = (text: string): string[] =>
    text === "" ? [] : text.replace(/\n$/, "").split("\n");

export function lineDiff(a: string, b: string): DiffLine[] {
    const x = linesOf(a);
    const y = linesOf(b);
    let head = 0;
    while (head < x.length && head < y.length && x[head] === y[head]) head++;
    let tail = 0;
    while (
        tail < x.length - head &&
        tail < y.length - head &&
        x[x.length - 1 - tail] === y[y.length - 1 - tail]
    )
        tail++;
    const same = (l: string): DiffLine => ({ kind: "same", text: l });
    const xm = x.slice(head, x.length - tail);
    const ym = y.slice(head, y.length - tail);
    return [
        ...x.slice(0, head).map(same),
        ...middle(xm, ym),
        ...x.slice(x.length - tail).map(same),
    ];
}

function middle(x: string[], y: string[]): DiffLine[] {
    const del = (l: string): DiffLine => ({ kind: "del", text: l });
    const add = (l: string): DiffLine => ({ kind: "add", text: l });
    const w = y.length + 1;
    if ((x.length + 1) * w > MAX_CELLS) return [...x.map(del), ...y.map(add)];
    // lcs[i * w + j]: the common subsequence's length of x[i..] and y[j..]
    const lcs = new Int32Array((x.length + 1) * w);
    for (let i = x.length - 1; i >= 0; i--)
        for (let j = y.length - 1; j >= 0; j--)
            lcs[i * w + j] =
                x[i] === y[j]
                    ? (lcs[(i + 1) * w + j + 1] ?? 0) + 1
                    : Math.max(lcs[(i + 1) * w + j] ?? 0, lcs[i * w + j + 1] ?? 0);
    const out: DiffLine[] = [];
    let i = 0;
    let j = 0;
    while (i < x.length && j < y.length) {
        const xi = x[i] ?? "";
        if (xi === y[j]) {
            out.push({ kind: "same", text: xi });
            i++;
            j++;
        } else if ((lcs[(i + 1) * w + j] ?? 0) >= (lcs[i * w + j + 1] ?? 0)) {
            out.push(del(xi));
            i++;
        } else out.push(add(y[j++] ?? ""));
    }
    for (; i < x.length; i++) out.push(del(x[i] ?? ""));
    for (; j < y.length; j++) out.push(add(y[j] ?? ""));
    return out;
}
