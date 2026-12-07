// The esbuild and Bun adapters of the Pen Icons plugin (Node): Section 4, Task 12.

import type { UnpluginOptions } from "unplugin";
import type { PluginCore } from "./core.js";

export function esbuildPlugin(_core: PluginCore): NonNullable<UnpluginOptions["esbuild"]> {
    return {};
}

export function bunPlugin(_core: PluginCore): NonNullable<UnpluginOptions["bun"]> {
    return {};
}
