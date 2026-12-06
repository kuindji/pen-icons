// Plain data: objects with no prototype but Object's, dense lists, strings, numbers, booleans, null (core).

import { ConfigError } from "./errors.js";

/** An object literal (or a null-prototype object): not a list, Map, Date or class instance. */
export function isPlainRecord(v: unknown): v is Record<string, unknown> {
    if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
    const proto: unknown = Object.getPrototypeOf(v);
    return proto === Object.prototype || proto === null;
}

/** Deeper than any config needs (settings nest two levels). */
export const MAX_DEPTH = 16;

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

const INDEX = /^(0|[1-9][0-9]*)$/;

/** The value of own property `key`, without running a getter; a ConfigError for anything cloning would lose. */
function ownValue(obj: object, key: string | symbol, path: string): unknown {
    if (typeof key === "symbol")
        throw new ConfigError(path, `has a symbol key ${String(key)}, which is not plain data`);
    const d = Object.getOwnPropertyDescriptor(obj, key);
    const here = at(path, key);
    if (d === undefined) throw new ConfigError(here, "is missing");
    if (d.get !== undefined || d.set !== undefined)
        throw new ConfigError(here, "must be a value, not a getter or setter");
    if (d.enumerable !== true) throw new ConfigError(here, "must be an enumerable property");
    return d.value;
}

/**
 * A copy of `v` made only of plain data, read once without running getters. Anything else (a Map,
 * a class instance, a function, a symbol or non-enumerable key, a getter, a hole or stray key in a
 * list, a cycle, nesting deeper than MAX_DEPTH) is a ConfigError at its key path under `path`.
 */
export function toPlainData(v: unknown, path = ""): unknown {
    return copy(v, path, 0, new Set());
}

function copy(v: unknown, path: string, depth: number, ancestors: Set<object>): unknown {
    if (v === null || v === undefined) return v;
    const t = typeof v;
    if (t === "string" || t === "number" || t === "boolean") return v;
    if (t !== "object") throw new ConfigError(path, `must be plain data, not ${t}`);
    const obj = v as object;
    if (depth >= MAX_DEPTH) throw new ConfigError(path, "is nested too deeply");
    if (ancestors.has(obj)) throw new ConfigError(path, "must be plain data, not a cycle");
    ancestors.add(obj);
    try {
        if (Array.isArray(obj)) {
            if (Object.getPrototypeOf(obj) !== Array.prototype)
                throw new ConfigError(path, `must be plain data, not ${describe(obj)}`);
            const length = obj.length;
            for (const key of Reflect.ownKeys(obj))
                if (
                    key !== "length" &&
                    (typeof key === "symbol" || !INDEX.test(key) || Number(key) >= length)
                ) {
                    if (typeof key === "symbol") ownValue(obj, key, path);
                    throw new ConfigError(at(path, String(key)), "is not a list item");
                }
            const out: unknown[] = [];
            for (let i = 0; i < length; i++)
                out.push(copy(ownValue(obj, String(i), path), at(path, i), depth + 1, ancestors));
            return out;
        }
        if (!isPlainRecord(obj))
            throw new ConfigError(path, `must be plain data, not ${describe(obj)}`);
        const out: Record<string, unknown> = {};
        for (const key of Reflect.ownKeys(obj)) {
            const value = copy(
                ownValue(obj, key, path),
                at(path, String(key)),
                depth + 1,
                ancestors,
            );
            // defined, not assigned, so a `__proto__` key stays an own property
            Object.defineProperty(out, key, {
                value,
                enumerable: true,
                writable: true,
                configurable: true,
            });
        }
        return out;
    } finally {
        ancestors.delete(obj);
    }
}
