// The draw request for one configured icon: the one place that maps a config onto drawIcon (core).

import type { ResolvedConfig } from "../config/schema.js";
import type { DrawRequest } from "../draw.js";

/** Id prefix `<out.idPrefix>-<pack>-<name>`, the config's seed, sizes and style, and the icon's hatch override. */
export function drawRequestFor(
    c: ResolvedConfig,
    pack: string,
    name: string,
    svg: string,
): DrawRequest {
    const req: DrawRequest = {
        svg,
        pack,
        name,
        style: c.style,
        seed: c.seed,
        idPrefix: `${c.out.idPrefix}-${pack}-${name}`,
    };
    if (c.sizes !== undefined) req.sizes = c.sizes;
    if (c.animate !== undefined) req.animate = c.animate;
    const override = Object.hasOwn(c.overrides, `${pack}/${name}`)
        ? c.overrides[`${pack}/${name}`]
        : undefined;
    if (override?.hatch !== undefined) req.hatch = override.hatch;
    return req;
}
