/// <reference types="bun" />
// `pen-icons/bun`: the Pen Icons plugin for `Bun.build`, and `registerForBunTest` for a `bun test` preload. Loads
// under Node too (nothing from Bun is imported until a function runs).

import type { BunPlugin } from "bun";
import type { PenIconsOptions } from "./plugin/options.js";
import { penIcons as instance } from "./plugin/unplugin.js";

export type { PenIconsOptions } from "./plugin/options.js";
export { registerForBunTest } from "./plugin/bun-test.js";

/** The Pen Icons plugin for `Bun.build({ plugins: [penIcons()] })`. */
export const penIcons: (options?: PenIconsOptions) => BunPlugin = (options) =>
    instance.bun(options);

export default penIcons;
