// Compile-time checks of the config's type (run by `bun run typecheck`): `style` picks which settings type-check.

import { defineConfig } from "../../src/index.js";

export const configs = [
    defineConfig({ style: "pen", settings: { wobble: 0.3 } }),
    // no style is Pen
    defineConfig({ settings: { hatch: { angle: 30 } } }),
    // @ts-expect-error: Pen has no `pressure`
    defineConfig({ style: "pen", settings: { pressure: 1 } }),
    // @ts-expect-error: without a style the settings are Pen's
    defineConfig({ settings: { pressure: 1 } }),
    // @ts-expect-error: not a registered style
    defineConfig({ style: "ink" }),
];
