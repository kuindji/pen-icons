// Component names for generated icons (core).

/**
 * PascalCase of `<pack>-<name>` split on `-` and `_`. A `_` stays between two segments where one ends and the
 * next starts with a digit, so `arrow-down-0-1` and `arrow-down-01` stay apart.
 */
export function componentName(pack: string, name: string): string {
    const segments = `${pack}-${name}`.split(/[-_]/).filter((s) => s !== "");
    let out = "";
    let prev = "";
    for (const s of segments) {
        if (/[0-9]$/.test(prev) && /^[0-9]/.test(s)) out += "_";
        out += s.charAt(0).toUpperCase() + s.slice(1);
        prev = s;
    }
    return out;
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Groups of `pack/name` (each sorted, groups by their first member) that share one component name. */
export function findCollisions(icons: readonly { pack: string; name: string }[]): string[][] {
    const groups = new Map<string, Set<string>>();
    for (const { pack, name } of icons) {
        const key = componentName(pack, name);
        let group = groups.get(key);
        if (group === undefined) groups.set(key, (group = new Set()));
        group.add(`${pack}/${name}`);
    }
    return [...groups.values()]
        .filter((g) => g.size > 1)
        .map((g) => [...g].sort(byCodeUnit))
        .sort((a, b) => byCodeUnit(a[0] ?? "", b[0] ?? ""));
}
