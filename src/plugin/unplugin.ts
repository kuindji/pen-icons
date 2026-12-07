// The Pen Icons plugin with its defaults: every bundler entry but `pen-icons/next` wraps this (Node).

import type { UnpluginInstance } from "unplugin";
import { createPenIcons } from "./internal.js";
import type { PenIconsOptions } from "./options.js";

export type { PenIconsOptions } from "./options.js";

export const penIcons: UnpluginInstance<PenIconsOptions | undefined, false> = createPenIcons({
    declaration: true,
});
