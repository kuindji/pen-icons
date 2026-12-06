// Plain data: objects with no prototype but Object's, dense lists, strings, numbers, booleans, null (core).

/** An object literal (or a null-prototype object): not a list, Map, Date or class instance. */
export function isPlainRecord(v: unknown): v is Record<string, unknown> {
    if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
    const proto: unknown = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null;
}

const describe = (v: unknown): string => {
    if (typeof v !== "object" || v === null) return typeof v;
    const proto: unknown = Object.getPrototypeOf(v);
    const ctor =
        typeof proto === "object" && proto !== null && "constructor" in proto
            ? proto.constructor
            : undefined;
    return typeof ctor === "function" && ctor.name !== "" ? `a ${ctor.name}` : "an object";
};

const at = (path: string, key: string | number): string =>
    path === "" ? String(key) : `${path}.${key}`;

/** The first place in `v` that is not plain data, with what is there; undefined when all of it is. */
export function plainDataProblem(
    v: unknown,
    path = "",
    ancestors: Set<object> = new Set(),
): { path: string; message: string } | undefined {
    if (v === null || v === undefined) return undefined;
    const t = typeof v;
    if (t === "string" || t === "number" || t === "boolean") return undefined;
    if (t !== "object") return { path, message: `must be plain data, not ${describe(v)}` };
    const obj = v as object;
    if (ancestors.has(obj)) return { path, message: "must be plain data, not a cycle" };
    ancestors.add(obj);
    try {
        if (Array.isArray(obj)) {
            if (Object.getPrototypeOf(obj) !== Array.prototype)
                return { path, message: `must be plain data, not ${describe(obj)}` };
            for (const key of Object.keys(obj))
                if (!/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= obj.length)
                    return { path: at(path, key), message: "is not a list item" };
            for (let i = 0; i < obj.length; i++) {
                const p = plainDataProblem(obj[i], at(path, i), ancestors);
                if (p !== undefined) return p;
            }
            return undefined;
        }
        if (!isPlainRecord(obj))
            return { path, message: `must be plain data, not ${describe(obj)}` };
        for (const key of Object.keys(obj)) {
            const p = plainDataProblem(obj[key], at(path, key), ancestors);
            if (p !== undefined) return p;
        }
        return undefined;
    } finally {
        ancestors.delete(obj);
    }
}
