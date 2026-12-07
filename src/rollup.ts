// `pen-icons/rollup`: the Pen Icons plugin for Rollup, typed with Rollup's own types only.

import type { Plugin } from "rollup";
import type { PenIconsOptions } from "./plugin/options.js";
import { penIcons as instance } from "./plugin/unplugin.js";

export type { PenIconsOptions } from "./plugin/options.js";

/** The Pen Icons Rollup plugin. */
export const penIcons: (options?: PenIconsOptions) => Plugin = (options) =>
    instance.rollup(options) as unknown as Plugin;

export default penIcons;
