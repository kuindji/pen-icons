// `pen-icons/webpack`: the Pen Icons plugin for webpack 5, typed with webpack's own types only.

import type { WebpackPluginInstance } from "webpack";
import type { PenIconsOptions } from "./plugin/options.js";
import { penIcons as instance } from "./plugin/unplugin.js";

export type { PenIconsOptions } from "./plugin/options.js";

/** The Pen Icons webpack plugin. */
export const penIcons: (options?: PenIconsOptions) => WebpackPluginInstance = (options) =>
    Object.assign(instance.webpack(options), { name: "pen-icons" });

export default penIcons;
