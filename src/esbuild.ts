// `pen-icons/esbuild`: the Pen Icons plugin for esbuild, typed with esbuild's own types only.

import type { Plugin } from "esbuild";
import type { PenIconsOptions } from "./plugin/options.js";
import { penIcons as instance } from "./plugin/unplugin.js";

export type { PenIconsOptions } from "./plugin/options.js";

/** The Pen Icons esbuild plugin. */
export const penIcons: (options?: PenIconsOptions) => Plugin = (options) =>
    instance.esbuild(options);

export default penIcons;
