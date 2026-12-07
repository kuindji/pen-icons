// The options every bundler entry takes (type only: no entry's declaration may reach unplugin's types).

export interface PenIconsOptions {
    /** The config file, relative to the bundler's root; default: the first pen-icons.config.* there. */
    config?: string;
    /**
     * Mode B: `true` runs `generate` when the build (or dev server) starts and, in dev, after the config or a custom
     * SVG changes; `"check"` runs `generate --check` and fails the build on any difference.
     */
    generate?: boolean | "check";
}
