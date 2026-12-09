// The icons of one drawing job: each SVG fetched, a failed fetch turned into the icon's error reply, and nothing at
// all when a newer job began while the fetches were pending (so an old failure never lands over a newer drawing).

import type { DrawJob, Drawn } from "./draw-job.js";
import type { IconRef } from "./sets.js";

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export async function jobIcons(
    id: number,
    wanted: IconRef[],
    svgOf: (icon: IconRef) => Promise<string>,
    isLatest: (id: number) => boolean,
): Promise<{ icons: DrawJob["icons"]; failed: Drawn[] } | null> {
    const fetched = await Promise.allSettled(wanted.map(svgOf));
    if (!isLatest(id)) return null;
    const icons: DrawJob["icons"] = [];
    const failed: Drawn[] = [];
    fetched.forEach((f, i) => {
        const icon = wanted[i];
        if (icon === undefined) return;
        if (f.status === "fulfilled") icons.push({ ...icon, svg: f.value });
        else
            failed.push({
                id,
                channel: "main",
                key: `${icon.pack}/${icon.name}`,
                icon: null,
                error: `cannot load the icon: ${message(f.reason)}`,
                markup: [],
                work: [],
            });
    });
    return { icons, failed };
}
