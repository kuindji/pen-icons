// `pen-icons/vite`: the Pen Icons plugin for Vite (and Vitest), typed with Vite's own types only.

import type { Plugin } from "vite";
import type { PenIconsOptions } from "./plugin/options.js";
import { penIcons as instance } from "./plugin/unplugin.js";

export type { PenIconsOptions } from "./plugin/options.js";

/** The Pen Icons Vite plugin. */
export const penIcons: (options?: PenIconsOptions) => Plugin = instance.vite;

export default penIcons;
