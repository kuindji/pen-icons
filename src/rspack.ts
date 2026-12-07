// `pen-icons/rspack`: the Pen Icons plugin for Rspack, typed with Rspack's own types only.

import type { RspackPluginInstance } from "@rspack/core";
import type { PenIconsOptions } from "./plugin/options.js";
import { penIcons as instance } from "./plugin/unplugin.js";

export type { PenIconsOptions } from "./plugin/options.js";

/** The Pen Icons Rspack plugin. */
export const penIcons: (options?: PenIconsOptions) => RspackPluginInstance = (options) =>
    Object.assign(instance.rspack(options), { name: "pen-icons" });

export default penIcons;
