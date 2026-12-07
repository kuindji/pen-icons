// `withPenIcons`'s config function, without running Next: phase gating and how it calls the user's webpack function.

import { describe, expect, test } from "bun:test";
import type { NextConfig } from "next";
import { withPenIcons } from "../../src/next.js";

// another process owns the build: the function does no mode B, declaration or watcher work here
process.env.PEN_ICONS_NEXT_OWNER = "1";
delete process.env.TURBOPACK;

const ctx = { defaultConfig: {} };

describe("withPenIcons", () => {
    test("any phase but the build and dev server gets the user's config unchanged", async () => {
        const user: NextConfig = { reactStrictMode: true, webpack: (c: unknown) => c };
        expect(await withPenIcons(user)("phase-production-server", ctx)).toBe(user);
        const fn = withPenIcons(async (phase) => ({ distDir: phase }));
        expect(await fn("phase-export", ctx)).toEqual({ distDir: "phase-export" });
    });

    test("the user's webpack function is called as a method of the config, then the plugin is added", async () => {
        let seen: unknown;
        const user: NextConfig = {
            distDir: "build",
            webpack(this: NextConfig, config: { plugins: unknown[] }) {
                seen = this.distDir;
                return config;
            },
        };
        const config = await withPenIcons(user)("phase-production-build", ctx);
        const webpackConfig = { plugins: [] as unknown[], output: { publicPath: "/_next/" } };
        const webpackCtx = { dir: "/app", dev: false, isServer: false } as Parameters<
            NonNullable<NextConfig["webpack"]>
        >[1];
        const out = config.webpack?.(webpackConfig, webpackCtx) as typeof webpackConfig;
        expect(seen).toBe("build");
        expect(out.plugins).toHaveLength(1);
        expect(typeof (out.plugins[0] as { apply?: unknown }).apply).toBe("function");
    });
});
