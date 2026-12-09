// A line diff for the save dialog: the longest common subsequence over lines; a changed line is a del then an add.

export type DiffLine = { kind: "same" | "add" | "del"; text: string };

const linesOf = (text: string): string[] =>
    text === "" ? [] : text.replace(/\n$/, "").split("\n");

export function lineDiff(a: string, b: string): DiffLine[] {
    const x = linesOf(a);
    const y = linesOf(b);
    // lcs[i][j]: the common subsequence's length of x[i..] and y[j..]
    const lcs: number[][] = Array.from({ length: x.length + 1 }, () =>
        new Array<number>(y.length + 1).fill(0),
    );
    for (let i = x.length - 1; i >= 0; i--)
        for (let j = y.length - 1; j >= 0; j--) {
            const row = lcs[i] ?? [];
            row[j] =
                x[i] === y[j]
                    ? (lcs[i + 1]?.[j + 1] ?? 0) + 1
                    : Math.max(lcs[i + 1]?.[j] ?? 0, row[j + 1] ?? 0);
        }
    const out: DiffLine[] = [];
    let i = 0;
    let j = 0;
    while (i < x.length && j < y.length) {
        if (x[i] === y[j]) {
            out.push({ kind: "same", text: x[i] ?? "" });
            i++;
            j++;
        } else if ((lcs[i + 1]?.[j] ?? 0) >= (lcs[i]?.[j + 1] ?? 0))
            out.push({ kind: "del", text: x[i++] ?? "" });
        else out.push({ kind: "add", text: y[j++] ?? "" });
    }
    while (i < x.length) out.push({ kind: "del", text: x[i++] ?? "" });
    while (j < y.length) out.push({ kind: "add", text: y[j++] ?? "" });
    return out;
}
