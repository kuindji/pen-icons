// The selection: the config's `icons` (what a save writes and the zip holds) and the custom icons (in memory only).
// Viewing a set never changes it; icons are added and removed one by one, or a whole pack as "*".

import {
    type IconOverride,
    PACK_IDS,
    type PackId,
    type PackInfo,
    type TunePayload,
} from "../../src/index.js";

export interface Selection {
    icons: TunePayload["icons"];
    custom: string[] | "*";
}

type ListedPack = Exclude<PackId, "custom">;

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const sorted = (names: Iterable<string>): string[] => [...new Set(names)].sort(byCodeUnit);

const listOf = (s: Selection, pack: PackId): string[] | "*" | undefined =>
    pack === "custom" ? s.custom : s.icons[pack];

export function isSelected(s: Selection, pack: PackId, name: string): boolean {
    const list = listOf(s, pack);
    return list === "*" || (list?.includes(name) ?? false);
}

/** `s` with `list` as `pack`'s names; an empty list removes the pack (custom: none). */
function withList(s: Selection, pack: PackId, list: string[] | "*"): Selection {
    if (pack === "custom") return { ...s, custom: list };
    const { [pack]: _, ...rest } = s.icons;
    return { ...s, icons: list !== "*" && list.length === 0 ? rest : { ...rest, [pack]: list } };
}

/**
 * `name` added to or removed from `pack`. Removing from a "*" pack expands it to `packNames` minus the name; adding
 * the last missing name keeps a list (only setWholePack writes "*").
 */
export function toggle(
    s: Selection,
    pack: PackId,
    name: string,
    packNames: readonly string[],
): Selection {
    const list = listOf(s, pack);
    if (isSelected(s, pack, name)) {
        const names = list === "*" ? packNames : (list ?? []);
        return withList(s, pack, sorted(names.filter((n) => n !== name)));
    }
    return withList(s, pack, sorted([...(list === "*" || list === undefined ? [] : list), name]));
}

/** Every icon of `icons` added (a "*" pack stays "*"). */
export function addAll(s: Selection, icons: readonly { pack: PackId; name: string }[]): Selection {
    let out = s;
    for (const pack of PACK_IDS) {
        const adding = icons.filter((i) => i.pack === pack).map((i) => i.name);
        const list = listOf(out, pack);
        if (adding.length === 0 || list === "*") continue;
        out = withList(out, pack, sorted([...(list ?? []), ...adding]));
    }
    return out;
}

/** Every icon of `icons` removed (a "*" pack expanded to its listing first). */
export function removeAll(
    s: Selection,
    icons: readonly { pack: PackId; name: string }[],
    packs: PackInfo[],
): Selection {
    let out = s;
    for (const pack of PACK_IDS) {
        const removing = new Set(icons.filter((i) => i.pack === pack).map((i) => i.name));
        const list = listOf(out, pack);
        if (removing.size === 0 || list === undefined) continue;
        const names = list === "*" ? listing(packs, pack) : list;
        // a "*" pack that cannot be listed stays as it is
        if (names === undefined) continue;
        out = withList(out, pack, sorted(names.filter((n) => !removing.has(n))));
    }
    return out;
}

/** The whole pack as "*" (on), or the pack removed (off). */
export function setWholePack(s: Selection, pack: ListedPack, on: boolean): Selection {
    return withList(s, pack, on ? "*" : []);
}

/** A pack that can be listed: its names; undefined when it is listed with an error or absent. */
function listing(packs: PackInfo[], pack: PackId): string[] | undefined {
    const info = packs.find((p) => p.id === pack);
    return info === undefined || info.error !== null ? undefined : info.names;
}

/**
 * Every selected icon in PACK_IDS order (custom last), "*" expanded; `unavailable`: each selected "*" pack that is
 * listed with an error or absent.
 */
export function selectedIcons(
    s: Selection,
    packs: PackInfo[],
): { icons: { pack: PackId; name: string }[]; unavailable: { pack: PackId; error: string }[] } {
    const icons: { pack: PackId; name: string }[] = [];
    const unavailable: { pack: PackId; error: string }[] = [];
    for (const pack of PACK_IDS) {
        const list = listOf(s, pack);
        if (list === undefined) continue;
        if (list !== "*") {
            for (const name of list) icons.push({ pack, name });
            continue;
        }
        const names = listing(packs, pack);
        if (names === undefined) {
            const info = packs.find((p) => p.id === pack);
            unavailable.push({
                pack,
                error:
                    info?.error ??
                    (pack === "custom" ? "no custom icons folder" : "the pack is not installed"),
            });
        } else for (const name of names) icons.push({ pack, name });
    }
    return { icons, unavailable };
}

/**
 * Override keys naming an icon that is not selected, as `generate` refuses them, sorted. Under a "*" pack an override
 * is stray unless the pack's listing has the name; a "*" pack that is unavailable is skipped (generate reports the
 * pack instead), as is a key whose pack is not a known one.
 */
export function strayOverrides(
    s: Selection,
    overrides: Record<string, IconOverride>,
    packs: PackInfo[],
): string[] {
    const stray: string[] = [];
    for (const key of Object.keys(overrides)) {
        const slash = key.indexOf("/");
        const pack = PACK_IDS.find((p) => p === key.slice(0, slash));
        if (pack === undefined) continue;
        const name = key.slice(slash + 1);
        const list = listOf(s, pack);
        if (list === "*") {
            const names = listing(packs, pack);
            if (names === undefined || names.includes(name)) continue;
        } else if (list?.includes(name) === true) continue;
        stray.push(key);
    }
    return stray.sort(byCodeUnit);
}
