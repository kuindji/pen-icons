// The project's esbuild options: `options({ target, ... })` for a production web build into dist/ (the default) or
// a Node build into dist-node/, with pen-icons/esbuild.
import penIcons from "pen-icons/esbuild";

export function options({
    target = "web",
    entryPoints = ["src/main.mjs"],
    plugin = {},
    plugins = [],
    ...rest
} = {}) {
    const node = target === "node";
    return {
        entryPoints,
        bundle: true,
        outdir: node ? "dist-node" : "dist",
        platform: node ? "node" : "browser",
        format: "esm",
        minify: !node,
        jsx: "automatic",
        resolveExtensions: [".tsx", ".ts", ".jsx", ".mjs", ".js", ".json"],
        define: node ? {} : { "process.env.NODE_ENV": '"production"' },
        // React's CommonJS server build requires Node's built-ins from the ES module
        ...(node
            ? {
                  banner: {
                      js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
                  },
              }
            : {}),
        logLevel: "silent",
        plugins: [penIcons(plugin), ...plugins],
        ...rest,
    };
}
