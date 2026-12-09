// Which icons a view shows: the selection, a named set or a pack's names, filtered, then one page of them.

import {
    type IconSet,
    PACK_IDS,
    type PackId,
    type PackInfo,
    type TunePayload,
} from "../../src/index.js";
import type { View } from "./state.js";

export type IconRef = { pack: PackId; name: string };

export const PAGE_SIZE = 120;

const PACK_SET = "pack:";

const namesOf = (packs: PackInfo[], id: PackId): string[] =>
    packs.find((p) => p.id === id)?.names ?? [];

function selectionIcons(
    selection: TunePayload["icons"],
    custom: string[] | "*",
    packs: PackInfo[],
): IconRef[] {
    const out: IconRef[] = [];
    for (const pack of PACK_IDS) {
        const listed = pack === "custom" ? custom : selection[pack];
        if (listed === undefined) continue;
        const names = listed === "*" ? namesOf(packs, pack) : listed;
        for (const name of names) out.push({ pack, name });
    }
    return out;
}

function unfiltered(
    set: string,
    selection: TunePayload["icons"],
    custom: string[] | "*",
    sets: IconSet[],
    packs: PackInfo[],
): IconRef[] {
    if (set === "selection") return selectionIcons(selection, custom, packs);
    if (set.startsWith(PACK_SET)) {
        const id = PACK_IDS.find((p) => p === set.slice(PACK_SET.length));
        return id === undefined ? [] : namesOf(packs, id).map((name) => ({ pack: id, name }));
    }
    return sets.find((s) => s.id === set)?.icons ?? [];
}

/** The icons `view.set` names, those whose name contains `view.filter` (any case), in order. */
export function viewIcons(
    view: View,
    selection: TunePayload["icons"],
    custom: string[] | "*",
    sets: IconSet[],
    packs: PackInfo[],
): IconRef[] {
    const icons = unfiltered(view.set, selection, custom, sets, packs);
    const filter = view.filter.trim().toLowerCase();
    return filter === "" ? icons : icons.filter((i) => i.name.toLowerCase().includes(filter));
}

/** Page `page` of `icons` (clamped to the pages there are; 0 when empty) and whether a next page exists. */
export function pageOf(
    icons: IconRef[],
    page: number,
): { icons: IconRef[]; more: boolean; page: number } {
    const last = Math.max(0, Math.ceil(icons.length / PAGE_SIZE) - 1);
    const at = Math.min(Math.max(0, Math.trunc(page)), last);
    const start = at * PAGE_SIZE;
    return {
        icons: icons.slice(start, start + PAGE_SIZE),
        more: start + PAGE_SIZE < icons.length,
        page: at,
    };
}
